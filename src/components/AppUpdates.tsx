import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, LoaderCircle, MonitorDown, RefreshCw } from 'lucide-react';
import type { Notify } from '../hooks/useConfig';
import { desktop, type Update, type UpdateProgress } from '../lib/desktop';
import { FormDialog } from './FormDialog';

type View =
  | { step: 'checking'; update?: never }
  | { step: 'result'; update: Update }
  | { step: 'install'; update: Update; progress?: UpdateProgress }
  | { step: 'failed'; update?: Update; error: string };

const restart = 'Quit MQTT Nexus completely, then open it again to use the new version.';
const titles = {
  current: 'MQTT Nexus is up to date',
  unavailable: 'Updates unavailable',
  available: 'Update available',
  installed: 'Update installed',
};
const phases = {
  downloading: 'Downloading update…',
  verifying: 'Verifying update…',
  installing: 'Installing update…',
};

function heading(view: View) {
  switch (view.step) {
    case 'checking': return 'Checking for updates…';
    case 'result': return titles[view.update.status];
    case 'install': return phases[view.progress?.phase ?? 'downloading'];
    case 'failed': return view.update ? 'Update failed' : 'Could not check for updates';
  }
}

function downloadSize(bytes: number) {
  const mib = 1024 * 1024;
  return bytes >= mib ? `${(bytes / mib).toFixed(1)} MiB` : `${bytes.toLocaleString('en-US')} bytes`;
}

function DownloadProgress({ received, total }: UpdateProgress) {
  return (
    <div className="space-y-2">
      <progress
        aria-label="Download progress"
        className="block h-2 w-full accent-(--action)"
        value={total > 0 ? received : undefined}
        max={total > 0 ? total : undefined}
      />
      <div className="flex justify-between gap-2 text-xs tabular-nums text-(--text-secondary)">
        <span>
          {received.toLocaleString('en-US')}
          {total > 0 && ` of ${total.toLocaleString('en-US')}`} bytes
        </span>
        {total > 0 && <span>{Math.floor(received * 100 / total)}%</span>}
      </div>
    </div>
  );
}

export function AppUpdates({ notify }: { notify: Notify }) {
  const [view, setView] = useState<View | null>(null);
  const [hidden, setHidden] = useState(false);
  const running = useRef(false);
  const busy = view?.step === 'checking' || view?.step === 'install';
  const update = view?.update;
  const detail = update?.status === 'installed' ? restart : update?.message;

  useEffect(() => {
    if (!hidden) return;
    if (view?.step === 'failed') notify({ type: 'error', message: view.error });
    if (view?.step === 'result' && view.update.status === 'installed') {
      notify({ type: 'success', message: `Update installed. ${restart}` });
    }
  }, [hidden, view, notify]);

  if (!desktop) return null;

  async function run(offer?: Update) {
    if (!desktop || running.current) return;
    running.current = true;
    try {
      if (offer?.version) {
        setView({ step: 'install', update: offer });
        await desktop.installUpdate(offer.version, progress => setView({ step: 'install', update: offer, progress }));
        setView({ step: 'result', update: { ...offer, status: 'installed' } });
      } else {
        setView({ step: 'checking' });
        const result = await desktop.checkForUpdates();
        if (result.status === 'available' && !result.version) throw new Error('Missing update version.');
        setView({ step: 'result', update: result });
      }
    } catch (error) {
      setView({ step: 'failed', update: offer, error: error instanceof Error ? error.message : String(error) });
    } finally {
      running.current = false;
    }
  }

  // Closing a busy dialog hides it. Reopening joins the same operation and
  // retains its progress or final result, even when the task finished hidden.
  function open() {
    setHidden(false);
    if (!view) void run();
  }

  function close() {
    if (busy) setHidden(true);
    else setView(null);
  }

  return (
    <>
      <button
        type="button"
        className="nx-icon"
        title={view ? heading(view) : 'Check for updates'}
        aria-label="Check for updates"
        aria-haspopup="dialog"
        onClick={open}
      >
        <RefreshCw size={15} className={busy ? 'motion-safe:animate-spin' : ''} />
      </button>
      {view && !hidden && createPortal(
        <FormDialog title="Software update" icon={MonitorDown} onClose={close} className="max-w-md">
          <div className="min-h-0 space-y-3 overflow-y-auto p-5 text-[13px] leading-5">
            <p role="status" className="flex items-center gap-2 font-semibold">
              {busy && <LoaderCircle size={15} className="text-(--accent) motion-safe:animate-spin" />}
              {heading(view)}
            </p>
            {update?.current && (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-lg border bg-(--bg-secondary) px-3 py-2.5 text-(--text-secondary)">
                <dt>Current version</dt>
                <dd className="text-right font-mono text-(--text-primary)">{update.current}</dd>
                {update.version && (
                  <>
                    <dt>{update.status === 'installed' ? 'Installed version' : 'Latest version'}</dt>
                    <dd className="text-right font-mono text-(--accent)">{update.version}</dd>
                  </>
                )}
                {update.status === 'available' && !!update.size && (
                  <>
                    <dt>Download size</dt>
                    <dd className="text-right tabular-nums">{downloadSize(update.size)}</dd>
                  </>
                )}
              </dl>
            )}
            {view.step === 'install' && view.progress && <DownloadProgress {...view.progress} />}
            {view.step === 'failed' && <p role="alert" className="wrap-anywhere text-(--danger)">{view.error}</p>}
            {view.step === 'result' && detail && <p className="wrap-anywhere text-(--text-secondary)">{detail}</p>}
          </div>
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3">
            <button type="button" className="nx-button" onClick={close}>{busy ? 'Hide' : 'Close'}</button>
            {view.step === 'failed' && (
              <button type="button" className="nx-primary" onClick={() => void run(update)}>Retry</button>
            )}
            {view.step === 'result' && update?.status === 'available' && (
              <button type="button" className="nx-primary" aria-label="Download and install" onClick={() => void run(update)}>
                <Download size={15} /> Download and install
              </button>
            )}
          </footer>
        </FormDialog>,
        document.body,
      )}
    </>
  );
}
