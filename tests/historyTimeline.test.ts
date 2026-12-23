import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HistoryPage } from '../shared/history';
import { addUpdates, historyTimeline, type HistoryResults } from '../src/lib/historyTimeline';

const batch = (...numbers: number[]): HistoryPage => ({
  snapshot: 'a', skipped: 0,
  rows: numbers.map(n => ({
    id: String(n), topic: 'test', brokerId: 'local', timestamp: n, payload: String(n), qos: 0, bytes: 1,
  })),
});
const ids = (result: HistoryResults, asc: boolean) => historyTimeline(result, asc).map(row => row?.id ?? null);

for (const ascending of [false, true]) {
  const ordered = <T>(items: T[]) => ascending ? items : [...items].reverse();
  const order = ascending ? 'ascending' : 'descending';

  test(order + ' refresh keeps selected rows through overlapping windows and bursts without duplicates', () => {
    const page = batch(...ordered([1, 2, 3]));
    const result = addUpdates({ page, previous: [] }, batch(6, 5, 4), '1');
    assert.deepEqual(ids(result, ascending), ordered(['1', '2', '3', '4', '5', '6']));
    assert.equal(addUpdates(result, batch(6, 5, 4), '1'), result);
    const next = addUpdates(result, { ...batch(7, 6, 5), more: true }, '4');
    assert.deepEqual(ids(next, ascending), ordered(['1', '2', '3', '4', '5', '6', '7']));
    const burst = addUpdates(next, { ...batch(14, 13, 12), more: true }, '4');
    assert.deepEqual(ids(burst, ascending), ordered(['1', '2', '3', '4', '5', '6', null, '12', '13', '14']));
    const latest = addUpdates(burst, { ...batch(19, 18, 17), more: true }, '14');
    assert.deepEqual(ids(latest, ascending), ordered(['1', '2', '3', null, '12', '13', '14', null, '17', '18', '19']));
    assert.deepEqual(page, batch(...ordered([1, 2, 3])));
  });

  test(order + ' diffs use chronological neighbors, never a message on the other side of a gap', () => {
    const cursor = { snapshot: 'a', file: 0, end: 3 };
    const page = batch(...ordered([1, 2, 3]));
    if (ascending) page.next = cursor;
    const result = addUpdates({ page, previous: ascending ? [] : [cursor] }, batch(11, 10), '2');
    const rows = historyTimeline(result, ascending);
    assert.deepEqual(rows.map(item => item?.previousPayload), ordered([undefined, '1', '2', undefined, undefined, '10']));
    assert.deepEqual(rows.map(item => item?.id), ordered(['1', '2', '3', undefined, '10', '11']));
  });

  test(order + ' receive times are sorted and identical timestamps keep a deterministic order', () => {
    const page = batch(...ordered([1, 3, 2]));
    const updates = batch(6, 5, 4);
    for (const row of updates.rows) row.timestamp = 3;
    assert.deepEqual(ids({ page, previous: [], updates }, ascending), ordered(['1', '2', '3', '4', '5', '6']));
  });
}
