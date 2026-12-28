import type { desktop, Update, UpdateProgress } from './desktop';

export type UpdateView =
  | { step: 'checking'; update?: never }
  | { step: 'result'; update: Update }
  | { step: 'install'; update: Update; progress?: UpdateProgress; bytesPerSecond: number }
  | { step: 'failed'; update?: Update; error: string };

type UpdateService = Pick<NonNullable<typeof desktop>, 'checkForUpdates' | 'installUpdate'>;

export function formatDownloadSize(bytes: number) {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(2)} G`;
  if (megabytes > 0 && megabytes < 0.01) return '<0.01 M';
  return `${megabytes.toFixed(2)} M`;
}

export function createUpdateSession(service: UpdateService, render: (view: UpdateView | null, visible: boolean) => void) {
  let view: UpdateView | null = null;
  let visible = false;

  function publish(next: UpdateView | null, show = visible) {
    view = next;
    visible = show;
    render(view, visible);
  }

  async function check(background: boolean) {
    publish({ step: 'checking' }, !background);
    try {
      const update = await service.checkForUpdates();
      if (update.status === 'available' && !update.version) throw new Error('Missing update version.');
      // An installed version is reported again until restart. Only the install should send a notification.
      if (!visible && update.status !== 'available') return publish(null);
      publish({ step: 'result', update });
    } catch (error) {
      if (background && !visible) return publish(null);
      publish({ step: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function confirm() {
    if (!visible || !view || view.step === 'checking' || view.step === 'install') return;
    if (view.step === 'failed' && !view.update) return check(false);
    const update = view.update;
    if (update?.status !== 'available' || !update.version) return;
    publish({ step: 'install', update, bytesPerSecond: 0 }, false);
    // Sample even when the dialog is hidden or a stalled download stops emitting events.
    let lastTime = performance.now();
    let lastReceived = 0;
    const timer = setInterval(() => {
      if (view?.step !== 'install' || view.progress?.phase !== 'downloading') return;
      const now = performance.now();
      const { received } = view.progress;
      const bytesPerSecond = (received - lastReceived) * 1000 / (now - lastTime);
      lastTime = now;
      lastReceived = received;
      if (bytesPerSecond !== view.bytesPerSecond) publish({ ...view, bytesPerSecond });
    }, 500);
    try {
      await service.installUpdate(update.version, progress => {
        if (progress.phase !== 'downloading') clearInterval(timer);
        if (view?.step === 'install') publish({ ...view, progress });
      });
      publish({ step: 'result', update: { ...update, status: 'installed' } });
    } catch (error) {
      publish({ step: 'failed', update, error: error instanceof Error ? error.message : String(error) });
    } finally {
      clearInterval(timer);
    }
  }

  return {
    // Another check would invalidate the native offer, including an install awaiting retry.
    checkInBackground() {
      if (!view) return check(true);
    },
    open() {
      if (!view) return check(false);
      publish(view, true);
    },
    close() {
      const keep = view?.step === 'checking' || view?.step === 'install'
        || (view?.step === 'result' && view.update.status === 'available');
      publish(keep ? view : null, false);
    },
    confirm,
  };
}
