import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowLeft, Braces, CheckCircle2, Crosshair, EyeOff, FileJson, PanelLeft, RotateCcw, Save,
} from 'lucide-react';
import { useConfirm } from '../contexts/ConfirmContext';
import { parseBrokerConfig, requiresSessionReset } from '../lib/brokerConfig';
import { isSidebarBroker, matchesBroker } from '../lib/brokers';
import { brokerUrl } from '../lib/config';
import { formatJson } from '../lib/jsonFormat';
import type { BrokerConfig } from '../types';
import { IconButton } from './IconButton';
import { JsonEditor } from './JsonEditor';
import { SearchField } from './SearchField';
import { WindowHeader } from './WindowHeader';

interface BrokerConfigurationProps {
  brokers: BrokerConfig[];
  active?: BrokerConfig;
  onSave: (brokers: BrokerConfig[], reset: boolean) => Promise<void>;
  onClose: () => void;
}

export function BrokerConfiguration({ brokers, active, onSave, onClose }: BrokerConfigurationProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const confirm = useConfirm();
  const [original] = useState(() => JSON.stringify(brokers.map(item => ({
    ...item, showInSidebar: isSidebarBroker(item),
  })), null, 2));
  const [text, setText] = useState(original);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [writeError, setWriteError] = useState('');
  const dirty = text !== original;
  const result = useMemo(() => parseBrokerConfig(text), [text]);
  const preview = 'brokers' in result ? result.brokers : undefined;
  const error = 'error' in result ? result.error : writeError;
  const position = 'position' in result ? result.position : undefined;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    editor.current?.focus();
    return () => element.close();
  }, []);

  function update(value: string) {
    setText(value);
    setWriteError('');
  }

  function format() {
    if (saving || position) return;
    const formatted = formatJson(text);
    if (formatted === null) {
      setWriteError('This JSON is too deeply nested to format.');
      return;
    }
    update(formatted);
    editor.current?.focus();
  }

  async function canDiscard() {
    return !saving && (!dirty || await confirm('Discard changes?', 'Your edits to the broker configuration will be lost.', 'Discard'));
  }

  async function discard(close: boolean) {
    if (!await canDiscard()) return;
    if (close) onClose();
    else update(original);
  }

  async function save() {
    if (!preview || !dirty || saving) return;
    const ids = new Set(preview.map(item => item.id));
    const removed = brokers.filter(item => !ids.has(item.id)).length;
    const reset = requiresSessionReset(active, preview);
    const warnings = [
      removed ? `This removes ${removed} saved broker${removed === 1 ? '' : 's'} and associated subscriptions.` : '',
      reset ? 'The current session will close and its unsent draft will be cleared.' : '',
    ].filter(Boolean);
    setSaving(true);
    try {
      if (warnings.length && !await confirm('Save broker configuration?', warnings.join(' '), 'Save changes')) return;
      await onSave(preview, reset);
    } catch {
      setWriteError('Could not save the broker configuration. Your edits are still here. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function reveal(offset: number, length: number) {
    const input = editor.current!;
    input.focus();
    input.setSelectionRange(offset, offset + length);
    const lines = text.slice(0, offset).split('\n');
    const style = getComputedStyle(input);
    input.scrollTop = Math.max(0, (lines.length - 4) * parseFloat(style.lineHeight));
    // Minified JSON may put the entire configuration on one long line.
    if (input.scrollWidth > input.clientWidth) {
      const context = document.createElement('canvas').getContext('2d');
      if (context) {
        context.font = `${style.fontSize} ${style.fontFamily}`;
        const width = context.measureText(lines[lines.length - 1]).width;
        input.scrollLeft = Math.max(0, width - input.clientWidth / 2);
      }
    }
  }

  function locate(index: number) {
    // Match JSON strings so an escaped "id" inside a field cannot become a target.
    const ids = [...text.matchAll(/"(?:\\.|[^"\\])*"\s*:/g)].filter(match => JSON.parse(match[0].slice(0, -1)) === 'id');
    const offset = ids[index]?.index;
    if (offset !== undefined) reveal(offset, 4);
  }

  function locateError() {
    if (!position) return;
    const before = text.split('\n', position.line - 1);
    const offset = before.reduce((count, line) => count + line.length + 1, 0) + position.column - 1;
    reveal(offset, 1);
  }

  return (
    <dialog ref={dialog} id="broker-configuration" aria-labelledby="configuration-heading"
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden p-0 text-(--text-primary)"
      onCancel={event => { event.preventDefault(); void discard(true); }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void save();
        } else if (event.altKey && event.shiftKey && event.code === 'KeyF') {
          event.preventDefault();
          format();
        }
      }}>
      <div className="flex h-full flex-col">
        <WindowHeader className="gap-2 sm:gap-3" canClose={canDiscard}>
          <button className="nx-icon ml-2" aria-label="Back to brokers" title="Back to brokers" disabled={saving} onClick={() => discard(true)}>
            <ArrowLeft size={18} />
          </button>
          <h1 id="configuration-heading" className="mr-auto truncate text-[15px] font-semibold">Broker configuration</h1>
          {dirty && <span className="hidden text-xs text-(--text-secondary) sm:block">Unsaved changes</span>}
          <button className="nx-icon w-auto px-2" aria-label="Reset configuration" title="Reset configuration"
            disabled={saving || !dirty} onClick={() => discard(false)}>
            <RotateCcw size={15} /> <span className="max-sm:sr-only">Reset</span>
          </button>
          <button className="nx-primary h-8 last:mr-3 max-sm:px-2" disabled={!preview || saving || !dirty} onClick={save}
            aria-label="Save changes" title="Save changes">
            <Save size={15} /> <span className="max-sm:sr-only">{saving ? 'Saving…' : 'Save changes'}</span>
          </button>
        </WindowHeader>
        <div className="flex min-h-0 flex-1">
          <aside className="nx-side max-[760px]:hidden" aria-label="Configuration preview">
            <div className="nx-panel-heading">
              <h2>Live preview</h2>
              {preview && <span className="nx-count">{preview.length}</span>}
            </div>
            <SearchField label="Find a broker" value={search} onChange={setSearch} />
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2">
              {preview?.map((item, index) => matchesBroker(item, search) && (
                <button key={item.id} onClick={() => locate(index)} title={`Go to ${item.name}`}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left hover:bg-(--bg-tertiary)">
                  <span className="w-5 shrink-0 text-right font-mono text-xs text-(--text-tertiary)">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{item.name}</span>
                    <span className="block truncate font-mono text-xs text-(--text-secondary)">{brokerUrl(item)}</span>
                  </span>
                  {isSidebarBroker(item)
                    ? <PanelLeft size={15} className="text-(--accent)" aria-label="In sidebar" />
                    : <EyeOff size={15} className="text-(--text-tertiary)" aria-label="Hidden" />}
                </button>
              ))}
              {(!preview || !preview.some(item => matchesBroker(item, search))) && (
                <p className="px-3 py-5 text-center text-xs text-(--text-secondary)">
                  {!preview ? 'Fix the configuration to see a preview.' : preview.length ? 'No matching brokers' : 'No brokers'}
                </p>
              )}
            </div>
            <p className="border-t p-4 text-xs leading-5 text-(--text-secondary)">
              Select a broker to find its JSON. Set <code className="text-(--accent)">showInSidebar</code> to <code>false</code> to hide it.
            </p>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
              <FileJson size={16} className="text-(--accent)" />
              <label htmlFor="brokers-json" className="mr-auto font-mono text-[13px]">brokers.json</label>
              <IconButton icon={Braces} label="Format JSON" title="Format JSON (Alt+Shift+F)"
                aria-keyshortcuts="Alt+Shift+F" disabled={!!position || saving} onClick={format} />
            </div>
            <JsonEditor editor={editor} text={text} onChange={update} readOnly={saving} invalid={!preview} errorLine={position?.line} />
            <div id="broker-config-status" className="flex min-h-10 shrink-0 items-center border-t bg-(--bg-secondary) px-4 py-2 text-xs">
              {error ? (
                <span role="alert" className="flex items-center gap-2 wrap-anywhere text-(--danger)">
                  <AlertCircle className="shrink-0" size={15} />{error}
                  {position && <IconButton icon={Crosshair} label="Go to JSON error" onClick={locateError} />}
                </span>
              ) : (
                <span role="status" className="flex items-center gap-2 text-(--text-secondary)">
                  <CheckCircle2 className="text-(--success)" size={15} />
                  Valid JSON · {preview?.length} {preview?.length === 1 ? 'broker' : 'brokers'} · {preview?.filter(isSidebarBroker).length} in sidebar
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
