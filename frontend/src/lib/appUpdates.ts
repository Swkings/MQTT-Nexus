import type { desktop, Update, UpdateProgress } from './desktop';

export type UpdateView =
  | { step: 'checking'; update?: never }
  | { step: 'result'; update: Update }
  | { step: 'install'; update: Update; progress?: UpdateProgress }
  | { step: 'failed'; update?: Update; error: string };

type UpdateService = Pick<NonNullable<typeof desktop>, 'checkForUpdates' | 'installUpdate'>;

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
    publish({ step: 'install', update }, false);
    try {
      await service.installUpdate(update.version, progress => publish({ step: 'install', update, progress }));
      publish({ step: 'result', update: { ...update, status: 'installed' } });
    } catch (error) {
      publish({ step: 'failed', update, error: error instanceof Error ? error.message : String(error) });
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
