import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessageFeed } from '../src/components/MessageFeed';
import { TopicView } from '../src/components/TopicView';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import {
  comparePayloads, filterMessages, formatPayload, formatTime, parsePayload, readField,
} from '../src/lib/messages';

const lines = (raw: string) => formatPayload(parsePayload(raw));

test('display, selection and charts use the original JSON path for nested arrays and special keys', () => {
  const raw = '{"a.b":1,"a":{"b":2},"rows":[{"id":0},{"id":false}],"__proto__":"ok","":[],"a\\\"b":null}';
  const payload = parsePayload(raw);
  const fields = lines(raw).flatMap(line => line.field ? [line.field] : []);
  const paths = fields.map(field => field.path);
  assert.deepEqual(paths, ['["a.b"]', 'a', 'a.b', 'rows', 'rows[0]', 'rows[0].id', 'rows[1]', 'rows[1].id', '__proto__', '[""]', '["a\\"b"]']);
  for (const field of fields) assert.deepEqual(readField(payload.value, field.keys), field.value);
  assert.equal(readField(payload.value, ['constructor']), undefined);
  const selected = fields.filter(field => ['a.b', 'rows[1].id', '__proto__'].includes(field.path));
  const filtered = formatPayload(payload, selected);
  const data = JSON.parse(filtered.map(line => line.text).join('\n'));
  assert.deepEqual(data, { 'a.b': 2, 'rows[1].id': false, ['__proto__']: 'ok' });
  assert.deepEqual(filtered[2].field?.keys, ['rows', '1', 'id']);
  assert.equal(formatPayload(parsePayload('{}'), selected)[0].text, '{}');
});

test('plain text, markup and JSON primitives keep their own data type and original content', () => {
  assert.equal(parsePayload('<html>hello</html>').kind, 'HTML');
  assert.equal(parsePayload('<p>XML</p>').kind, 'XML');
  assert.equal(parsePayload('null').kind, 'JSON');
  for (const text of ['', 'false', '0', '"ok"', 'null', 'plain\ntext\n', '<script>oops()</script>']) {
    assert.equal(lines(text).map(line => line.text).join('\n'), text);
  }
});

test('split comparisons align replaced lines and keep source metadata on both sides', () => {
  const previous = lines('{"temp":1,"left":0,"unchanged":false}');
  const latest = lines('{"temp":2,"unchanged":false}');
  const rows = comparePayloads(previous, latest);
  assert.equal(rows[1].previous?.field?.value, 1);
  assert.equal(rows[1].latest?.field?.value, 2);
  assert.equal(rows[2].previous?.field?.path, 'left');
  assert.equal(rows[2].latest, undefined);
  assert.equal(rows[3].changed, false);
  assert.deepEqual(rows.flatMap(row => row.previous ?? []), previous);
  assert.deepEqual(rows.flatMap(row => row.latest ?? []), latest);
  const empty = comparePayloads(lines(''), lines('data'));
  assert.equal(empty[0].previous?.text, '');
  assert.equal(empty[0].changed, true);
});

test('history can search local 24-hour time, timestamps, topic and payload without reordering input', () => {
  const timestamp = new Date(2026, 3, 10, 14, 54, 23, 9).getTime();
  const first = { id: '1', timestamp, qos: 0, topic: 'sensor/temp', payload: 'warm' };
  const second = { ...first, id: '2', timestamp: timestamp + 61_001, topic: 'sensor/light', payload: 'bright' };
  const messages = [second, first];
  assert.equal(formatTime(timestamp), '2026-04-10 14:54:23.009');
  for (const term of ['14:54', '23.009', String(timestamp), 'TEMP', ' Warm ']) {
    assert.deepEqual(filterMessages(messages, term, false), [first]);
  }
  assert.deepEqual(filterMessages(messages, 'sensor', true), [first, second]);
  assert.deepEqual(messages, [second, first]);
});

test('live feeds sort by time in both directions and preserve delivery order for ties', () => {
  const messages = [3, 7, 2, 7].map((timestamp, index) => ({
    id: String(index), timestamp, qos: 1, topic: 'line/status', payload: 'ready',
  }));
  const [a, b, c, d] = messages;
  assert.deepEqual(filterMessages(messages, '', false), [b, d, a, c]);
  assert.deepEqual(filterMessages(messages, 'line', true), [c, a, b, d]);
  assert.deepEqual(messages, [a, b, c, d]);
});

test('object ordering and trailing commas do not create spurious changes, while array order matters', () => {
  const before = formatPayload(parsePayload('{"b":1,"a":2}'), [], true);
  const after = formatPayload(parsePayload('{"a":2,"b":1,"c":3}'), [], true);
  const changes = comparePayloads(before, after).filter(row => row.changed);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].latest?.field?.path, 'c');
  assert.ok(comparePayloads(lines('[1,2]'), lines('[2,1]')).some(row => row.changed));
  assert.ok(comparePayloads(lines('text'), lines('text,')).some(row => row.changed));
});

test('Messages and the publish preview never show an aggregate feed without a topic', () => {
  const message = { id: '1', topic: 'sensor', qos: 0, timestamp: 0, payload: 'unselected payload' };
  const result = renderToStaticMarkup(createElement(TopicView, {
    topic: null, messages: [message], onClear: () => {}, onShowTopics: () => {},
  }));
  assert.match(result, /Select a topic/);
  assert.match(result, /Open topic tree/);
  assert.doesNotMatch(result, /All topics|Back to messages|unselected payload|<article/);
});

test('message toolbar actions keep their names and state without visible text', () => {
  const message = { id: '1', topic: 'sensor', qos: 0, timestamp: 0, payload: '{"temp":21}' };
  const html = renderToStaticMarkup(createElement(ThemeProvider, {
    theme: { mode: 'light', overlay: 'opaque' }, setTheme: () => {},
    children: createElement(TopicView, { topic: 'sensor', messages: [message], onClear: () => {} }),
  }));
  assert.match(html, /data-line="1"/);
  assert.match(html, /class="nx-json-key">&quot;temp&quot;:/);
  assert.match(html, /class="nx-json-number">21</);
  for (const [label, state] of [['Toggle recent messages', 'aria-pressed'], ['Filter JSON fields', 'aria-expanded'], ['Wrap long lines', 'aria-pressed']]) {
    const action = html.match(new RegExp(`<button [^>]*aria-label="${label}"[^>]*>.*?</button>`))?.[0];
    assert.ok(action);
    assert.ok(action.includes(`title="${label}"`));
    assert.ok(action.includes(`${state}="${label === 'Wrap long lines'}"`));
    assert.match(action, /><svg .*<\/svg><\/button>$/);
  }
});

test('selected topic and recent messages render broker-provided markup as plain text', () => {
  const markup = '<img src=x onerror=alert(1)>';
  const message = { id: '1', topic: 'sensor', qos: 0, timestamp: 0, payload: JSON.stringify({ html: markup }), previousPayload: '' };
  for (const children of [
    createElement(TopicView, { topic: 'sensor', messages: [message], onClear: () => {} }),
    createElement(MessageFeed, { messages: [message], actions: null }),
  ]) {
    const result = renderToStaticMarkup(createElement(ThemeProvider, {
      theme: { mode: 'dark', overlay: 'opaque' },
      setTheme: () => {},
      children,
    }));
    assert.doesNotMatch(result, /<img|All topics|Back to messages/);
    assert.match(result, /&lt;img src=x onerror=alert\(1\)&gt;/);
  }
});
