import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyRange } from '../src/lib/historyRange';

test('an empty endpoint does not restrict a local history search', () => {
  const instant = new Date(2026, 11, 22, 18, 5, 0).getTime();
  assert.deepEqual(historyRange('', ''), { from: undefined, to: undefined });
  assert.deepEqual(historyRange('2026-12-22T18:05', ''), { from: instant, to: undefined });
  assert.deepEqual(historyRange('', '2026-12-22T18:05'), { from: undefined, to: instant + 999 });
});

test('equal endpoints include every millisecond of the selected local second', () => {
  const time = '2024-02-29T23:59:59';
  const instant = new Date(2024, 1, 29, 23, 59, 59).getTime();
  assert.deepEqual(historyRange(time, time), { from: instant, to: instant + 999 });
});

test('history rejects reversed, invalid or nonlocal times', () => {
  assert.throws(() => historyRange('2026-12-22T18:05:01', '2026-12-22T18:05'), /Start time/);
  for (const invalid of ['2026-02-29T18:05', '2026-12-22T24:00', '2026-12-22T02:05Z', 'invalid']) {
    assert.throws(() => historyRange('', invalid), /valid local/);
  }
});
