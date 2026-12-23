import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBrokerConfig, requiresSessionReset } from '../src/lib/brokerConfig';
import type { BrokerConfig } from '../src/types';

const active: BrokerConfig = {
  id: 'a', name: 'Plant', showInSidebar: false,
  protocol: 'wss', host: 'example.org', port: 443, path: '/mqtt',
  clientId: 'one', username: ' user ', password: ' secret "字" ',
  subscriptions: ['room/+', 'room/temperature'], favoriteTopics: ['sensors/#'],
};
const other = { ...active, id: 'b', username: '', password: '', clientId: 'two' };

function errorFor(text: string) {
  const result = parseBrokerConfig(text);
  assert.ok('error' in result);
  assert.doesNotMatch(result.error, /secret/);
  return result.error;
}

test('broker JSON accepts an empty list, duplicate names and reordered entries without losing credentials', () => {
  assert.deepEqual(parseBrokerConfig('[]'), { brokers: [] });
  const brokers = [other, active];
  const text = JSON.stringify(brokers, null, 4);
  assert.deepEqual(parseBrokerConfig(text), { brokers });
  const reordered = brokers.map(item => Object.fromEntries(Object.entries(item).reverse()));
  assert.deepEqual(parseBrokerConfig(JSON.stringify(reordered)), { brokers });
});

test('broker JSON uses the strict importer for legacy URLs, defaults and topic normalization', () => {
  const legacy = {
    id: 'legacy', name: 'Plant', url: 'mqtts://guest:p%40ss@localhost', subscriptions: ['room/+', 'room/+'],
  };
  const result = parseBrokerConfig(JSON.stringify([legacy]));
  assert.ok('brokers' in result);
  const [broker] = result.brokers;
  assert.equal(broker.username, 'guest');
  assert.equal(broker.password, 'p@ss');
  assert.equal(broker.port, 8883);
  assert.ok(broker.clientId);
  assert.deepEqual(broker.subscriptions, ['room/+']);
  assert.deepEqual(broker.favoriteTopics, []);
  assert.equal(Object.hasOwn(broker, 'topics'), false);
  assert.equal(Object.hasOwn(broker, 'showInSidebar'), false);
  assert.match(errorFor(JSON.stringify([{ ...active, ...legacy }])), /url/);
  assert.match(errorFor(JSON.stringify([{ ...legacy, url: 'mqtt://guest:secret@[bad' }])), /url/);
  assert.match(errorFor(JSON.stringify([{ ...legacy, password: null }])), /password/);
});

test('broker JSON can add and clear configured topics without resetting the session', () => {
  const configured = { ...active, topics: ['/mqtt_backend/#', '/#'] };
  const result = parseBrokerConfig(JSON.stringify([configured]));
  assert.deepEqual(result, { brokers: [configured] });
  assert.equal(requiresSessionReset(active, [configured]), false);
  assert.equal(requiresSessionReset(configured, [{ ...active, topics: [] }]), false);
});

test('invalid syntax and wrong document shapes give safe errors without echoing input', () => {
  for (const text of ['', '[{"password":secret}]', '[\n{"password": "secret"},\n]']) {
    assert.match(errorFor(text), /Invalid JSON/);
  }
  for (const value of [null, true, 'secret', { brokers: [active] }]) {
    assert.match(errorFor(JSON.stringify(value)), /array/);
  }
  for (const value of [null, [], 'secret']) {
    assert.match(errorFor(JSON.stringify([active, value])), /Broker 2.*object/);
  }
});

test('a bad broker rejects the entire array and identifies its position and field', () => {
  for (const [key, values] of Object.entries({
    id: ['  ', 3, undefined], name: ['\t', null, undefined], showInSidebar: ['false', 1],
    protocol: ['https', 2], host: ['mqtt://localhost', ''], port: ['443', 0, 65536, 1.2],
    path: ['/#', null], clientId: [null], username: [true], password: [{ value: 'secret' }],
    topics: [null, 'a', [42], ['a', 'a/#/b']], subscriptions: ['a', ['a', 'a/#/b']], favoriteTopics: [[null], ['bad+']],
    misspelled: ['secret'], constructor: [false],
  })) {
    for (const value of values) {
      const error = errorFor(JSON.stringify([active, { ...other, [key]: value }]));
      assert.match(error, /Broker 2/);
      assert.ok(error.includes(key), error);
    }
  }
  assert.match(errorFor(JSON.stringify([active, active])), /Broker 2.*Duplicate.*id/);
});

test('session is reset for removal, identity, endpoint, credential or subscription changes', () => {
  assert.equal(requiresSessionReset(active, []), true);
  for (const changes of [
    { id: 'c' }, { protocol: 'ws' }, { host: 'edge.local' }, { port: 8443 }, { path: '/other' },
    { username: 'user' }, { password: undefined }, { clientId: 'other' },
    { subscriptions: [] }, { subscriptions: ['room/+', 'room/humidity'] },
  ]) assert.equal(requiresSessionReset(active, [other, { ...active, ...changes }]), true);
});

test('session survives cosmetic edits, other broker changes and equivalent connection settings', () => {
  assert.equal(requiresSessionReset(undefined, [active]), false);
  const cosmetic = {
    ...active, showInSidebar: true, name: 'Renamed', favoriteTopics: [], subscriptions: [...active.subscriptions!],
  };
  assert.equal(requiresSessionReset(active, [{ ...other, password: 'changed' }, cosmetic]), false);
  assert.equal(requiresSessionReset(active, [{ ...active, subscriptions: [...active.subscriptions!].reverse() }]), false);
  const tcp = { ...active, protocol: 'mqtt', subscriptions: undefined };
  assert.equal(requiresSessionReset(tcp, [{ ...tcp, subscriptions: [], path: '/unused' }]), false);
});
