import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUpdateSession, formatDownloadSize, type UpdateView } from '../src/lib/appUpdates';
import type { Update, UpdateProgress } from '../src/lib/desktop';

const offer: Update = { status: 'available', current: '1.0.0', version: '1.1.0', size: 100 };
const megabyte = 1024 * 1024;

test('download sizes use M and G for progress, totals and speeds, including small transfers', () => {
  assert.equal(formatDownloadSize(0), '0.00 M');
  assert.equal(formatDownloadSize(512), '<0.01 M');
  assert.equal(formatDownloadSize(megabyte / 2), '0.50 M');
  assert.equal(formatDownloadSize(2144424), '2.05 M');
  assert.equal(formatDownloadSize(5987819), '5.71 M');
  assert.equal(formatDownloadSize(1024 * megabyte), '1.00 G');
  assert.equal(formatDownloadSize(1536 * megabyte), '1.50 G');
});

function setup(service: Parameters<typeof createUpdateSession>[0]) {
  const states: { view: UpdateView | null; visible: boolean }[] = [];
  const session = createUpdateSession(service, (view, visible) => states.push({ view, visible }));
  return { ...session, current: () => states.at(-1), states };
}

test('a silent check offers an update without opening a dialog or starting an install', async () => {
  let checks = 0;
  const session = setup({
    checkForUpdates: async () => { checks++; return offer; },
    installUpdate: async () => assert.fail('unexpected install'),
  });
  await session.checkInBackground();
  assert.ok(session.states.every(state => !state.visible));
  assert.equal(session.current()?.view?.update, offer);
  await session.confirm();
  await session.open();
  assert.equal(session.current()?.visible, true);
  session.close();
  await session.checkInBackground();
  assert.equal(checks, 1);
  assert.equal(session.current()?.view?.update, offer);
});

test('background checks without a new offer stay quiet and allow a fresh manual check', async () => {
  for (const status of ['current', 'unavailable', 'installed', 'offline', 'invalid'] as const) {
    let checks = 0;
    const session = setup({
      checkForUpdates: async () => {
        if (++checks > 1) return offer;
        if (status === 'offline') throw new Error('offline');
        if (status === 'invalid') return { ...offer, version: undefined };
        return { status, current: offer.current };
      },
      installUpdate: async () => assert.fail('unexpected install'),
    });
    await session.checkInBackground();
    assert.deepEqual(session.current(), { visible: false, view: null });
    await session.open();
    assert.equal(session.current()?.visible, true);
    assert.equal(session.current()?.view?.update, offer);
  }
});

test('opening a pending background check joins it and lets the user retry a failed check', async () => {
  let checks = 0;
  const session = setup({
    checkForUpdates: async () => {
      if (++checks === 1) throw new Error('offline');
      return offer;
    },
    installUpdate: async () => assert.fail('unexpected install'),
  });
  const pending = session.checkInBackground();
  session.open();
  assert.deepEqual(session.current(), { visible: true, view: { step: 'checking' } });
  await pending;
  assert.deepEqual(session.current(), { visible: true, view: { step: 'failed', error: 'offline' } });
  await session.confirm();
  assert.equal(checks, 2);
  assert.equal(session.current()?.view?.update, offer);
});

test('a confirmed install continues in the background and reopening shows the same progress', async () => {
  const progress: UpdateProgress = { phase: 'downloading', received: 42, total: 100 };
  let finish!: () => void;
  const download = new Promise<void>(resolve => { finish = resolve; });
  const calls: string[] = [];
  const session = setup({
    checkForUpdates: async () => { calls.push('check'); return offer; },
    installUpdate: async (version, emit) => {
      calls.push(version);
      emit(progress);
      await download;
      emit({ ...progress, phase: 'verifying', received: 100 });
      emit({ ...progress, phase: 'installing', received: 100 });
    },
  });
  await session.open();
  const pending = session.confirm();
  assert.equal(session.current()?.visible, false);
  session.open();
  assert.deepEqual(session.current(), {
    visible: true, view: { step: 'install', update: offer, progress, bytesPerSecond: 0 },
  });
  await session.confirm();
  session.close();
  await session.checkInBackground();
  finish();
  await pending;
  assert.equal(session.current()?.view?.update?.status, 'installed');
  assert.ok(session.states.slice(-3).every(state => !state.visible));
  await session.open();
  assert.equal(session.current()?.view?.update?.status, 'installed');
  assert.deepEqual(calls, ['check', offer.version]);
});

test('download speed tracks recent throughput while hidden, drops to zero on stalls and stops after download', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  function sample(elapsed = 500) {
    now += elapsed;
    t.mock.timers.tick(500);
  }
  let emit!: (progress: UpdateProgress) => void;
  let finish!: () => void;
  const session = setup({
    checkForUpdates: async () => offer,
    installUpdate: (_, onProgress) => new Promise<void>(resolve => {
      emit = onProgress;
      finish = resolve;
    }),
  });
  function speed() {
    const view = session.current()?.view;
    assert.ok(view?.step === 'install');
    return view.bytesPerSecond;
  }
  await session.open();
  const pending = session.confirm();
  const progress: UpdateProgress = { phase: 'downloading', received: megabyte, total: 4 * megabyte };
  emit(progress);
  sample();
  assert.equal(session.current()?.visible, false);
  session.open();
  assert.equal(speed(), 2 * megabyte);
  emit({ ...progress, received: 2 * megabyte });
  sample(1000);
  assert.equal(speed(), megabyte);
  sample();
  assert.equal(speed(), 0);
  emit({ ...progress, received: 3 * megabyte });
  sample();
  assert.equal(speed(), 2 * megabyte);
  emit({ ...progress, phase: 'verifying', received: progress.total });
  const state = session.current();
  sample();
  assert.equal(session.current(), state);
  finish();
  await pending;
  assert.equal(session.current()?.view?.update?.status, 'installed');
});

test('a failed background install keeps its verified offer until the user retries', async () => {
  const calls: string[] = [];
  const session = setup({
    checkForUpdates: async () => { calls.push('check'); return offer; },
    installUpdate: async version => {
      calls.push(version);
      if (calls.length === 2) throw new Error('download failed');
    },
  });
  await session.open();
  await session.confirm();
  assert.deepEqual(session.current(), { visible: false, view: { step: 'failed', update: offer, error: 'download failed' } });
  await session.checkInBackground();
  await session.open();
  await session.confirm();
  assert.equal(session.current()?.visible, false);
  assert.equal(session.current()?.view?.update?.status, 'installed');
  assert.deepEqual(calls, ['check', offer.version, offer.version]);
});
