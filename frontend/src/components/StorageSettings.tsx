import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, ExternalLink, Files, Folder, HardDrive, Info } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../shared/messageLog';
import type { Notify } from '../hooks/useConfig';
import { messageStorage } from '../lib/messageStorage';
import { cn } from '../lib/utils';
import { CopyButton } from './CopyButton';
import { FormDialog } from './FormDialog';
import { fieldClass, labelClass } from './LibraryFields';

interface StorageSettingsProps {
  onClose: () => void;
  notify: Notify;
}

export function StorageSettings({ onClose, notify }: StorageSettingsProps) {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof messageStorage.settings>>>();
  const [cleanup, setCleanup] = useState(true);
  const [pending, setPending] = useState<'save' | 'folder' | null>(null);
  const [error, setError] = useState('');
  const saving = pending === 'save';

  useEffect(() => {
    let active = true;
    messageStorage.settings().then(value => {
      if (!active) return;
      setCleanup(value.retentionDays > 0);
      setSettings(value);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load storage settings.');
    });
    return () => { active = false; };
  }, []);

  async function openFolder() {
    if (!messageStorage.openFolder || pending) return;
    setPending('folder');
    setError('');
    try {
      await messageStorage.openFolder();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open the storage folder.');
    } finally {
      setPending(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || pending) return;
    const form = new FormData(event.currentTarget);
    setPending('save');
    setError('');
    try {
      await messageStorage.configure({
        maxFileMiB: Number(form.get('maxFileMiB')),
        minMessages: Number(form.get('minMessages')),
        retentionDays: cleanup ? Number(form.get('retentionDays')) : 0,
      });
      onClose();
      notify({ type: 'success', message: 'Message storage settings saved.' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save storage settings.');
    } finally {
      setPending(null);
    }
  }

  // Keep the dialog accessible if a resize hides its sidebar.
  return createPortal(
    <FormDialog title="Message storage" icon={HardDrive} onClose={() => { if (!saving) onClose(); }} className="max-w-lg">
      {settings ? (
        <form className="flex min-h-0 flex-col" onSubmit={save}>
          <div className="min-h-0 space-y-4 overflow-y-auto p-4 text-[13px] sm:p-5">
            <section>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Folder size={16} className="text-(--accent)" aria-hidden="true" /> Storage location
                </h3>
                {messageStorage.openFolder && (
                  <button type="button" className="nx-button h-8 px-2 text-xs" disabled={!!pending} onClick={openFolder}>
                    {pending === 'folder' ? 'Opening…' : 'Open folder'} <ExternalLink size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center gap-2 rounded-lg border bg-(--bg-secondary) py-1 pr-1 pl-3">
                <code className="min-w-0 flex-1 py-1.5 text-xs leading-5 wrap-anywhere select-text">{settings.location}</code>
                {messageStorage.openFolder && (
                  <CopyButton title="Copy storage path" text={settings.location} className="size-8" />
                )}
              </div>
              <p className="mt-1.5 text-xs leading-5 text-(--text-secondary)">
                {messageStorage.openFolder
                  ? 'Each topic has its own plain-text JSONL files.'
                  : 'Your browser stores JSONL files for each topic in its private file system.'}
              </p>
            </section>
            <section className="border-t pt-4">
              <h3 id="storage-rotation" className="flex items-center gap-2 font-semibold">
                <Files size={16} className="text-(--accent)" aria-hidden="true" /> File rotation
              </h3>
              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Start a new file when both thresholds are reached.
              </p>
              <fieldset
                aria-labelledby="storage-rotation"
                className="mt-3 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3"
                disabled={saving}
              >
                <label className={labelClass}>
                  File size (MiB)
                  <input
                    className={fieldClass}
                    type="number"
                    name="maxFileMiB"
                    autoFocus
                    min={1}
                    max={1024}
                    step={1}
                    placeholder="1–1024"
                    defaultValue={settings.maxFileMiB}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Minimum messages
                  <input
                    className={fieldClass}
                    type="number"
                    name="minMessages"
                    min={500}
                    step={1}
                    defaultValue={settings.minMessages}
                    required
                  />
                </label>
              </fieldset>
            </section>
            <section className="border-t pt-3">
              <h3>
                <label className="relative flex min-h-8 cursor-pointer items-center gap-2 font-semibold">
                  <Clock3 size={16} className="text-(--accent)" aria-hidden="true" />
                  Automatic cleanup
                  <input
                    type="checkbox"
                    role="switch"
                    className="peer sr-only"
                    checked={cleanup}
                    disabled={saving}
                    onChange={event => setCleanup(event.target.checked)}
                  />
                  <span aria-hidden="true" className={cn(
                    'ml-auto flex h-5 w-9 shrink-0 items-center rounded-full bg-(--border-strong) p-0.5 transition-colors',
                    'peer-checked:bg-(--action) peer-disabled:opacity-50',
                    'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--accent)',
                  )}>
                    <span className={cn('size-4 rounded-full shadow-sm transition-transform',
                      cleanup ? 'translate-x-4 bg-(--action-text)' : 'bg-(--bg-primary)')} />
                  </span>
                </label>
              </h3>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex-auto basis-36">
                  <label htmlFor="storage-retention" className="font-medium">Retention period</label>
                  <p id="storage-expiry" className="mt-0.5 text-xs leading-5 text-(--text-secondary)">
                    {cleanup ? 'Counted from the last write to each file.' : 'Files are kept indefinitely.'}
                  </p>
                </div>
                <div className="relative w-32">
                  <input
                    id="storage-retention"
                    aria-describedby="storage-days storage-expiry"
                    className="nx-input w-full pr-12 tabular-nums"
                    type="number"
                    name="retentionDays"
                    min={1}
                    max={3650}
                    step={1}
                    placeholder="1–3650"
                    defaultValue={settings.retentionDays || DEFAULT_SETTINGS.retentionDays}
                    disabled={saving || !cleanup}
                    required
                  />
                  <span id="storage-days" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-(--text-secondary)">
                    days
                  </span>
                </div>
              </div>
            </section>
            <p className="flex items-start gap-2 rounded-lg bg-(--bg-secondary) px-3 py-2 text-xs leading-5 text-(--text-secondary)">
              <Info size={15} className="mt-0.5 shrink-0 text-(--accent)" aria-hidden="true" />
              <span><strong>Clear messages</strong> clears the view and keeps saved files.</span>
            </p>
          </div>
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-4 py-3 sm:px-5">
            {error && <p role="alert" className="max-h-16 w-full overflow-y-auto text-xs wrap-anywhere text-(--danger)">{error}</p>}
            <button type="button" className="nx-button" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" className="nx-primary" disabled={!!pending}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </footer>
        </form>
      ) : (
        <p role={error ? 'alert' : 'status'} className="p-5 text-[13px] wrap-anywhere">
          {error || 'Loading storage settings…'}
        </p>
      )}
    </FormDialog>,
    document.body,
  );
}
