import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HistoryView } from '../src/components/HistoryView';
import type { BrokerConfig } from '../src/types';

const broker: BrokerConfig = {
  id: 'first', name: 'Plant', protocol: 'mqtt', host: 'plant.example', port: 1883, path: '/',
  clientId: 'client', username: 'private-user', password: 'private-password',
};

function history(brokers: BrokerConfig[], brokerId: string, topic = '') {
  return renderToStaticMarkup(createElement(HistoryView, {
    brokers, target: { brokerId, topic }, visible: true, onTarget: () => {},
  }));
}

test('history waits for a topic and disables both pickers without saved brokers', () => {
  const empty = history([], '');
  assert.equal(empty.match(/<input [^>]*disabled/g)?.length, 2);
  assert.match(empty, /No saved brokers/);
  const ready = history([broker], broker.id);
  assert.match(ready, /id="history-broker"[^>]*value="Plant"/);
  assert.match(ready, /id="history-topic"[^>]*value=""/);
  assert.doesNotMatch(ready, /disabled|Search saved messages|history-auto-refresh/);
});

test('history identifies a hidden broker with a duplicate name and displays the exact selected topic', () => {
  const hidden = { ...broker, id: 'second', host: 'other.example', showInSidebar: false };
  const html = history([broker, hidden], hidden.id, '/plant//status');
  assert.match(html, /value="Plant · mqtt:\/\/other.example:1883"/);
  assert.match(html, /id="history-topic"[^>]*value="\/plant\/\/status"/);
  assert.match(html, /aria-label="Search saved messages"/);
  assert.doesNotMatch(html, /private-user|private-password/);
});
