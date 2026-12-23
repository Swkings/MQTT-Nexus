import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDesktop } from '../src/lib/desktop';

async function openBridge(handle: (method: string, ...args: unknown[]) => Promise<unknown>) {
  const bridge = createDesktop(async () => ({
    Call: {
      async ByName<T>(name: string, ...args: unknown[]) {
        const method = name.split('.').at(-1)!;
        if (method === 'Initialize') return { platform: 'linux', preferences: {} } as T;
        return await handle(method, ...args) as T;
      },
    },
    Events: { On: () => () => {} },
  }));
  await bridge.initialize();
  return bridge;
}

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
