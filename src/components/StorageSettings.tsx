import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, HardDrive, Info } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../electron/messageLog';
import type { Notify } from '../hooks/useConfig';
import { messageStorage } from '../lib/messageStorage';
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
    <FormDialog title="Message storage" icon={HardDrive} onClose={() => { if (!saving) onClose(); }} className="max-w-md">
      {settings ? (
        <form className="flex min-h-0 flex-col" onSubmit={save}>
          <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-5">
            <section>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold">Storage location</h3>
                {messageStorage.openFolder && (
                  <button type="button" className="nx-button h-8 px-2 text-xs" disabled={!!pending} onClick={openFolder}>
                    <FolderOpen size={14} /> Open folder
                  </button>
                )}
              </div>
              <p className="mt-2 rounded-md border bg-(--bg-secondary) px-3 py-2 font-mono text-xs wrap-anywhere select-text">
                {settings.location}
              </p>
              <p className="mt-2 text-xs leading-5 text-(--text-secondary)">
                Each topic has its own plain-text JSONL files. A file rotates only after it reaches both thresholds.
                {!messageStorage.openFolder && ' Files are stored in your browser’s private file system.'}
              </p>
            </section>
            <fieldset className="grid min-w-0 gap-3 border-t pt-4 min-[420px]:grid-cols-2" disabled={saving}>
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
              <label className={labelClass}>
                Retention (days)
                <input
                  className={fieldClass}
                  type="number"
                  name="retentionDays"
                  min={1}
                  max={3650}
                  step={1}
                  placeholder="1–3650"
                  defaultValue={settings.retentionDays || DEFAULT_SETTINGS.retentionDays}
                  disabled={!cleanup}
                  required
                />
              </label>
              <div className="self-center">
                <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] font-medium">
                  <input
                    type="checkbox"
                    checked={cleanup}
                    onChange={event => setCleanup(event.target.checked)}
                    className="size-4 accent-(--action)"
                  />
                  Automatically delete expired files
                </label>
                <p className="mt-1 pl-6 text-xs leading-5 text-(--text-secondary)">
                  {cleanup ? 'Retention starts at each file’s last write.' : 'Files do not expire.'}
                </p>
              </div>
            </fieldset>
            <p className="flex gap-2 text-xs leading-5 text-(--text-secondary)">
              <Info size={15} className="mt-0.5 shrink-0" />
              <span>
                <strong>Clear messages</strong> removes only the displayed history.
                {cleanup ? ' Saved files remain until they expire.' : ' Saved files are kept.'}
              </span>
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
