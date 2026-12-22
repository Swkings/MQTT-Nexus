import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { openDesktopStorage } from '../electron/desktopStorage';
import {
  DEFAULT_SETTINGS, FEED_LIMIT, MAX_OFFSETS, MIB, MessageLog, VIEW_BYTES, isLogName,
  topicDirectory, validateSettings, type LogQuery, type ReceivedMessage,
} from '../electron/messageLog';
import { MessageRecorder } from '../electron/messageRecorder';
import { openNodeFiles } from '../electron/nodeLogFiles';
import { emptyWindow, mergePage } from '../src/hooks/mqttMessages';

const query: LogQuery = { topic: null, after: 0, revision: -1, limit: 20 };
const row = (topic: string, payload: string, timestamp = 1): ReceivedMessage =>
  ({ brokerId: 'main', topic, timestamp, payload, qos: 1 });

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'mqtt-segments-'));
  const files = await openNodeFiles(root);
  const log = new MessageLog(files);
  t.after(async () => {
    await log.close();
    await rm(root, { recursive: true, force: true });
  });
  async function contents() {
    const entries = await files.list();
    return Promise.all(entries.filter(({ name }) => isLogName(name)).map(async ({ name }) => {
      const text = await readFile(join(root, name), 'utf8');
      assert.ok(text.endsWith('\n'));
      const rows: ReceivedMessage[] = text.slice(0, -1).split('\n').map(line => JSON.parse(line));
      return { name, rows, size: Buffer.byteLength(text) };
    }));
  }
  return { root, files, log, contents };
}

test('an oversized intervening message cuts off old rows and diffs on incremental updates', async t => {
  const { log } = await fixture(t);
  await log.append([row('a', 'old')]);
  const first = await log.read(query);
  const current = mergePage(emptyWindow(), first, query.limit, null);
  await log.append([row('a', 'x'.repeat(VIEW_BYTES)), row('a', 'new')]);
  const incremental = await log.read({ ...query, after: first.cursor, revision: first.revision });
  const next = mergePage(current, incremental, query.limit, null);
  const refresh = mergePage(emptyWindow(), await log.read(query), query.limit, null);
  assert.deepEqual(next, refresh);
  assert.deepEqual(next.messages.map(item => item.payload), ['new']);
  assert.equal(next.messages[0].previousPayload, undefined);
  assert.equal(next.messageCounts.a, 3);
});

test('rotation waits for 500 complete messages even beyond 1 MiB, including across restart and clear', async t => {
  const { files, log, contents } = await fixture(t);
  assert.deepEqual(log.settings, { maxFileMiB: 1, minMessages: 500, retentionDays: 7 });
  const topic = 'plant/a/temp';
  const large = '温\n'.repeat(1100);
  await log.append(Array.from({ length: 499 }, (_, i) => row(topic, large, i)));
  await log.close();
  const [first] = await contents();
  assert.ok(first.name.startsWith('b-main/plant/a/temp/'));
  assert.ok(first.size > MIB);
  assert.equal(first.rows.length, 499);
  const next = new MessageLog(files);
  t.after(() => next.close());
  await next.append([row(topic, '500th')]);
  await next.clear();
  await next.append([row(topic, '501st')]);
  const segments = await contents();
  assert.equal(segments.length, 2);
  assert.equal(segments.find(file => file.name === first.name)?.rows[499].payload, '500th');
  assert.equal(segments.find(file => file.name !== first.name)?.rows[0].payload, '501st');
  assert.deepEqual((await next.read(query)).rows.map(item => item.payload), ['501st']);
});

test('rotation waits for byte threshold too and uses exact UTF-8 length including escaped characters and LF', async t => {
  const { log, contents } = await fixture(t);
  const sample = row('site/line', '😀\n\"温度');
  const length = Buffer.byteLength(JSON.stringify(sample) + '\n');
  const count = Math.ceil(MIB / length);
  assert.ok(count > 500);
  for (let remaining = count - 1; remaining > 0; remaining -= 512) {
    await log.append(Array(Math.min(remaining, 512)).fill(sample));
  }
  const [first] = await contents();
  assert.equal(first.size, (count - 1) * length);
  assert.ok(first.size < MIB);
  await log.append([sample, row('site/line', 'after')]);
  const segments = await contents();
  assert.equal(segments.length, 2);
  const rotated = segments.find(item => item.name === first.name)!;
  assert.equal(rotated.rows.length, count);
  assert.deepEqual(rotated.rows.at(-1), { ...sample, segmentTime: [1, 1] });
  assert.equal(rotated.size, count * length + Buffer.byteLength(',"segmentTime":[1,1]'));
  const result = await log.read(query);
  assert.equal(result.counts[0][1], count + 1);
  assert.equal(result.rows.length, 20);
  assert.equal(result.rows[0].payload, 'after');
  assert.equal(result.rows[1].payload, sample.payload);
});

test('per-topic counters, broker directories, count override and config changes are independent', async t => {
  const { log, contents } = await fixture(t);
  const settings = { maxFileMiB: 2, minMessages: 600, retentionDays: 0 };
  await log.configure(settings, async value => assert.deepEqual(value, settings));
  const items = Array.from({ length: 601 }, (_, i) => row('a', 'x'.repeat(3600), i));
  await log.append([...items.slice(0, 599), row('a/b', 'child')]);
  assert.equal((await contents()).length, 2);
  await log.append([...items.slice(599), { ...row('a', 'other'), brokerId: 'second' }]);
  const data = await contents();
  assert.deepEqual(data.map(file => file.rows.length).sort((a, b) => a - b), [1, 1, 1, 600]);
  assert.equal(new Set(data.map(item => item.name.split('/').slice(0, -1).join('/'))).size, 3);
  await assert.rejects(log.configure(DEFAULT_SETTINGS, async () => { throw Error('read-only'); }), /read-only/);
  assert.deepEqual(log.settings, settings);
  for (const override of [{ minMessages: 499 }, { minMessages: 500.5 }, { maxFileMiB: 0 }, { retentionDays: -1 }]) {
    assert.throws(() => validateSettings({ ...settings, ...override }));
  }
});

test('safe paths are injective for common special levels, original topics survive readback', async t => {
  const { log, contents } = await fixture(t);
  const topics = ['a', 'A', '/a', 'a/', 'a//b', 'a/%00/b', 'a/../b', 'a/./b', 'a/\\/b', '温度', 'con', 'a'.repeat(400), 'a/'.repeat(100)];
  const dirs = await Promise.all(topics.map(topic => topicDirectory('../root', topic)));
  assert.equal(new Set(dirs.map(path => path.toLowerCase())).size, topics.length);
  for (const dir of dirs) assert.ok(!dir.includes('..') && !dir.includes('\\') && dir.startsWith('b-'));
  await log.append(topics.map(topic => row(topic, 'value')));
  assert.deepEqual((await log.read(query)).rows.map(item => item.topic), [...topics].reverse());
  assert.equal((await contents()).length, topics.length);
});

test('expiry uses last modification time, skips unrelated files, handles disabled cleanup and invalidates views', async t => {
  const { root, files, log } = await fixture(t);
  await log.append([row('old', 'first'), row('new', 'second')]);
  const before = await log.read(query);
  await log.close();
  const old = (await files.list()).find(item => item.name.startsWith('b-main/old/'))!;
  const expired = new Date(Date.now() - 8 * 86400000);
  const untouched = join(root, 'b-main/old/manual.jsonl');
  await writeFile(untouched, 'do not delete');
  for (const path of [join(root, old.name), untouched]) await utimes(path, expired, expired);
  await log.configure({ ...DEFAULT_SETTINGS, retentionDays: 0 }, async () => {});
  assert.equal(await log.cleanup(), 0);
  await log.configure(DEFAULT_SETTINGS, async () => {});
  assert.equal(await log.cleanup(), 1);
  assert.equal(await readFile(untouched, 'utf8'), 'do not delete');
  const updated = await log.read({ ...query, after: before.cursor, revision: before.revision });
  assert.equal(updated.reset, true);
  assert.deepEqual(updated.counts, [['new', 1]]);
  await log.append([row('active', 'another')]);
  assert.equal(await log.cleanup(Date.now() + 9 * 86400000), 2);
  assert.deepEqual((await log.read(query)).rows, []);
});

test('desktop settings survive a restart, automatically removing expired segments before the first query', async t => {
  const { root } = await fixture(t);
  const storage = await openDesktopStorage(root, () => {});
  const settings = { maxFileMiB: 3, minMessages: 750, retentionDays: 1 };
  await storage.api.configure(settings);
  await storage.log.append([row('old', 'expired')]);
  await storage.close();
  const { location } = await storage.api.settings();
  const files = await openNodeFiles(location);
  const path = join(location, (await files.list())[0].name);
  const expired = new Date(Date.now() - 2 * 86400000);
  await utimes(path, expired, expired);
  const restarted = await openDesktopStorage(root, () => {});
  t.after(() => restarted.close());
  await restarted.api.read(query);
  assert.deepEqual(await restarted.api.settings(), { ...settings, location });
  await assert.rejects(stat(path), { code: 'ENOENT' });
});

test('incremental reads, topic selection and the byte window stay bounded under load', async t => {
  const { log } = await fixture(t);
  const topics = Array.from({ length: 60 }, (_, i) => 'sensor/' + i);
  for (let start = 0; start < MAX_OFFSETS + 3000; start += 500) {
    await log.append(Array.from({ length: 500 }, (_, i) => row(topics[(start + i) % topics.length], String(start + i))));
  }
  const first = await log.read(query);
  assert.equal(first.rows.length, FEED_LIMIT);
  assert.equal(first.counts.length, topics.length);
  assert.equal(first.counts.reduce((sum, [, count]) => sum + count, 0), MAX_OFFSETS + 3000);
  const next = { ...query, after: first.cursor, revision: first.revision };
  assert.deepEqual((await log.read(next)).rows, []);
  const switched = await log.read({ ...next, refresh: true, topic: 'sensor/6' });
  assert.deepEqual(switched.counts, []);
  assert.equal(switched.rows.length, 20);
  assert.ok(switched.rows.every(item => item.topic === 'sensor/6'));
  await log.append([row('other', 'third'), row('sensor/4', 'fourth')]);
  const fresh = await log.read({ ...next, topic: 'sensor/4' });
  assert.deepEqual(fresh.rows.map(item => item.payload), ['fourth']);
  assert.equal(fresh.counts.length, 2);
  const history = await log.read({ ...query, topic: 'sensor/4' });
  assert.equal(history.rows.length, 20);
  assert.ok(history.rows.every(item => item.topic === 'sensor/4'));
  await log.append(Array(10).fill(row('big', 'x'.repeat(300000))));
  const large = await log.read({ ...query, topic: 'big' });
  assert.equal(large.rows.length, 6);
  assert.ok(large.rows.reduce((n, item) => n + item.bytes, 0) <= VIEW_BYTES);
});

test('recorder backpressure, binary fidelity, flush at shutdown and visible write failures', async () => {
  let release!: () => void;
  let count = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let saved: ReceivedMessage[] = [];
  const recorder = new MessageRecorder({ async append(rows) { saved = rows; await gate; } }, 'a', error => assert.fail(String(error)));
  recorder.receive('line', Buffer.from([0, 255, 128]), 2, () => count++);
  recorder.receive('line', Buffer.alloc(300000), 0, () => count++);
  assert.equal(count, 1);
  assert.equal(saved[0].encoding, 'base64');
  assert.deepEqual(Buffer.from(saved[0].payload, 'base64'), Buffer.from([0, 255, 128]));
  release();
  await recorder.flush();
  assert.equal(count, 2);
  let error: unknown;
  const failed = new MessageRecorder({ async append() { throw Error('disk full'); } }, 'a', reason => { error = reason; });
  failed.receive('a', 'payload', 1, () => {});
  await failed.flush();
  assert.match(String(error), /disk full/);
});
