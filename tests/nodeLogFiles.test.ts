import assert from 'node:assert/strict';
import {
  chmod, link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, truncate, utimes, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { openNodeFiles } from '../electron/nodeLogFiles';
import { MessageLog, topicDirectory, type LogFiles } from '../electron/messageLog';

const name = 'b-local/factory/assembly/messages-test.jsonl';
const row = Buffer.from('{"sensor":"温度"}\n');

const filename = (time: number) => `messages-${time}-afe3e08e-dcc3-4ab5-8079-6e3c80c51e4d.jsonl`;

async function topics(files: LogFiles, broker: string) {
  const entries = [];
  for await (const entry of files.topicFiles(broker)) entries.push(entry);
  return entries;
}

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'mqtt-node-logs-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'messages');
  await mkdir(root, { mode: 0o755 });
  const files = await openNodeFiles(root);
  return { base, root, files, path: join(root, name) };
}

test('creates private logs exclusively, reopens only at the expected end and reads UTF-8 byte ranges', async t => {
  const { root, files, path } = await fixture(t);
  const first = await files.create(name);
  await first.append(row);
  await assert.rejects(files.remove(name), /open/);
  await assert.rejects(files.reopen(name, row.length), /open/);
  const ranges = [{ offset: 1, length: 2 }, { offset: 0, length: row.length }];
  const data = await files.read(name, ranges);
  assert.equal(Buffer.from(data[0]).toString(), '"s');
  assert.deepEqual(Buffer.from(data[1]), row);
  await first.close();
  await assert.rejects(first.append(row), /closed/);
  await assert.rejects(files.create(name), { code: 'EEXIST' });
  await assert.rejects(files.reopen(name, row.length - 1), /size/);
  if (process.platform !== 'win32') {
    for (const dir of ['', 'b-local', 'b-local/factory', 'b-local/factory/assembly']) {
      assert.equal((await stat(join(root, dir))).mode & 0o777, 0o700);
    }
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await chmod(path, 0o644);
  }
  const next = await files.reopen(name, row.length);
  await first.close();
  await next.append(row);
  await next.close();
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await readFile(path), Buffer.concat([row, row]));
  assert.deepEqual(await files.read(name, ranges), data);
});

test('rejects out-of-bounds ranges and detects short reads on an active handle', async t => {
  const { files, path } = await fixture(t);
  const writer = await files.create(name);
  await writer.append(row);
  for (const [offset, length] of [[-1, 1], [1, -1], [1.5, 2], [1, row.length], [0, Infinity]]) {
    await assert.rejects(files.read(name, [{ offset, length }]), RangeError);
  }
  await truncate(path, row.length - 1);
  await assert.rejects(files.read(name, [{ offset: 0, length: row.length }]), /Incomplete/);
  await writer.close();
});

test('partial write followed by a failed write rolls the real file back to its previous line', async t => {
  const { files, path } = await fixture(t);
  const writer = await files.create(name);
  await writer.append(row);
  const probe = await open(path, 'r');
  const prototype = Object.getPrototypeOf(probe) as {
    write(bytes: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesWritten: number }>;
  };
  await probe.close();
  const write = prototype.write;
  const partial = t.mock.method(prototype, 'write', async function (
    this: typeof prototype, bytes: Uint8Array, offset: number, length: number, position: number,
  ) {
    if (offset > 0) throw new Error('Injected write failure');
    return write.call(this, bytes, offset, Math.min(4, length), position);
  });
  await assert.rejects(writer.append(row), /Injected write failure/);
  partial.mock.restore();
  assert.deepEqual(await readFile(path), row);
  await writer.append(row);
  await writer.close();
  assert.deepEqual(await readFile(path), Buffer.concat([row, row]));
});

test('invalid names and pre-existing or replaced directory links cannot redirect operations', async t => {
  const { base, root, files } = await fixture(t);
  for (const bad of ['../file', '/file', 'other/file', 'b-test/../file', 'b-test//file', 'b-test/x\\file', 'b-test/C:/file']) {
    await assert.rejects(files.create(bad), /Invalid relative/);
  }
  const writer = await files.create(name);
  await writer.append(row);
  await writer.close();
  const outside = join(base, 'outside');
  const inner = join(root, 'b-local/factory');
  await rename(inner, outside);
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outside, inner, kind);
  await symlink(outside, join(root, 'b-other'), kind);
  await assert.rejects(openNodeFiles(inner));
  await assert.rejects(files.create('b-local/factory/new/other.jsonl'));
  await assert.rejects(files.latest('b-local/factory/assembly'));
  await assert.rejects(files.segments('b-local/factory/assembly'));
  await assert.rejects(topics(files, 'b-other'));
  assert.deepEqual(await topics(files, 'b-local'), []);
  await assert.rejects(files.reopen(name, row.length));
  await assert.rejects(files.read(name, [{ offset: 0, length: 1 }]));
  await assert.rejects(files.remove(name));
  assert.deepEqual(await files.list(), []);
  assert.deepEqual(await readdir(outside), ['assembly']);
  assert.deepEqual(await readFile(join(outside, 'assembly/messages-test.jsonl')), row);
});

test('latest selects by last write within one topic and ignores nested or linked files', async t => {
  const { base, root, files } = await fixture(t);
  const folder = 'b-local/factory/assembly';
  const latest = `${folder}/${filename(1700000000000)}`;
  const older = `${folder}/${filename(1800000000000)}`;
  assert.equal(await files.latest(folder), undefined);
  assert.deepEqual(await files.segments(folder), []);
  await assert.rejects(files.latest('b-local/../other'));
  await assert.rejects(files.segments('b-local/../other'));
  await (await files.create(name)).close();
  await (await files.create(`${folder}/child/${filename(1900000000000)}`)).close();
  assert.equal(await files.latest(folder), undefined);
  const writer = await files.create(latest);
  await writer.append(row);
  await writer.close();
  await (await files.create(older)).close();
  await utimes(join(root, older), 5, 5);
  await utimes(join(root, latest), 10, 10);
  const external = join(base, 'external');
  await writeFile(external, 'unrelated');
  await link(external, join(root, folder, filename(1900000000001)));
  if (process.platform !== 'win32') await symlink(external, join(root, folder, filename(1900000000002)));
  const reopened = await openNodeFiles(root);
  assert.deepEqual(await reopened.latest(folder), { name: latest, size: row.length, mtimeMs: 10000 });
  assert.deepEqual(await reopened.segments(folder), [
    { name: latest, size: row.length, mtimeMs: 10000 },
    { name: older, size: 0, mtimeMs: 5000 },
  ]);
  assert.deepEqual(await topics(reopened, 'b-local'), [{ name: latest, size: row.length }]);
});

test('topic discovery yields one nonempty file per folder in one broker and permits early cancellation', async t => {
  const { files } = await fixture(t);
  for (const invalid of ['other', 'b-', 'b-local/child', 'b-local/..', 'b-local\\child', 'b-local:stream']) {
    await assert.rejects(topics(files, invalid), /Invalid relative/);
  }
  assert.deepEqual(await topics(files, 'b-absent'), []);
  const parent = 'b-local/factory';
  const child = parent + '/assembly';
  const sensor = await topicDirectory('local', '厂区//温度');
  const append = async (file: string) => {
    const writer = await files.create(file);
    await writer.append(row);
    await writer.close();
  };
  const segment = filename(1700000000000);
  await append(parent + '/' + segment);
  await append(parent + '/' + filename(1700000000001));
  await append(sensor + '/' + segment);
  await append('b-other/factory/' + segment);
  await append(parent + '/ignore/random.jsonl');
  await (await files.create(parent + '/empty/' + segment)).close();
  const writer = await files.create(child + '/' + segment);
  try {
    await writer.append(row);
    const iterator = files.topicFiles('b-local')[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).done, false);
    await iterator.return?.();
    assert.equal((await iterator.next()).done, true);

    const found = await topics(files, 'b-local');
    assert.deepEqual(found.map(({ name }) => name.slice(0, name.lastIndexOf('/'))).sort(), [parent, child, sensor].sort());
    assert.ok(found.every(file => file.size === row.length));
    for (const file of found) {
      const [data] = await files.read(file.name, [{ offset: 0, length: file.size }]);
      assert.deepEqual(Buffer.from(data), row);
    }
  } finally {
    await writer.close();
  }
});

test('history reads retain the active handle until every requested range finishes during rotation', async t => {
  const { files } = await fixture(t);
  const folder = 'b-local/telemetry';
  const current = folder + '/' + filename(1700000000000);
  const writer = await files.create(current);
  await writer.append(row);
  const [segment] = await files.segments(folder);
  assert.equal(segment.name, current);
  assert.equal(segment.size, row.length);
  const pending = files.read(current, Array.from(row.keys(), offset => ({ offset, length: 1 })));
  await writer.close();
  assert.deepEqual(Buffer.concat(await pending), row);
  await files.remove(current);
  assert.deepEqual(await files.segments(folder), []);
  assert.deepEqual(await topics(files, 'b-local'), []);
});

test('enumeration ignores file links and unrelated roots, pruning stops at nonempty directories', async t => {
  const { base, root, files } = await fixture(t);
  await (await files.create(name)).close();
  await (await files.create('b-other/x/y/second.jsonl')).close();
  const outside = join(base, 'unrelated.txt');
  await writeFile(outside, 'keep');
  await link(outside, join(root, 'b-local/linked.jsonl'));
  if (process.platform !== 'win32') await symlink(outside, join(root, 'b-local/link.jsonl'));
  await assert.rejects(files.reopen('b-local/linked.jsonl', 4));
  await writeFile(join(root, 'settings.json'), '{}');
  await mkdir(join(root, 'unrelated'));
  await writeFile(join(root, 'unrelated/notes'), 'keep');
  await writeFile(join(root, 'b-local/factory/notes'), 'keep');
  const listed = await files.list();
  assert.ok(listed.every(entry => entry.mtimeMs > 0));
  assert.deepEqual(listed.map(entry => entry.name).sort(), [name, 'b-local/factory/notes', 'b-other/x/y/second.jsonl']);
  await files.remove(name);
  await files.remove(name);
  await files.remove('b-other/x/y/second.jsonl');
  assert.deepEqual(await readdir(join(root, 'b-local/factory')), ['notes']);
  assert.deepEqual((await readdir(root)).sort(), ['b-local', 'settings.json', 'unrelated']);
  assert.equal(await readFile(outside, 'utf8'), 'keep');
});

test('cleanup rechecks last-write time and traverses encoded topic components safely', async t => {
  const { files, root } = await fixture(t);
  const folder = await topicDirectory('Broker / A', '厂区//../COM1/#/%/-/a:b/\\');
  const relative = `${folder}/messages-1700000000000-afe3e08e-dcc3-4ab5-8079-6e3c80c51e4d.jsonl`;
  const writer = await files.create(relative);
  await writer.append(row);
  await writer.close();
  const path = join(root, relative);
  await utimes(path, 10, 10);
  const [candidate] = await files.list();
  assert.equal(candidate.name, relative);
  await utimes(path, 20, 20);
  assert.equal(await files.remove(relative, candidate.mtimeMs), false);
  assert.deepEqual(await readFile(path), row);
  assert.equal(await files.remove(relative, 20000, row.length + 1), false);
  await files.remove(relative, 20000, row.length);
  assert.deepEqual(await readdir(root), []);
});

test('concurrent topics reuse the same segments after writer eviction and restart', async t => {
  const { files, root } = await fixture(t);
  const log = new MessageLog(files);
  const rows = Array.from({ length: 48 }, (_, id) => ({
    timestamp: id, brokerId: 'local', topic: 'factory/line/' + id, payload: String(id), qos: 1,
  }));
  try {
    await log.append(rows);
    await log.append(rows);
    const page = await log.read({ topic: null, limit: 2, after: 0, revision: 0 });
    assert.deepEqual(page.rows.map(row => row.payload), [...rows, ...rows].reverse().map(row => row.payload));
    assert.equal((await files.list()).length, rows.length);
  } finally {
    await log.close();
  }
  const resumed = new MessageLog(await openNodeFiles(root));
  try {
    await resumed.append(rows);
  } finally {
    await resumed.close();
  }
  const segments = await files.list();
  assert.equal(segments.length, rows.length);
  const sample = await readFile(join(root, segments[0].name), 'utf8');
  assert.equal(sample.trimEnd().split('\n').length, 3);
});
