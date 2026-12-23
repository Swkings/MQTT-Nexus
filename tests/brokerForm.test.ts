import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { addBrokerTopics, brokerDraft, changeProtocol, parseBroker, parseHost, parseLibraryItem } from '../src/lib/brokerForm';
import { subscriptionPlan } from '../src/lib/topics';

test('library choices append to the broker without silently enabling or replacing subscriptions', () => {
  const picked = ['/mqtt_backend/#', 'plant/zone,1', '/a\\b', ' room ', '/#', 'alarms/#'];
  const draft = { ...brokerDraft(null, true), name: 'Local', topics: '/#\nalarms/#' };
  const added = { ...draft, ...addBrokerTopics(draft, [...picked, ...picked]) };
  const saved = parseBroker(added);
  assert.ok('value' in saved);
  assert.deepEqual(saved.value.topics, ['/#', 'alarms/#', ...picked.slice(0, 4)]);
  assert.deepEqual(saved.value.subscriptions, ['/#', 'alarms/#']);
  assert.deepEqual(subscriptionPlan(saved.value.subscriptions).automatic, ['alarms/#']);
  const reopened = brokerDraft({ id: 'test', ...saved.value }, true);
  assert.deepEqual(addBrokerTopics(reopened, picked), { topics: added.topics, inactiveTopics: added.inactiveTopics });
  const enabled = parseBroker({ ...reopened, inactiveTopics: reopened.inactiveTopics.slice(1) });
  assert.ok('value' in enabled);
  assert.deepEqual(enabled.value.subscriptions, ['/#', 'alarms/#', '/mqtt_backend/#']);
});

test('topics saved without a separate name retain the entered filter', () => {
  const item = parseLibraryItem('topics', { alias: '', topics: '/mqtt_backend/#' }, []);
  assert.ok('value' in item && 'topics' in item.value);
  assert.equal(item.value.alias, '/mqtt_backend/#');
  assert.deepEqual(item.value.topics, ['/mqtt_backend/#']);
});

test('new brokers have usable defaults for the runtime and protocol', () => {
  const web = brokerDraft(null, false);
  const desktop = brokerDraft(null, true);
  assert.deepEqual([web.protocol, web.port, web.path], ['ws', '8083', '/mqtt']);
  assert.deepEqual([desktop.protocol, desktop.port, desktop.path], ['mqtt', '1883', '/']);
  assert.equal(changeProtocol(desktop, 'mqtts').port, '8883');
  const secure = changeProtocol(desktop, 'wss');
  assert.deepEqual([secure.port, secure.path], ['8084', '/mqtt']);
});

test('editing preserves custom endpoints and clears stale legacy URLs', () => {
  const draft = brokerDraft({
    id: 'broker', name: ' Edge ', clientId: 'client', protocol: 'ws',
    url: 'ws://old:8083/mqtt', host: 'new', port: 4567, path: 'bridge?x=1',
    subscriptions: ['factory/+/temperature', 'alerts/#'], username: ' user ', password: ' secret ',
  }, false);
  const result = parseBroker(changeProtocol(draft, 'wss'));
  assert.ok('value' in result);
  assert.deepEqual(result.value, {
    name: 'Edge', clientId: 'client', protocol: 'wss', host: 'new', port: 4567,
    path: '/bridge?x=1', url: undefined, username: ' user ', password: ' secret ',
    topics: ['factory/+/temperature', 'alerts/#'], subscriptions: ['factory/+/temperature', 'alerts/#'],
  });
});

test('broker and library entries share host and filter validation', () => {
  for (const host of ['', 'ws://test', 'name:1883', 'name/path', 'name@host', 'a b', '[::1]:80']) {
    assert.equal(parseHost(host), null, host);
    assert.ok('error' in parseLibraryItem('hosts', { alias: 'test', host }, []));
  }
  assert.equal(parseHost(' localhost '), 'localhost');
  assert.equal(parseHost('::1'), '[::1]');
  assert.equal(parseHost('[2001:db8::1]'), '[2001:db8::1]');

  const draft = { ...brokerDraft(null, false), name: 'Test' };
  for (const port of ['', '0', '3.5', '2e2', '-1', '65536']) {
    assert.ok('error' in parseBroker({ ...draft, port }), port);
  }
  assert.ok('value' in parseBroker({ ...draft, port: '65535' }));
  for (const topics of ['bad/#/filter', 'level+', 'good\nwrong/#bad']) {
    assert.ok('error' in parseBroker({ ...draft, topics }), topics);
    assert.ok('error' in parseLibraryItem('topics', { alias: 'test', topics }, []), topics);
  }
  assert.ok('error' in parseLibraryItem('topics', { alias: 'test', topics: '\n,\n' }, []));
});

test('saving from the broker editor and library rejects duplicate aliases but allows editing the same ID', () => {
  const items = [{ id: '1', alias: 'Office', username: 'alice', password: ' secret ' }];
  const draft = { alias: ' OFFICE ', username: ' alice ', password: ' secret ' };
  assert.ok('error' in parseLibraryItem('credentials', draft, items));
  assert.deepEqual(parseLibraryItem('credentials', { ...draft, id: '1' }, items), {
    value: { id: '1', alias: 'OFFICE', username: 'alice', password: ' secret ' },
  });
  assert.ok('error' in parseLibraryItem('credentials', { alias: 'Empty' }, []));
});

test('topic templates and connection subscriptions share deduplication', () => {
  const topics = 'plant/+/alerts\nplant/+/alerts\n\nplant/#';
  const template = parseLibraryItem('topics', { id: '1', alias: 'Plant', topics }, []);
  const broker = parseBroker({ ...brokerDraft(null, false), name: 'Plant', topics });
  assert.ok('value' in template && 'topics' in template.value);
  assert.ok('value' in broker);
  assert.deepEqual(template.value.topics, ['plant/+/alerts', 'plant/#']);
  assert.deepEqual(broker.value.subscriptions, template.value.topics);
});

test('editing a broker round-trips literal commas and backslashes alongside legacy separators', () => {
  const subscriptions = ['sensors/west,2', 'room/a\\b', 'a\\,b'];
  const draft = brokerDraft({
    id: 'test', name: 'Office', clientId: 'client', protocol: 'ws',
    host: 'localhost', port: 8083, path: '/mqtt', subscriptions,
  }, false);
  const parsed = parseBroker({ ...draft, topics: draft.topics + ',new/topic,other/topic' });
  assert.ok('value' in parsed);
  assert.deepEqual(parsed.value.subscriptions, [...subscriptions, 'new/topic', 'other/topic']);
});

test('broker and template edits preserve MQTT spaces and deduplicate exact filters only', () => {
  const subscriptions = ['plant', ' plant', 'plant ', ' plant ', ' ', ' room,2 '];
  const draft = brokerDraft({
    id: 'test', name: 'Office', clientId: 'client', protocol: 'ws',
    host: 'localhost', port: 8083, path: '/mqtt', subscriptions,
  }, false);
  const topics = draft.topics + '\r\n plant\nplant , ';
  const parsed = parseBroker({ ...draft, topics });
  const template = parseLibraryItem('topics', { alias: 'test', topics }, []);
  assert.ok('value' in parsed && 'value' in template && 'topics' in template.value);
  assert.deepEqual(parsed.value.subscriptions, subscriptions);
  assert.deepEqual(template.value.topics, parsed.value.subscriptions);
  assert.ok('error' in parseBroker({ ...draft, topics: 'x/ + ' }));
});
