import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Toolbar } from '../src/components/Toolbar';
import { TopicTree } from '../src/components/TopicTree';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import type { BrokerSession } from '../src/hooks/useBrokerSession';
import {
  buildTopicTree, isValidPublishTopic, isValidTopicFilter, matchesTopicFilter, publishTopics, subscribedTopics,
  brokerTopics, hasTopicPathAlias, requiresManualSubscription, scrollToTopic, subscriptionPlan, TOPIC_ROW_HEIGHT, topicWindow, visibleTopicRows,
} from '../src/lib/topics';

test('connection and reconnect never restore root wildcards, including a template with only /#', () => {
  assert.deepEqual(subscriptionPlan(['/#']), { automatic: [], manual: ['/#'], invalid: [] });
  const mixed = ['/#', '/factory/+/rpm', '#', 'room/#', '/factory/+/rpm', '$SYS/#', 'bad/#/path'];
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.deepEqual(subscriptionPlan(mixed), {
      automatic: ['/factory/+/rpm', 'room/#', '$SYS/#'],
      manual: ['/#', '#'],
      invalid: ['bad/#/path'],
    });
  }
  assert.deepEqual(subscriptionPlan(), { automatic: [], manual: [], invalid: [] });
  assert.ok(requiresManualSubscription('#'));
  assert.ok(requiresManualSubscription('/#'));
  assert.equal(requiresManualSubscription('factory/#'), false);
});

test('configured topics are visible independently of active and legacy subscriptions', () => {
  const broker = { topics: ['branch/+', 'a', '/#', ' a'], subscriptions: ['a', 'b', '/#'] };
  assert.deepEqual(brokerTopics(broker), ['branch/+', 'a', '/#', ' a', 'b']);
  assert.deepEqual(subscriptionPlan(broker.subscriptions).automatic, ['a', 'b']);
  assert.deepEqual(brokerTopics({ subscriptions: ['old/#'] }), ['old/#']);
  assert.deepEqual(brokerTopics({ topics: broker.topics }), broker.topics);
  assert.deepEqual(brokerTopics(), []);
});

test('only path-like aliases saved over root filters get a separate quick choice', () => {
  const entry = { id: 'legacy', alias: '/mqtt_backend/#', topics: ['/#'] };
  assert.ok(hasTopicPathAlias(entry));
  assert.ok(hasTopicPathAlias({ ...entry, topics: ['#'] }));
  for (const alias of ['Kitchen', '/#', '#', 'bad/#/path']) {
    assert.equal(hasTopicPathAlias({ ...entry, alias }), false);
  }
  for (const topics of [[], ['other/#'], ['/#', 'room/1']]) {
    assert.equal(hasTopicPathAlias({ ...entry, topics }), false);
  }
  assert.deepEqual(entry.topics, ['/#']);
});

test('filters permit whole-level wildcards and empty levels, publish targets do not allow wildcards', () => {
  for (const name of ['a', '/room//', '空调/状态', 'constructor', '__proto__', 'x,y']) {
    assert.equal(isValidTopicFilter(name), true);
    assert.equal(isValidPublishTopic(name), true);
  }
  for (const filter of ['+', '#', 'room/+/temp', 'room/#', '/+/#']) {
    assert.equal(isValidTopicFilter(filter), true);
    assert.equal(isValidPublishTopic(filter), false);
  }
  for (const filter of ['', 'a+', 'a#', 'a/#/', '#/x', 'a\0b', '\ud800', '车'.repeat(21846)]) {
    assert.equal(isValidTopicFilter(filter), false);
    assert.equal(isValidPublishTopic(filter), false);
  }
  assert.ok(isValidPublishTopic('车'.repeat(21845)));
});

test('subscription coverage checks include parent messages and respect system topics', () => {
  for (const [filter, name] of [['room/#', 'room'], ['room/+', 'room/'], ['+/a', '/a'], ['$SYS/#', '$SYS/load']]) {
    assert.equal(matchesTopicFilter(filter, name), true);
  }
  for (const [filter, name] of [['#', '$SYS/load'], ['+/load', '$SYS/load'], ['room/+', 'room'], ['room', 'room/']]) {
    assert.equal(matchesTopicFilter(filter, name), false);
  }
});

test('the tree keeps parent and child topics, empty levels and names inherited by plain objects', () => {
  const counts = { sensor: 4, 'sensor/temp': 2, 'sensor//temp': 1, '/room': 3, ['__proto__']: 3, constructor: 2 };
  const { roots, branches } = buildTopicTree(counts);
  const sensor = roots.get('sensor')!;
  assert.equal(sensor.topics, 3);
  assert.equal(sensor.messages, 4);
  assert.equal(sensor.children.get('temp')?.messages, 2);
  assert.equal(sensor.children.get('')?.children.get('temp')?.path, 'sensor//temp');
  assert.equal(roots.get('')?.children.get('room')?.path, '/room');
  assert.equal(roots.get('constructor')?.messages, 2);
  assert.equal(roots.get('__proto__')?.messages, 3);
  assert.deepEqual(branches, new Set(['sensor', 'sensor/', '']));
  assert.equal(buildTopicTree(counts, 'TEMP').roots.get('sensor')?.topics, 2);
});

test('a deep topic still selects its complete original name', () => {
  const path = 'a/'.repeat(5000) + 'end';
  const { roots } = buildTopicTree({ [path]: 1 });
  let node = roots.get('a')!;
  while (node.children.size) node = Array.from(node.children.values())[0];
  assert.equal(node.path, path);
  assert.equal(node.messages, 1);
});

test('sorted rows can skip nested branches without changing the topic index', () => {
  const names = ['z/b', 'x/c', 'x/b/second', 'x/b/first', 'x/b', 'x', 'z/a'];
  const { rows, branches, total } = buildTopicTree(names);
  assert.equal(total, names.length);
  assert.equal(visibleTopicRows(rows, new Set()), rows);
  assert.deepEqual(rows.map(row => row.path), ['x', 'x/b', 'x/b/first', 'x/b/second', 'x/c', 'z', 'z/a', 'z/b']);
  assert.deepEqual(visibleTopicRows(rows, branches).map(row => row.path), ['x', 'z']);
  assert.deepEqual(visibleTopicRows(rows, new Set(['x/b', 'z'])).map(row => row.path), ['x', 'x/b', 'x/c', 'z']);
  assert.deepEqual(buildTopicTree(names, 'FIRST').rows.map(row => row.path), ['x', 'x/b', 'x/b/first']);
});

test('search ignores collapsed state and counts only the matching subtrees', () => {
  const names = ['zone', 'zone/3/humidity', 'zone/2', 'zone/2/temp', 'zone/2/temp/raw', 'zone//temp', 'zone/1/temp', '/X/Temp'];
  const { rows, branches } = buildTopicTree(names);
  for (const query of [' temp ', '/2', 'zone', 'X', '/', 'none']) {
    const filtered = visibleTopicRows(rows, branches, query);
    const rebuilt = buildTopicTree(names, query);
    assert.deepEqual(filtered.map(row => [row.path, row.topics]), rebuilt.rows.map(row => [row.path, row.topics]));
  }
  assert.equal(rows.find(row => row.path === 'zone')?.topics, 7);
});

test('virtual ranges cover jumps, stale offsets after filtering, and empty results', () => {
  const height = TOPIC_ROW_HEIGHT * 10;
  const bottom = scrollToTopic(99_999, 0, height);
  assert.equal(bottom, TOPIC_ROW_HEIGHT * 99_990);
  assert.equal(scrollToTopic(99_995, bottom, height), bottom);
  assert.equal(scrollToTopic(0, bottom, height), 0);
  const range = topicWindow(100_000, bottom, height);
  assert.equal(range.end, 100_000);
  assert.ok(range.start <= 99_990 && range.start >= 99_980);
  assert.deepEqual(topicWindow(3, bottom, height), { start: 0, end: 3 });
  assert.deepEqual(topicWindow(0, 0, height), { start: 0, end: 0 });
});

test('publish choices merge, filter and sort sources without mutating the shared names', () => {
  const names = ['z/b', 'x/a', 'sensor'];
  const options = publishTopics(names, ['sensor', 'b', 'x/#'], ['c', 'x/a', '+/temp']);
  assert.deepEqual(options, ['b', 'c', 'sensor', 'x/a', 'z/b']);
  assert.deepEqual(names, ['z/b', 'x/a', 'sensor']);
});

test('the topic tree shows only real topics below the search field and retains favorite actions', () => {
  const html = renderToStaticMarkup(createElement(TopicTree, {
    subscriptions: ['sensor'], messageCounts: { sensor: 2 }, selectedTopic: null, favorites: ['sensor'],
    search: '', onSearch: () => {}, onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.doesNotMatch(html, /All topics/);
  assert.match(html, /aria-label="Filter topics"/);
  assert.match(html, /aria-label="View sensor"/);
  assert.match(html, /title="Remove sensor from favorites"/);
});

test('History can be opened to pick a broker and topic without a live connection', () => {
  function toolbar(active: boolean, selectedTopic: string | null) {
    const session = { active: active ? { id: 'a', name: 'Local' } : undefined, selectedTopic, status: 'disconnected' } as BrokerSession;
    return renderToStaticMarkup(createElement(ThemeProvider, {
      theme: { mode: 'dark', overlay: 'opaque' }, setTheme: () => {},
      children: createElement(Toolbar, {
        session, view: 'messages', onView: () => {}, showBrokers: true, showTopics: true, toggle: () => {},
      }),
    }));
  }
  assert.match(toolbar(false, null), /aria-label="History"/);
  assert.match(toolbar(true, null), /aria-label="History"/);
  assert.match(toolbar(true, 'sensor'), /aria-label="History"/);
});

test('the tree deduplicates active overlapping subscriptions and respects MQTT wildcard scopes', () => {
  const live = ['room', 'room/', 'room/hot', 'room/hot/raw', '/hot', '//hot', '$SYS/hot', 'room/hot'];
  assert.deepEqual(subscribedTopics(live, ['#']), new Set(['room', 'room/', 'room/hot', 'room/hot/raw', '/hot', '//hot']));
  assert.deepEqual(subscribedTopics(live, ['/#']), new Set(['/hot', '//hot']));
  assert.deepEqual(subscribedTopics(live, ['+/hot']), new Set(['room/hot', '/hot']));
  assert.deepEqual(subscribedTopics(live, ['room/+', 'room/hot']), new Set(['room/', 'room/hot']));
  assert.deepEqual(subscribedTopics(live, ['room/#', 'room/+', 'room', '$SYS/#', 'new', 'new']),
    new Set(['room', 'room/', 'room/hot', 'room/hot/raw', '$SYS/hot', 'new']));
  assert.deepEqual(subscribedTopics([], ['room/#']), new Set());
  assert.deepEqual(subscribedTopics(live, []), new Set());
});

test('a narrower subscription hides stale paths even if selected, favorited or searched', () => {
  const stale = '/efence_k8s_backend/status';
  const tree = (subscriptions: string[], search = '') => renderToStaticMarkup(createElement(TopicTree, {
    subscriptions, selectedTopic: stale, favorites: [stale], search,
    messageCounts: { [stale]: 6, '/mqtt_backend': 1, '/mqtt_backend/status': 2, '/mqtt_backend2/status': 3 },
    onSearch: () => {}, onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.match(tree(['/#']), /aria-label="View \/efence_k8s_backend\/status"/);
  const narrowed = tree(['/mqtt_backend/#']);
  assert.match(narrowed, /class="nx-count">2</);
  assert.match(narrowed, /aria-label="View \/mqtt_backend"/);
  assert.match(narrowed, /aria-label="View \/mqtt_backend\/status"/);
  assert.doesNotMatch(narrowed, /efence_k8s_backend|mqtt_backend2|aria-current/);
  assert.match(tree(['/mqtt_backend/#'], 'efence'), /No matching topics/);
  const disconnected = tree([]);
  assert.match(disconnected, /class="nx-count">0</);
  assert.doesNotMatch(disconnected, /data-select|efence_k8s_backend|mqtt_backend/);
});

test('an exact subscription without live messages is selectable and starred by its exact name', () => {
  const html = renderToStaticMarkup(createElement(TopicTree, {
    subscriptions: ['sensor', 'sensor/+'], topicNames: ['sensor/current'], messageCounts: { 'sensor/current': 2 },
    selectedTopic: 'sensor', favorites: [], search: 'sensor', onSearch: () => {}, onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.match(html, /aria-label="View sensor" aria-current="true"/);
  assert.match(html, /title="Messages">0</);
  assert.match(html, /title="Add sensor to favorites"/);
  assert.doesNotMatch(html, /sensor\/#/);
  assert.match(html, /title="Messages">2</);
});

test('an unsubscribed parent remains a folder without exposing its old messages', () => {
  const html = renderToStaticMarkup(createElement(TopicTree, {
    subscriptions: ['sensor/+'], topicNames: ['sensor', 'sensor/current'], messageCounts: { sensor: 7, 'sensor/current': 2 },
    selectedTopic: 'sensor', favorites: [], search: '', onSearch: () => {}, onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.doesNotMatch(html, /aria-label="View sensor"|aria-current|title="Messages">7</);
  assert.match(html, /title="Add sensor\/# to favorites"/);
  assert.match(html, /aria-label="View sensor\/current"/);
});

test('a large topic tree mounts only the initial window and reads its current message count', () => {
  const topicNames = ['sensor', ...Array.from({ length: 10_000 }, (_, i) => `sensor/${i}`)];
  const messageCounts = Object.fromEntries(topicNames.map(name => [name, 101]));
  const html = renderToStaticMarkup(createElement(TopicTree, {
    subscriptions: ['sensor/#'], topicNames, messageCounts, selectedTopic: 'sensor', favorites: [],
    search: '', onSearch: () => {}, onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.ok((html.match(/<li /g) ?? []).length < 40);
  assert.match(html, /aria-setsize="10001"/);
  assert.match(html, /aria-label="View sensor"/);
  assert.match(html, /title="Messages">101</);
});
