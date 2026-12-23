import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paneWidths } from '../src/lib/paneWidths';

test('each sidebar can grow independently while leaving room for the workspace', () => {
  const defaults = paneWidths(1400, {}, true, true);
  assert.equal(defaults.brokers.width, 294);
  assert.equal(defaults.topics.width, 252);
  const custom = paneWidths(1400, { brokers: 320, topics: 400 }, true, true);
  assert.deepEqual(custom.brokers, { min: 256, max: 616, width: 320 });
  assert.deepEqual(custom.topics, { min: 180, max: 696, width: 400 });
  assert.equal(paneWidths(1400, { topics: 400 }, true, true).brokers.width, defaults.brokers.width);
});

test('a smaller window constrains saved choices without losing them when space returns', () => {
  const prefs = { brokers: 520, topics: 610 };
  const small = paneWidths(1040, prefs, true, true);
  assert.equal(small.brokers.width + small.topics.width, 1040 - 384);
  assert.ok(small.brokers.width >= small.brokers.min && small.topics.width >= small.topics.min);
  assert.equal(paneWidths(1040, prefs, true, false).brokers.width, 520);
  assert.equal(paneWidths(1040, prefs, false, true).topics.width, 610);
  const restored = paneWidths(1800, prefs, true, true);
  assert.equal(restored.brokers.width, 520);
  assert.equal(restored.topics.width, 610);
});

test('drawers preserve a visible backdrop without limiting an adjacent docked panel', () => {
  const mobile = paneWidths(320, {}, false, false);
  assert.equal(mobile.brokers.max, 294);
  assert.equal(mobile.topics.width, 294);
  const medium = paneWidths(1024, { brokers: 740, topics: 760 }, true, false);
  assert.equal(medium.brokers.width, 640);
  assert.equal(medium.topics.width, 760);
});
