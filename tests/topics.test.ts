import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TopicTree } from '../src/components/TopicTree';
import {
  buildTopicTree, isValidPublishTopic, isValidTopicFilter, matchesTopicFilter, publishTopics,
  requiresManualSubscription, scrollToTopic, subscriptionPlan, templatePlan, TOPIC_ROW_HEIGHT, topicWindow, visibleTopicRows,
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

test('adding a template keeps saved filters and only requests missing subscriptions', () => {
  const saved = ['a/#', 'b', '/#'];
  const filters = ['b', 'a/#', 'new/+', 'new/+', '#', '/#', ' b'];
  const plan = templatePlan(filters, saved, ['a/#'], 'add');
  assert.deepEqual(plan.next, ['a/#', 'b', '/#', 'new/+', '#', ' b']);
  assert.deepEqual(plan.subscribe, ['b', 'new/+', ' b']);
  assert.deepEqual(plan.manual, ['#', '/#']);
  assert.deepEqual(saved, ['a/#', 'b', '/#']);
  assert.deepEqual(templatePlan(filters, saved, ['a/#'], 'add', ['/#']).subscribe, ['b', 'new/+', ' b', '/#']);
});

test('a template never silently activates root wildcards, even when replacing', () => {
  const add = templatePlan(['/#'], [], [], 'add');
  assert.deepEqual(add.subscribe, []);
  assert.deepEqual(add.next, ['/#']);
  assert.deepEqual(templatePlan(['/#'], ['/#'], ['/#'], 'add', ['/#']).subscribe, []);
  const replace = templatePlan(['#', 'a/#'], ['old', '/#'], ['a/#'], 'replace', ['#']);
  assert.deepEqual(replace.next, ['#', 'a/#']);
  assert.deepEqual(replace.subscribe, ['a/#']);
  assert.deepEqual(replace.removed, ['old', '/#']);
  assert.equal(templatePlan([], ['old'], [], 'replace').valid, false);
  assert.equal(templatePlan(['bad/#/level'], ['old'], [], 'add').valid, false);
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

test('a large topic tree mounts only the initial window and reads its current message count', () => {
  const topicNames = ['sensor', ...Array.from({ length: 10_000 }, (_, i) => `sensor/${i}`)];
  const messageCounts = Object.fromEntries(topicNames.map(name => [name, 101]));
  const html = renderToStaticMarkup(createElement(TopicTree, {
    topicNames, messageCounts, selectedTopic: 'sensor', favorites: [],
    onSelectTopic: () => {}, onFavorite: () => {},
  }));
  assert.ok((html.match(/<li /g) ?? []).length < 40);
  assert.match(html, /aria-setsize="10001"/);
  assert.match(html, /aria-label="View sensor"/);
  assert.match(html, /title="Messages">101</);
});
