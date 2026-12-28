import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, CircleAlert, CircleCheck, Download, LoaderCircle, MonitorDown } from 'lucide-react';
import type { Notify } from '../hooks/useConfig';
import { createUpdateSession, formatDownloadSize, type UpdateView } from '../lib/appUpdates';
import { desktop, type UpdateProgress } from '../lib/desktop';
import { FormDialog } from './FormDialog';

const checkInterval = 6 * 60 * 60 * 1000;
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

function heading(view: UpdateView) {
  switch (view.step) {
    case 'checking': return 'Checking for updates…';
    case 'result': return titles[view.update.status];
    case 'install': return phases[view.progress?.phase ?? 'downloading'];
    case 'failed': return view.update ? 'Update failed' : 'Could not check for updates';
  }
}

function DownloadProgress({ received, total, speed }: UpdateProgress & { speed?: string }) {
  return (
    <div className="space-y-2">
      <progress
        aria-label="Download progress"
        className="block h-2 w-full accent-(--action)"
        value={total > 0 ? received : undefined}
        max={total > 0 ? total : undefined}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-(--text-secondary)">
        <span>
          {formatDownloadSize(received)}
          {total > 0 && ` / ${formatDownloadSize(total)}`}
        </span>
        {speed && (
          <span className="inline-flex items-center gap-1 font-medium text-(--accent)" title="Download speed">
            <ArrowDown size={13} aria-hidden="true" />
            <span className="sr-only">Download speed </span>
            {speed}
          </span>
        )}
        {total > 0 && <span>{Math.floor(received * 100 / total)}%</span>}
      </div>
    </div>
  );
}

function UpdateIcon({ view }: { view: UpdateView | null }) {
  if (view?.step === 'failed') return <CircleAlert size={16} className="text-(--danger)" />;
  if (view?.update?.status === 'installed') return <CircleCheck size={16} className="text-(--success)" />;
  if (view?.step === 'checking' || view?.step === 'install') {
    const progress = view.step === 'install' && view.progress;
    if (progress && progress.phase === 'downloading' && progress.total > 0) {
      return (
        <svg viewBox="0 0 24 24" className="size-5 -rotate-90 fill-none stroke-current stroke-[2.5] text-(--accent)">
          <circle cx="12" cy="12" r="9" opacity=".2" />
          <circle cx="12" cy="12" r="9" pathLength="1" strokeDasharray="1"
            strokeDashoffset={1 - progress.received / progress.total} strokeLinecap="round" />
        </svg>
      );
    }
    return <LoaderCircle size={16} className="text-(--accent) motion-safe:animate-spin" />;
  }
  return (
    <>
      <MonitorDown size={16} />
      {view?.update?.status === 'available' && (
        <span className="absolute top-1 right-1 size-2 rounded-full bg-(--accent) ring-2 ring-(--bg-secondary)" />
      )}
    </>
  );
}

export function AppUpdates({ notify }: { notify: Notify }) {
  const [view, setView] = useState<UpdateView | null>(null);
  const [visible, setVisible] = useState(false);
  const [session] = useState(() => desktop && createUpdateSession(desktop, (next, show) => {
    setView(next);
    setVisible(show);
  }));
  const busy = view?.step === 'checking' || view?.step === 'install';
  const update = view?.update;
  const detail = update?.status === 'installed' ? restart : update?.message;

  useEffect(() => {
    if (!session) return;
    const startup = window.setTimeout(session.checkInBackground, 0);
    const interval = window.setInterval(session.checkInBackground, checkInterval);
    return () => {
      window.clearTimeout(startup);
      window.clearInterval(interval);
    };
  }, [session]);

  useEffect(() => {
    if (visible) return;
    if (view?.step === 'failed') notify({ type: 'error', message: view.error });
    if (view?.step === 'result' && view.update.status === 'installed') {
      notify({ type: 'success', message: `Update installed. ${restart}` });
    }
  }, [visible, view, notify]);

  if (!session) return null;

  const progress = view?.step === 'install' ? view.progress : undefined;
  const speed = view?.step === 'install' && progress?.phase === 'downloading'
    ? `${formatDownloadSize(view.bytesPerSecond)}/s` : undefined;
  const label = speed && progress && progress.total > 0
    ? `Downloading update… ${Math.floor(progress.received * 100 / progress.total)}% · ${speed}`
    : view ? heading(view) : 'Check for updates';

  return (
    <>
      <button
        type="button"
        className="nx-icon relative"
        title={label}
        aria-label="Check for updates"
        aria-description={view ? label : undefined}
        aria-haspopup="dialog"
        aria-expanded={visible}
        onClick={session.open}
      >
        <UpdateIcon view={view} />
      </button>
      {view && visible && createPortal(
        <FormDialog title="Software update" icon={MonitorDown} onClose={session.close} className="max-w-md">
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
                    <dd className="text-right tabular-nums">{formatDownloadSize(update.size)}</dd>
                  </>
                )}
              </dl>
            )}
            {(view.step === 'install' || (view.step === 'result' && update?.status === 'available')) && (
              <p className="text-(--text-secondary)">Keep MQTT Nexus open while it downloads and installs the update. You can keep working.</p>
            )}
            {progress && <DownloadProgress {...progress} speed={speed} />}
            {view.step === 'failed' && <p role="alert" className="wrap-anywhere text-(--danger)">{view.error}</p>}
            {view.step === 'result' && detail && <p className="wrap-anywhere text-(--text-secondary)">{detail}</p>}
          </div>
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3">
            <button type="button" className="nx-button" onClick={session.close}>{busy ? 'Hide' : 'Close'}</button>
            {view.step === 'failed' && (
              <button type="button" className="nx-primary" onClick={session.confirm}>Retry</button>
            )}
            {view.step === 'result' && update?.status === 'available' && (
              <button type="button" className="nx-primary" onClick={session.confirm}>
                <Download size={15} /> Update in background
              </button>
            )}
          </footer>
        </FormDialog>,
        document.body,
      )}
    </>
  );
}
