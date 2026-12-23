import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { HistoryReader, type HistoryQuery } from '../shared/history';
import { MessageLog, VIEW_BYTES, topicDirectory, type ReceivedMessage } from '../shared/messageLog';
import { openNodeFiles } from './support/nodeLogFiles';

const query: HistoryQuery = { brokerId: 'local', topic: 'line/temp', limit: 10 };
const row = (n: number, payload = String(n)): ReceivedMessage => ({
  brokerId: query.brokerId, topic: query.topic, timestamp: n, payload, qos: 1,
});

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'mqtt-history-'));
  const files = await openNodeFiles(root);
  const log = new MessageLog(files);
  t.after(async () => {
    await log.close();
    await rm(root, { recursive: true, force: true });
  });
  return { root, files, log, history: new HistoryReader(log) };
}

test('disk-only pages cross rotations, filter inclusively, isolate parent/child and resume from stable cursors', async t => {
  const { root, log } = await fixture(t);
  const pad = '测'.repeat(750);
  for (let start = 0; start < 1020; start += 60) {
    await log.append(Array.from({ length: 60 }, (_, i) => row(start + i, (start + i) + pad)));
  }
  await log.append([
    { ...row(1011), brokerId: 'other' }, { ...row(1011), topic: query.topic + '/child' },
    { ...row(1011), topic: 'line' },
  ]);
  await log.close();
  const reopened = new MessageLog(await openNodeFiles(root));
  t.after(() => reopened.close());
  const reader = new HistoryReader(reopened);
  const filter = { ...query, from: 490, to: 1010, limit: 50 };
  const first = await reader.page(filter);
  assert.equal(first.rows[0].timestamp, 1010);
  assert.equal(first.rows.length, 50);
  assert.ok(first.start && first.next);
  await reopened.append([row(1010, 'arrived while browsing')]);
  const values = [...first.rows];
  let cursor = first.next;
  for (;;) {
    const page = await reader.page({ ...filter, cursor });
    assert.deepEqual(page.start, cursor);
    values.push(...page.rows);
    if (!page.next) break;
    cursor = page.next;
  }
  assert.deepEqual(values.map(item => item.timestamp), Array.from({ length: 521 }, (_, i) => 1010 - i));
  assert.ok(values.every(item => item.payload === item.timestamp + pad));
  assert.deepEqual(await reader.page({ ...filter, cursor: first.start }), first);
  assert.equal((await reader.page(filter)).rows[0].payload, 'arrived while browsing');
  await assert.rejects(reader.page({ ...filter, cursor: first.next }), /expired/);
});

test('refresh replaces cursor snapshots but keeps history IDs stable across appends and pages', async t => {
  const { log, history, files } = await fixture(t);
  const filter = { ...query, limit: 2 };
  const message = row(1, '温度');
  await log.append([message, message]);
  const [{ name }] = await files.list();
  const first = await history.page(filter);
  assert.deepEqual(first.rows.map(item => item.id), [
    basename(name) + '-' + Buffer.byteLength(JSON.stringify(message) + '\n'),
    basename(name) + '-0',
  ]);
  const refresh = await history.page(filter);
  assert.deepEqual(refresh.rows, first.rows);
  assert.notEqual(refresh.start?.snapshot, first.start?.snapshot);

  await log.append([message]);
  const latest = await history.page(filter);
  assert.notEqual(latest.rows[0].id, first.rows[0].id);
  assert.equal(latest.rows[1].id, first.rows[0].id);
  await assert.rejects(history.page({ ...filter, cursor: refresh.start }), /expired/);
  assert.ok(latest.next);
  const older = await history.page({ ...filter, cursor: latest.next });
  assert.deepEqual(older.rows, first.rows.slice(1));
});

test('one page reads bounded byte ranges and stops at the first extra matching row', async t => {
  const { log, files } = await fixture(t);
  const payload = 'x'.repeat(16 * 1024);
  for (let i = 0; i < 40; i++) await log.append(Array.from({ length: 10 }, (_, j) => row(i * 10 + j, payload)));
  const ranges: number[] = [];
  const original = files.read.bind(files);
  files.read = (name, batch) => {
    ranges.push(...batch.map(range => range.length));
    return original(name, batch);
  };
  files.list = () => { throw Error('Unexpected full broker scan'); };
  const reader = new HistoryReader(log);
  const first = await reader.page(query);
  assert.equal(first.rows.length, 10);
  assert.ok(first.next);
  assert.ok(ranges.every(size => size <= 65536));
  assert.equal(ranges.length, 3);
  const second = await reader.page({ ...query, cursor: first.next });
  assert.equal(second.rows[0].timestamp, 389);
  assert.equal(ranges.length, 6);
});

test('range lookahead skips unrelated closed segments after restart even with nonmonotonic timestamps', async t => {
  const { log, root } = await fixture(t);
  const text = 'y'.repeat(2200);
  for (let i = 0; i < 5; i++) {
    await log.append(Array.from({ length: 500 }, (_, j) => row(i === 1 && j === 6 ? 7000 : i * 500 + j, text)));
  }
  await log.append(Array.from({ length: 10 }, (_, i) => row(8000 + i)));
  await log.close();

  const reopened = new MessageLog(await openNodeFiles(root));
  t.after(() => reopened.close());
  const read = reopened.readBlock.bind(reopened);
  let bytes = 0;
  reopened.readBlock = (name, offset, length) => {
    bytes += length;
    return read(name, offset, length);
  };
  const reader = new HistoryReader(reopened);
  const recent = await reader.page({ ...query, from: 8000, to: 8009 });
  assert.equal(recent.rows.length, 10);
  assert.equal(recent.next, undefined);
  assert.ok(bytes < 4096, 'only the open file and closed file tails should be read');
  const outlier = await reader.page({ ...query, from: 7000, to: 7000 });
  assert.deepEqual(outlier.rows.map(item => item.timestamp), [7000]);
  assert.ok(bytes < 1200000);
});

test('UTF-8 and escaped LF across blocks, page byte cap, oversized records and exact page boundaries', async t => {
  const { log, history } = await fixture(t);
  const payload = '数\n值\u0000'.repeat(50000);
  const big = '星'.repeat(800000);
  await log.append([row(1, big), row(2, payload), row(3, payload), row(4, payload), row(5, payload)]);
  const first = await history.page(query);
  assert.ok(first.next && first.rows.length > 0 && first.rows.length < 4);
  assert.ok(first.rows.reduce((sum, msg) => sum + msg.bytes, 0) <= VIEW_BYTES);
  const seen = [...first.rows];
  let cursor = first.next;
  for (;;) {
    const next = await history.page({ ...query, cursor });
    seen.push(...next.rows);
    if (!next.next) break;
    cursor = next.next;
  }
  assert.deepEqual(seen.map(m => m.timestamp), [5, 4, 3, 2, 1]);
  assert.ok(seen.every(msg => msg.payload === (msg.timestamp === 1 ? big : payload)));
  const exact = await history.page({ ...query, limit: 2, from: 3, to: 4 });
  assert.equal(exact.rows.length, 2);
  assert.equal(exact.next, undefined);
});

test('equal timestamps use positions, malformed lines are skipped, and cursors cannot escape a query', async t => {
  const { files, history } = await fixture(t);
  const folder = await topicDirectory(query.brokerId, query.topic);
  const path = folder + '/messages-1740000000000-' + crypto.randomUUID() + '.jsonl';
  const writer = await files.create(path);
  const data = [JSON.stringify(row(1, 'a')), 'oops', JSON.stringify({ ...row(1), brokerId: 'other' }),
    JSON.stringify({ ...row(1), topic: 'wrong' }), JSON.stringify(row(1, 'b')), JSON.stringify(row(1, 'c')), '{"topic":'];
  await writer.append(Buffer.from(data.join('\r\n')));
  await writer.close();
  const filter = { ...query, from: 1, to: 1, limit: 2 };
  const first = await history.page(filter);
  assert.deepEqual(first.rows.map(m => m.payload), ['c', 'b']);
  assert.equal(first.skipped, 2);
  const cursor = first.next!;
  await assert.rejects(history.page({ ...filter, cursor, brokerId: 'other' }), /expired/);
  await assert.rejects(history.page({ ...filter, cursor: { ...cursor, file: -1 } }), /expired/);
  await assert.rejects(history.page({ ...filter, cursor: { ...cursor, end: 9999999 } }), /expired/);
  const second = await history.page({ ...filter, cursor });
  assert.deepEqual(second.rows.map(m => m.payload), ['a']);
  assert.equal(second.next, undefined);
  await files.remove(path);
  await assert.rejects(history.page({ ...filter, cursor }), /expired/);
});

test('topic suggestions are broker-scoped and recover original names even for hashed paths', async t => {
  const { history, log } = await fixture(t);
  const names = ['space ', 'a', 'a/b', '温度/%literal', '/empty//', 'x'.repeat(160), 'a/'.repeat(100)];
  await log.append([...names.map(topic => ({ ...row(1), topic })), { ...row(1), brokerId: 'other' }]);
  assert.deepEqual(await history.topics('local', ''), names.sort());
  assert.deepEqual(await history.topics('local', 'b'), ['a/b']);
  assert.deepEqual(await history.topics('other', ''), ['line/temp']);
  assert.deepEqual(await history.topics('missing', ''), []);
  for (const topic of names) assert.equal((await history.page({ ...query, topic })).rows[0].topic, topic);
});

test('date, page and topic validation, empty results and cancellation of in-flight scans', async t => {
  const { log, history, root, files } = await fixture(t);
  for (const override of [{ from: 2, to: 1 }, { to: Infinity }, { limit: 0 }, { limit: 101 },
    { limit: 1.5 }, { topic: '' }, { topic: 'a/+' }, { brokerId: '' }]) {
    await assert.rejects(history.page({ ...query, ...override }));
  }
  assert.deepEqual((await history.page(query)).rows, []);
  await log.append([row(9)]);
  assert.deepEqual((await history.page({ ...query, from: 10 })).rows, []);
  const read = log.readBlock.bind(log);
  log.readBlock = async (...args) => {
    const result = await read(...args);
    history.cancel();
    return result;
  };
  await assert.rejects(history.page(query), { name: 'AbortError' });
  log.readBlock = read;
  await log.close();
  const [{ name }] = await files.list();
  await utimes(join(root, name), 100, 100);
  await log.cleanup();
  assert.deepEqual((await history.page(query)).rows, []);
});

test('oldest first scans across rotated files, huge UTF-8 records and stable page boundaries', async t => {
  const { log, history } = await fixture(t);
  const pad = '温\n'.repeat(520);
  const entries = Array.from({ length: 512 }, (_, i) => row(i, i + pad));
  entries[501] = row(501, '测'.repeat(800_000));
  await log.append(entries);
  const filter: HistoryQuery = { ...query, order: 'asc', from: 493, to: 506, limit: 4 };
  const first = await history.page(filter);
  assert.ok(first.next);
  assert.deepEqual(first.rows.map(item => item.timestamp), [493, 494, 495, 496]);
  const rows = [...first.rows];
  let cursor = first.next;
  await log.append([row(506, 'appended after search')]);
  for (;;) {
    const part = await history.page({ ...filter, cursor });
    assert.ok(part.rows.length === 1 || part.rows.reduce((n, entry) => n + entry.bytes, 0) <= VIEW_BYTES);
    rows.push(...part.rows);
    if (!part.next) break;
    cursor = part.next;
  }
  assert.deepEqual(rows.map(entry => entry.payload), entries.slice(493, 507).map(entry => entry.payload));
  await assert.rejects(history.page({ ...filter, cursor, order: 'desc' }), /expired/);
  const reverse = await history.page({ ...filter, order: 'desc', to: 496 });
  assert.deepEqual(reverse.rows, [...first.rows].reverse());
});

test('polls read only appended bytes across rotation, preserving the original cursor and equal timestamps', async t => {
  const { log, history } = await fixture(t);
  const filter: HistoryQuery = { ...query, order: 'asc', from: 496, to: 500, limit: 2 };
  await log.append(Array.from({ length: 499 }, (_, i) => row(i, 'a'.repeat(2200))));
  const first = await history.page(filter);
  assert.ok(first.next);
  const poll = { ...filter, since: first.snapshot };
  const reads: number[] = [];
  const read = log.readBlock.bind(log);
  log.readBlock = (name, offset, size) => {
    reads.push(size);
    return read(name, offset, size);
  };
  assert.deepEqual((await history.page(poll)).rows, []);
  assert.deepEqual(reads, []);
  await log.append([row(498, 'one'), row(498, 'two')]);
  const added = await history.page(poll);
  assert.deepEqual(added.rows.map(entry => entry.payload), ['two', 'one']);
  assert.equal(added.more, undefined);
  assert.equal(added.next, undefined);
  assert.ok(reads.reduce((a, b) => a + b, 0) < 512);
  await log.append([row(499, 'three'), row(501, 'excluded')]);
  const burst = await history.page(poll);
  assert.equal(burst.more, true);
  assert.deepEqual(burst.rows.map(entry => entry.payload), ['three', 'two']);
  assert.equal(burst.rows[1].id, added.rows[0].id);
  assert.deepEqual(await history.page(poll), burst);
  await assert.rejects(history.page({ ...poll, order: 'desc' }), /expired/);
  await assert.rejects(history.page({ ...poll, topic: 'other' }), /expired/);
  await assert.rejects(history.page({ ...poll, cursor: first.next }), /expired/);
  const second = await history.page({ ...filter, cursor: first.next });
  assert.deepEqual(second.rows.map(entry => entry.timestamp), [498]);
  assert.notEqual(second.rows[0].id, added.rows[0].id);
  assert.equal(second.next, undefined);
});

test('empty snapshots can be polled and only the latest snapshot can be reused', async t => {
  const { log, history } = await fixture(t);
  const empty = await history.page(query);
  assert.ok(empty.snapshot);
  const poll = { ...query, since: empty.snapshot };
  await log.append([row(1), row(2, '星'.repeat(800_000))]);
  const fresh = await history.page(poll);
  assert.equal(fresh.more, true);
  assert.deepEqual(fresh.rows.map(item => item.timestamp), [2]);
  const latest = await history.page(query);
  assert.deepEqual(fresh.rows, latest.rows);
  await assert.rejects(history.page(poll), /expired/);
  await assert.rejects(history.page({ ...query, order: 'invalid' } as unknown as HistoryQuery), /order/);
});
