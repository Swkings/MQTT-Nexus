import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MqttBridge, MqttEvent } from '../electron/mqttClient';
import { emptyWindow, mergePage } from '../src/hooks/mqttMessages';
import { VIEW_BYTES, type LogPage } from '../electron/messageLog';
import { openMqttSession } from '../src/hooks/mqttSession';

function page(topic: string, values: string[], bytes = 32): LogPage {
  return {
    rows: values.map(payload => ({ id: payload, topic, payload, bytes, brokerId: 'test', timestamp: 0, qos: 0 })),
    counts: [[topic, values.length]], cursor: 1, revision: 0, reset: false,
  };
}

test('disk pages preserve the previous payload in view, without retaining evicted data', () => {
  const first = mergePage(emptyWindow(), page('a', ['2', '1']), 2, 'a');
  const next = mergePage(first, page('a', ['3']), 2, 'a');
  assert.deepEqual(next.messages.map(item => [item.payload, item.previousPayload]), [
    ['3', '2'], ['2', undefined],
  ]);
  assert.equal(first.messages[0].previousPayload, '1');
  assert.equal(first.topicNames, next.topicNames);
  const large = mergePage(next, page('a', ['4'], VIEW_BYTES), 2, 'a');
  assert.equal(large.messages.length, 1);
  assert.equal(large.messages[0].previousPayload, undefined);
});

test('live topic counters support object property names and reset after disk cleanup', () => {
  const first = mergePage(emptyWindow(), page('__proto__', ['first', 'second']), 1, null);
  const next = mergePage(first, page('constructor', ['third']), 1, null);
  assert.equal(next.messageCounts.__proto__, 2);
  assert.equal(next.messageCounts.constructor, 1);
  assert.equal(next.messages.length, 2);
  const reset = mergePage(next, { ...page('replacement', ['value']), reset: true }, 1, null);
  assert.deepEqual(reset.topicNames, ['replacement']);
  assert.equal(reset.messages.length, 1);
});

test('browser rejects TCP URLs instead of silently falling back to WebSockets', () => {
  assert.throws(() => openMqttSession('mqtt://localhost:1883', {}, () => {}), /desktop app/);
});

test('desktop sessions wait for CONNACK and isolate queued events and commands across broker switches', async () => {
  const ids: string[] = [];
  const listeners = new Set<(id: string, event: MqttEvent) => void>();
  const events: MqttEvent[] = [];
  const bridge: MqttBridge = {
    async connect(id) { ids.push(id); },
    async execute(id, command) {
      assert.equal(id, ids[1]);
      if (command.type === 'unsubscribe') throw new Error('Unsubscribe failed');
    },
    async disconnect() {},
    onEvent(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  const first = openMqttSession('mqtt://first', {}, event => events.push(event), bridge);
  first.close();
  const second = openMqttSession('mqtt://second', {}, event => events.push(event), bridge);
  await Promise.resolve();
  assert.equal(listeners.size, 1);
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(events, []);
  for (const receive of listeners) {
    receive(ids[0], { type: 'closed', reconnecting: false });
    receive(ids[0], { type: 'error', message: 'stale' });
    receive(ids[1], { type: 'connected' });
  }
  assert.deepEqual(events, [{ type: 'connected' }]);
  await assert.rejects(first.execute({ type: 'publish', topic: 'a', payload: 'stale', qos: 1 }), /no longer active/);
  await assert.rejects(second.execute({ type: 'unsubscribe', topic: 'a' }), /Unsubscribe failed/);
  second.close();
  assert.equal(listeners.size, 0);
});
