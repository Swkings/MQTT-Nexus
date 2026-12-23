import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  brokerUrl, defaultBroker, parseBackup, parseBrokers, parseCredentials, parseTemplates,
} from '../src/lib/config';

const broker = defaultBroker(['sensors/#']);
const backup = {
  format: 'mqtt-nexus-config',
  version: 1,
  data: {
    brokers: [broker],
    savedHosts: [{ id: 'host', alias: 'Local', host: 'localhost' }],
    savedCredentials: [{ id: 'cred', alias: 'Dev', username: 'user', password: ' pass ' }],
    savedTopicTemplates: [{ id: 'template', alias: 'System', topics: ['$SYS/#'] }],
    theme: { mode: 'light', overlay: 'transparent' },
  },
};

test('version 1 backups keep broker favorites, credentials, templates, and theme', () => {
  const restored = parseBackup(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), backup.data);
  assert.equal(brokerUrl(restored.brokers[0]), 'ws://broker.emqx.io:8083/mqtt');
  assert.deepEqual(parseBrokers([]), []);
});

test('local and backup parsing preserve sidebar choices without adding a field to legacy brokers', () => {
  const brokers = [
    broker, { ...broker, id: 'visible', showInSidebar: true }, { ...broker, id: 'hidden', showInSidebar: false },
  ];
  const data = { ...backup.data, brokers };
  const local = parseBrokers(brokers, [], () => assert.fail('unexpected recovery'));
  const imported = parseBackup(JSON.parse(JSON.stringify({ ...backup, data }))).brokers;
  for (const restored of [local, imported]) {
    assert.equal(Object.hasOwn(restored[0], 'showInSidebar'), false);
    assert.deepEqual(JSON.parse(JSON.stringify(restored)), brokers);
  }
});

test('configured topics keep their order separately from subscriptions and favorites', () => {
  const topics = ['room/+', '/#', 'room/+', '/mqtt_backend/#', '#'];
  const brokers = [broker, { ...broker, id: 'configured', topics }, { ...broker, id: 'empty', topics: [] }];
  const data = { ...backup.data, brokers };
  const local = parseBrokers(brokers, [], () => assert.fail('unexpected recovery'));
  const imported = parseBackup(JSON.parse(JSON.stringify({ ...backup, data }))).brokers;
  for (const [legacy, configured, empty] of [local, imported]) {
    assert.equal(Object.hasOwn(legacy, 'topics'), false);
    assert.deepEqual(configured.topics, ['room/+', '/#', '/mqtt_backend/#', '#']);
    assert.deepEqual(configured.subscriptions, []);
    assert.deepEqual(configured.favoriteTopics, broker.favoriteTopics);
    assert.deepEqual(empty.topics, []);
  }
});

test('local recovery preserves editable topic strings while backup import rejects invalid topics', () => {
  for (const [topics, expected, incomplete] of [
    [null, [], true],
    ['room/+', [], true],
    [['bad/#/level'], ['bad/#/level'], false],
    [['room/+', 2], ['room/+'], true],
  ] as const) {
    const brokers = [{ ...broker, topics }];
    let recovered = false;
    const [local] = parseBrokers(brokers, [], () => { recovered = true; });
    assert.deepEqual(local.topics, expected);
    assert.equal(recovered, incomplete);
    assert.throws(() => parseBackup({ ...backup, data: { ...backup.data, brokers } }));
  }
});

test('an invalid sidebar choice defaults to visible locally and prevents backup import', () => {
  for (const showInSidebar of ['false', 0, null]) {
    const brokers = [{ ...broker, showInSidebar }];
    let recovered = false;
    const local = parseBrokers(brokers, [], () => { recovered = true; });
    assert.ok(recovered);
    assert.deepEqual(local, parseBrokers([broker]));
    assert.throws(() => parseBackup({ ...backup, data: { ...backup.data, brokers } }));
  }
});

test('URL-only brokers migrate with protocol-specific defaults and honor explicit endpoints on later edits', () => {
  const legacy = { id: 'a', name: 'A', url: 'mqtts://guest:p%40ss@localhost' };
  const [restored] = parseBrokers([legacy], ['room/#']);
  assert.equal(brokerUrl(restored), 'mqtts://localhost:8883');
  assert.equal(restored.password, 'p@ss');
  assert.equal(restored.username, 'guest');
  assert.deepEqual(restored.favoriteTopics, ['room/#']);
  assert.deepEqual(restored.subscriptions, []);
  assert.ok(restored.clientId);
  const [edited] = parseBrokers([{ ...restored, url: legacy.url, host: 'other', port: 1888 }]);
  assert.equal(brokerUrl(edited), 'mqtts://other:1888');
  const [ws] = parseBrokers([{ ...legacy, url: 'wss://[::1]/mqtt?env=dev' }]);
  assert.equal(brokerUrl(ws), 'wss://[::1]:443/mqtt?env=dev');
});

test('only explicitly saved subscriptions are restored, separately from favorites and templates', () => {
  const legacy = { id: 'a', name: 'A', url: 'mqtt://localhost', favoriteTopics: ['/#', '#'] };
  for (const subscriptions of [undefined, [], ['/line/+/status', 'other/#'], ['/#'], ['#']]) {
    const data = { ...backup.data, brokers: [{ ...legacy, subscriptions }] };
    const [restored] = parseBackup({ ...backup, data }).brokers;
    assert.deepEqual(restored.subscriptions, subscriptions ?? []);
    assert.deepEqual(restored.favoriteTopics, ['/#', '#']);
  }
});

test('validation rejects malformed connections, duplicate IDs and invalid templates before replacing data', () => {
  const data = backup.data;
  for (const invalid of [
    { ...backup, version: 2 }, { ...backup, data: null },
    ...[
      { brokers: [broker, broker] }, { brokers: null }, { brokers: [{ ...broker, protocol: 'http' }] },
      { brokers: [{ ...broker, port: 0 }] }, { brokers: [{ ...broker, subscriptions: ['a/#/b'] }] },
      { savedTopicTemplates: [{ id: '1', alias: 'bad', topics: [2] }] },
      { savedHosts: 'bad' }, { savedCredentials: [{}] }, { theme: { mode: 'other', overlay: 'opaque' } },
    ].map(modification => ({ ...backup, data: { ...data, ...modification } })),
  ]) assert.throws(() => parseBackup(invalid));
});

test('local recovery keeps old filters editable and credentials intact while backup import stays strict', () => {
  const local = {
    ...broker, id: 'private', username: ' user ', password: ' pass ',
    subscriptions: ['plant/#', 'bad/#/level', ' plant ', 'plant', ''], favoriteTopics: ['a+', 'room/+'],
  };
  const brokers = [local, broker];
  const original = JSON.stringify(brokers);
  const recovered = parseBrokers(brokers, [], () => assert.fail('no entries lost'));
  assert.deepEqual(JSON.parse(JSON.stringify(recovered)), brokers);
  assert.equal(JSON.stringify(brokers), original);
  assert.throws(() => parseBackup({ ...backup, data: { ...backup.data, brokers } }));
  const templates = [{ id: 'legacy', alias: 'Plant', topics: local.subscriptions }];
  assert.deepEqual(parseTemplates(templates, () => assert.fail('no entries lost')), templates);
  assert.throws(() => parseTemplates(templates));
});

test('a malformed local entry cannot displace unrelated brokers, credential records or topic filters', () => {
  const stored = {
    ...broker, id: 'edge', port: '8083', path: undefined, username: 'legacy', password: ' secret ',
    subscriptions: ['valid', null, 'valid/+', 2], favoriteTopics: 'invalid',
  };
  let incomplete = false;
  const recover = () => { incomplete = true; };
  const [first, second] = parseBrokers([
    { id: 'edge', url: 'bad' }, null, stored, { ...broker, id: 'edge' }, broker,
  ], [], recover);
  assert.ok(incomplete);
  assert.equal(first.id, 'edge');
  assert.equal(first.password, ' secret ');
  assert.equal(first.clientId, broker.clientId);
  assert.equal(brokerUrl(first), 'ws://broker.emqx.io:8083/mqtt');
  assert.deepEqual(first.subscriptions, ['valid', 'valid/+']);
  assert.deepEqual(first.favoriteTopics, []);
  assert.deepEqual(second, parseBrokers([broker])[0]);
  incomplete = false;
  const credentials = backup.data.savedCredentials;
  assert.deepEqual(parseCredentials([{}, ...credentials], recover), credentials);
  assert.ok(incomplete);
});
