import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { DEFAULT_SETTINGS, type StorageSettings } from '../electron/messageLog';
import { openNodeFiles } from '../electron/nodeLogFiles';
import { createStorage, type SharedSettings } from '../electron/storage';

const enabled = { ...DEFAULT_SETTINGS, retentionDays: 1 };
const disabled = { ...DEFAULT_SETTINGS, retentionDays: 0 };
const hour = 60 * 60 * 1000;

async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const root = await mkdtemp(join(tmpdir(), 'mqtt-shared-'));
  const path = join(root, 'b-main/topic/messages-1700000000000-afe3e08e-dcc3-4ab5-8079-6e3c80c51e4d.jsonl');
  const instances: ReturnType<typeof createStorage>[] = [];
  const listeners = new Set<() => void>();
  const state = { saved: enabled, broadcast: true };
  let pending = Promise.resolve();

  t.after(async () => {
    for (const instance of instances) await instance.close();
    await rm(root, { recursive: true, force: true });
  });
  async function expiredFile() {
    const date = new Date(Date.now() - 2 * 86400000);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, 'keep');
    await utimes(path, date, date);
  }
  async function open(save = async (value: StorageSettings) => { state.saved = value; }) {
    let callback: (() => void) | undefined;
    const shared: SharedSettings = {
      exclusive(task) {
        const result = pending.then(task);
        pending = result.then(() => {}, () => {});
        return result;
      },
      load: async () => state.saved,
      notify() {
        if (!state.broadcast) return;
        for (const fn of listeners) if (fn !== callback) fn();
      },
      subscribe(fn) {
        callback = fn;
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    const instance = createStorage(await openNodeFiles(root), root, enabled, save, () => {}, shared);
    instances.push(instance);
    return instance;
  }
  return { open, expiredFile, path, state, idle: () => pending };
}

test('startup and settings reads reload the saved policy even when a notification was missed', async t => {
  const { open, expiredFile, path, state, idle } = await fixture(t);
  state.saved = disabled;
  await expiredFile();
  const first = await open();
  const second = await open();
  await idle();
  assert.deepEqual(first.log.settings, disabled);
  assert.equal(await readFile(path, 'utf8'), 'keep');
  const updated = { ...disabled, minMessages: 900 };
  await second.api.configure(updated);
  await idle();
  assert.deepEqual(first.log.settings, updated);
  state.broadcast = false;
  await second.api.configure(disabled);
  assert.deepEqual(first.log.settings, updated);
  assert.equal((await first.api.settings()).minMessages, disabled.minMessages);
});

test('hourly cleanup in a stale tab waits for another tab to finish disabling retention', async t => {
  const { open, expiredFile, path, state, idle } = await fixture(t);
  state.broadcast = false;
  const stale = await open();
  const other = await open(async value => {
    t.mock.timers.tick(hour);
    await new Promise<void>(resolve => setImmediate(resolve));
    state.saved = value;
  });
  await idle();
  await expiredFile();
  await other.api.configure(disabled);
  await idle();
  assert.deepEqual(stale.log.settings, disabled);
  assert.equal(await readFile(path, 'utf8'), 'keep');
  await stale.api.configure(enabled);
  await assert.rejects(stat(path), { code: 'ENOENT' });
});

test('invalid saved settings prevent cleanup using the previous policy', async t => {
  const { open, expiredFile, path, state, idle } = await fixture(t);
  const errors = t.mock.method(console, 'error', () => {});
  const instance = await open();
  await idle();
  await expiredFile();
  state.saved = { ...enabled, retentionDays: -1 };
  t.mock.timers.tick(hour);
  await idle();
  await assert.rejects(instance.api.settings(), /retention days/);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(await readFile(path, 'utf8'), 'keep');
});
