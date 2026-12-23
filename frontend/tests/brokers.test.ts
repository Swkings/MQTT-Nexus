import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrokerConnection } from '../src/components/BrokerConnection';
import { isSidebarBroker, matchesBroker, setSidebarVisibility } from '../src/lib/brokers';
import type { BrokerConfig } from '../src/types';

const broker: BrokerConfig = {
  id: 'a', name: 'West Plant', protocol: 'wss', host: 'edge.example', port: 443,
  path: '/MQTT', clientId: 'station-1', favoriteTopics: ['sensors/#'],
};

test('each connection state uses a distinct icon with a tooltip and an accessible action', () => {
  const icons = new Set<string>();
  for (const [status, label, action] of [
    ['connected', 'Connected', 'Disconnect'],
    ['connecting', 'Connecting…', 'Cancel connection'],
    ['disconnected', 'Disconnected', 'Reconnect'],
    ['error', 'Connection failed', 'Reconnect'],
  ] as const) {
    const session = { active: broker, status, select() {} };
    const inline = renderToStaticMarkup(createElement(BrokerConnection, { session }));
    const toolbar = renderToStaticMarkup(createElement(BrokerConnection, { session, compact: true }));
    for (const html of [inline, toolbar]) {
      assert.ok(html.includes(`title="${broker.name} · ${label} · ${action}"`));
      assert.ok(html.includes(`aria-label="${action}"`));
      assert.match(html, /role="status"[^>]*class="sr-only"/);
      assert.match(html, /<button [^>]*><svg .*<\/svg><\/button>/);
    }
    assert.equal(inline.replace(/<span [^>]*class="sr-only">.*?<\/span>|<[^>]*>/g, ''), '');
    assert.ok(toolbar.includes(`data-connection="${status}"`));
    icons.add(inline.match(/<svg .*<\/svg>/)![0]);
  }
  assert.equal(icons.size, 4);
});

test('only brokers explicitly hidden are excluded from the sidebar', () => {
  assert.ok(isSidebarBroker(broker));
  assert.ok(isSidebarBroker({ ...broker, showInSidebar: true }));
  assert.equal(isSidebarBroker({ ...broker, showInSidebar: false }), false);
});

test('broker search matches the name or current URL regardless of case, whitespace and visibility', () => {
  const hidden = { ...broker, showInSidebar: false, url: 'mqtt://old.example' };
  for (const search of ['  ', '  WEST p ', 'WSS://EDGE', ':443/mqtt ']) assert.ok(matchesBroker(hidden, search));
  for (const search of ['old.example', 'station-1', 'sensors']) assert.equal(matchesBroker(hidden, search), false);
});

test('batch visibility changes keep order and copy only selected brokers with a different state', () => {
  const brokers = [
    broker, { ...broker, id: 'b' }, { ...broker, id: 'c', showInSidebar: false },
    { ...broker, id: 'd', showInSidebar: true },
  ];
  const initial = structuredClone(brokers);
  const hidden = setSidebarVisibility(brokers, new Set(['d', 'c', 'a']), false);
  assert.deepEqual(brokers, initial);
  assert.deepEqual(hidden, [
    { ...broker, showInSidebar: false }, brokers[1], brokers[2], { ...brokers[3], showInSidebar: false },
  ]);
  assert.equal(hidden[1], brokers[1]);
  assert.equal(hidden[2], brokers[2]);
  const shown = setSidebarVisibility(hidden, new Set(['a']), true);
  assert.deepEqual(shown[0], { ...broker, showInSidebar: true });
  assert.equal(hidden[0].showInSidebar, false);
});

test('unchanged visibility preserves the original array, including implicit visibility', () => {
  const brokers = [broker, { ...broker, id: 'b', showInSidebar: false }];
  assert.equal(setSidebarVisibility(brokers, new Set(['a', 'missing']), true), brokers);
  assert.equal(setSidebarVisibility(brokers, new Set(['b']), false), brokers);
  assert.equal(setSidebarVisibility(brokers, new Set(), false), brokers);
});
