import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import type { Service } from '../bindings/github.com/Swkings/MQTT-Nexus/internal/desktop';
import { createDesktop, type UpdateProgress } from '../src/lib/desktop';

async function openBridge(handle: (method: string, ...args: unknown[]) => Promise<unknown>, events = new EventTarget()) {
  const bridge = createDesktop(async () => ({
    Window: {
      Minimise: async () => {},
      ToggleMaximise: async () => {},
      IsMaximised: async () => false,
      Close: async () => {},
    },
    Service: new Proxy({} as typeof Service, {
      get(_, method: string) {
        if (method === 'Initialize') return async () => ({ platform: 'linux', preferences: null });
        return (...args: unknown[]) => handle(method, ...args);
      },
    }),
    Events: {
      On(name, listener) {
        const dispatch = (event: Event) => listener({ data: (event as CustomEvent).detail });
        events.addEventListener(name, dispatch);
        return () => events.removeEventListener(name, dispatch);
      },
    },
  }));
  await bridge.initialize();
  return bridge;
}

test('desktop adapts optional browser fields to the native MQTT service', async () => {
  const calls: unknown[][] = [];
  const bridge = await openBridge(async (...args) => { calls.push(args); });
  await bridge.mqtt.connect('id', 'mqtt://localhost', { brokerId: 'broker', clean: true });
  await bridge.mqtt.execute('id', { type: 'subscribe', topic: 'a/#', qos: 2 });
  await bridge.mqtt.execute('id', { type: 'unsubscribe', topic: 'a/#' });
  await bridge.mqtt.execute('id', { type: 'publish', topic: 'a/1', payload: 'hello', qos: 1 });
  assert.deepEqual(calls, [
    ['Connect', 'id', 'mqtt://localhost', { brokerId: 'broker', clientId: '', username: '', password: '', clean: true }],
    ['Execute', 'id', { type: 'subscribe', topic: 'a/#', qos: 2, payload: '' }],
    ['Execute', 'id', { type: 'unsubscribe', topic: 'a/#', qos: 0, payload: '' }],
    ['Execute', 'id', { type: 'publish', topic: 'a/1', payload: 'hello', qos: 1 }],
  ]);
});

test('desktop normalises nullable Go slices before exposing them to React', async () => {
  const bridge = await openBridge(async method => {
    if (method === 'Read') return { rows: null, counts: null, revision: 0, cursor: 0, reset: false, replaceRows: false };
    if (method === 'History') return { rows: null, snapshot: 's', start: null, next: null, skipped: 0 };
    if (method === 'HistoryTopics') return null;
    assert.fail(method);
  });
  const page = await bridge.storage.read({ topic: null, limit: 20, revision: 0, after: 0 });
  assert.deepEqual(page.rows, []);
  assert.deepEqual(page.counts, []);
  const history = await bridge.storage.history({ brokerId: 'broker', topic: 'a', limit: 20 });
  assert.deepEqual(history, { rows: [], snapshot: 's', start: undefined, next: undefined, skipped: 0 });
  assert.deepEqual(await bridge.storage.historyTopics('broker', ''), []);
});

test('desktop title bar tracks maximise and restore until unmounted', async () => {
  const events = new EventTarget();
  const bridge = await openBridge(async () => {}, events);
  const states: boolean[] = [];
  const off = bridge.onMaximiseChange(value => states.push(value));
  events.dispatchEvent(new Event('common:WindowMaximise'));
  events.dispatchEvent(new Event('common:WindowUnMaximise'));
  off();
  events.dispatchEvent(new Event('common:WindowMaximise'));
  assert.deepEqual(states, [true, false]);
});

test('desktop switches brokers in order and saves preferences independently of a slow disconnect', async () => {
  let release!: () => void;
  const disconnected = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const bridge = await openBridge(async method => {
    calls.push(method);
    if (method === 'Disconnect') await disconnected;
  });
  const switching = Promise.all([
    bridge.mqtt.disconnect('old'),
    bridge.storage.clear(),
    bridge.mqtt.connect('new', 'mqtt://localhost', {}),
  ]);
  await bridge.setPreferences({ mqtt_brokers: '[]', mqtt_saved_hosts: '[]' });
  assert.deepEqual(calls, ['Disconnect', 'SetPreferences']);
  assert.equal(bridge.getPreference('mqtt_saved_hosts'), '[]');
  release();
  await switching;
  assert.deepEqual(calls, ['Disconnect', 'SetPreferences', 'Clear', 'Connect']);
});

test('a failed preference write preserves the last saved value and subsequent writes still run', async () => {
  const bridge = await openBridge(async (_, changes) => {
    if ((changes as Record<string, string>).mqtt_brokers === '[1]') throw new Error('disk full');
  });
  await bridge.setPreferences({ mqtt_brokers: '[]' });
  await assert.rejects(bridge.setPreferences({ mqtt_brokers: '[1]' }), /disk full/);
  assert.equal(bridge.getPreference('mqtt_brokers'), '[]');
  await bridge.setPreferences({ mqtt_brokers: '[2]' });
  assert.equal(bridge.getPreference('mqtt_brokers'), '[2]');
});

test('checking for updates never starts an install and progress belongs only to the selected version', async () => {
  const events = new EventTarget();
  const offer = { status: 'available', current: '2.0.0', version: '2.1.0', size: 8192 };
  const calls: string[] = [];
  const progress: UpdateProgress[] = [
    { phase: 'downloading', received: 317, total: 8192 },
    { phase: 'verifying', received: 8192, total: 8192 },
    { phase: 'installing', received: 8192, total: 8192 },
  ];
  const bridge = await openBridge(async (method, ...args) => {
    calls.push(method);
    if (method === 'CheckForUpdates') return offer;
    assert.equal(method, 'InstallUpdate');
    assert.deepEqual(args, [offer.version]);
    for (const detail of progress) events.dispatchEvent(new CustomEvent('update:progress', { detail }));
  }, events);
  assert.deepEqual(await bridge.checkForUpdates(), offer);
  assert.deepEqual(calls, ['CheckForUpdates']);
  const received: UpdateProgress[] = [];
  await bridge.installUpdate(offer.version, data => received.push(data));
  assert.deepEqual(calls, ['CheckForUpdates', 'InstallUpdate']);
  assert.deepEqual(received, progress);
  assert.equal(getEventListeners(events, 'update:progress').length, 0);
});

test('a failed install releases the listener before retry and leaves MQTT events alone', async () => {
  const events = new EventTarget();
  let attempts = 0;
  const bridge = await openBridge(async () => {
    events.dispatchEvent(new CustomEvent('update:progress', {
      detail: { phase: 'downloading', received: 10, total: 500 },
    }));
    if (++attempts === 1) throw new Error('checksum mismatch');
  }, events);
  const off = bridge.mqtt.onEvent(() => assert.fail('unexpected MQTT event'));
  const seen: number[] = [];
  const retry = () => bridge.installUpdate('2.1.0', data => seen.push(data.received));
  await assert.rejects(retry(), /checksum mismatch/);
  assert.equal(getEventListeners(events, 'update:progress').length, 0);
  await retry();
  assert.deepEqual(seen, [10, 10]);
  assert.equal(getEventListeners(events, 'mqtt:event').length, 1);
  off();
});
