import { useEffect, useState, type FormEvent } from 'react';
import { Layers, Trash2 } from 'lucide-react';
import { useConfirm } from '../contexts/ConfirmContext';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { formatFilters, parseFilters, parseLibraryItem } from '../lib/brokerForm';
import { isValidTopicFilter, templatePlan } from '../lib/topics';
import { cn } from '../lib/utils';
import type { SavedTopicTemplate } from '../types';
import { FormDialog } from './FormDialog';
import { TopicFilters, labelClass } from './LibraryFields';

interface SelectProps {
  templates: SavedTopicTemplate[];
  value: string;
  onSelect: (item: SavedTopicTemplate) => void;
}

function usable(item: SavedTopicTemplate) {
  return item.topics.length > 0 && item.topics.every(isValidTopicFilter);
}

export function TemplateSelect({ templates, value, onSelect }: SelectProps) {
  return (
    <select
      aria-label="Choose topic template"
      className="nx-input h-8 w-full py-1 text-xs"
      value={value}
      disabled={!templates.length}
      onChange={event => {
        const item = templates.find(entry => entry.id === event.target.value);
        if (item) onSelect(item);
      }}
    >
      <option value="" disabled>{templates.length ? 'Choose template…' : 'No saved templates'}</option>
      {templates.map(item => {
        const valid = usable(item);
        return (
          <option key={item.id} value={item.id} disabled={!valid}>
            {item.alias} ({item.topics.length}){valid ? '' : ' · Edit in Library'}
          </option>
        );
      })}
    </select>
  );
}

type Target = { draft: string; selectedId?: string; onUse: (topics: string, id: string) => void } |
  { session: Pick<BrokerSession, 'active' | 'connected' | 'live' | 'subscriptions' | 'pending' | 'applyTemplate'> };

interface DialogProps {
  target: Target;
  templates: SavedTopicTemplate[];
  onSave: (template: SavedTopicTemplate) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function TopicTemplates({ target, templates, onSave, onDelete, onClose }: DialogProps) {
  const confirm = useConfirm();
  const session = 'session' in target ? target.session : undefined;
  const current = session?.active?.subscriptions ?? [];
  const source = 'draft' in target ? target.draft : formatFilters(current);
  const [selectedId, setSelectedId] = useState(() => (
    'draft' in target ? target.selectedId : templates.find(usable)?.id
  ) ?? '');
  const selected = templates.find(item => item.id === selectedId);
  const [topics, setTopics] = useState(() => selected ? formatFilters(selected.topics) : source);
  const [alias, setAlias] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [enabled, setEnabled] = useState<string[]>([]);
  const filters = parseFilters(topics);
  const plan = templatePlan(filters, current, session?.subscriptions ?? [], mode, enabled);
  const busy = !!session?.pending.length || (session?.live && !session.connected);
  const unchanged = session && mode === 'add' && !plan.added.length && (!session.connected || !plan.subscribe.length);
  const canEnable = mode === 'add' && session?.connected;
  const manual = canEnable
    ? plan.manual.filter(topic => !session.subscriptions.includes(topic)) : [];

  // A manual choice made on a dropped connection never carries over to its replacement.
  useEffect(() => {
    if (!session?.connected) setEnabled([]);
  }, [session?.connected]);

  function changeTopics(text: string, id = '') {
    setSelectedId(id);
    setTopics(text);
    setEnabled([]);
    setSaved('');
    setError('');
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const result = parseLibraryItem('topics', { alias, topics }, templates);
    if ('error' in result) return setError(result.error);
    if (!('topics' in result.value)) return;
    const item = result.value;
    onSave(item);
    changeTopics(formatFilters(item.topics), item.id);
    setSaved(item.alias);
    setAlias('');
  }

  function apply() {
    if (!plan.valid || busy || unchanged) return;
    if ('draft' in target) target.onUse(formatFilters(filters), selectedId);
    else target.session.applyTemplate(filters, mode, enabled);
    onClose();
  }

  function preview() {
    if (busy) return 'Waiting for the connection and pending subscriptions…';
    if (!filters.length) return 'Choose a template or enter topic filters above.';
    if (!plan.valid) return '';
    if (unchanged) return 'These filters are already saved.';
    const connected = session?.connected;
    if (mode === 'replace') {
      const effect = connected ? 'This reconnects and clears the live view.' : 'Applies on the next connection.';
      return `${plan.next.length} total, ${plan.removed.length} removed. ${effect}`;
    }
    if (connected && !plan.subscribe.length) return 'Save manual filters without activating them.';
    const count = connected ? plan.subscribe.length : plan.added.length;
    const quantity = `${count} filter${count === 1 ? '' : 's'}`;
    return connected ? `Subscribe to ${quantity} now. Keep existing subscriptions.`
      : `Add ${quantity} for the next connection.`;
  }

  return (
    <FormDialog title="Topic templates" icon={Layers} onClose={onClose}>
      <div className="min-h-0 space-y-4 overflow-y-auto p-4 sm:px-5">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
            <span className={labelClass}>Saved templates</span>
            <button className="text-xs font-medium text-(--accent) hover:underline" type="button"
              onClick={() => changeTopics(source)}>{source ? 'Load current filters' : 'Start blank'}</button>
          </div>
          <div className="flex gap-1">
            <TemplateSelect templates={templates} value={selectedId}
              onSelect={item => changeTopics(formatFilters(item.topics), item.id)} />
            {selected && (
              <button type="button" className="nx-icon hover:text-(--danger)" aria-label={`Delete ${selected.alias}`}
                title="Delete template" onClick={async () => {
                  if (await confirm('Delete template', `Delete “${selected.alias}” from the library?`, 'Delete')) {
                    onDelete(selected.id);
                    changeTopics(topics);
                  }
                }}>
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
        <TopicFilters id="template-topics" label="Topic filters" value={topics} onChange={changeTopics}
          showManualHint={!canEnable} />
        {plan.invalid.length > 0 && (
          <p role="alert" className="wrap-anywhere text-xs text-(--danger)">
            Invalid filter “{plan.invalid[0]}”. Use + for a whole level and # only as the final level.
          </p>
        )}
        <form className="space-y-1.5 border-t pt-3" onSubmit={save}>
          <label className={labelClass} htmlFor="library-alias">Save as a new template</label>
          <div className="flex gap-2">
            <input id="library-alias" className="nx-input w-0 flex-1" value={alias}
              onChange={event => { setAlias(event.target.value); setSaved(''); setError(''); }}
              autoComplete="off" placeholder="Template name" />
            <button type="submit" disabled={!alias.trim() || !plan.valid} className="nx-button">Save template</button>
          </div>
          {error && <p role="alert" className="text-xs text-(--danger)">{error}</p>}
          {saved && <p role="status" className="wrap-anywhere text-xs text-(--accent)">Saved “{saved}” to Library.</p>}
        </form>
        {session && (
          <section className="space-y-2 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-[13px] font-semibold" title={session.active?.name}>
                {session.active?.name}
              </h3>
              <div className="flex rounded-lg bg-(--bg-secondary) p-1" role="group" aria-label="Subscription mode">
                {(['add', 'replace'] as const).map(option => (
                  <button key={option} type="button" aria-pressed={mode === option}
                    className={cn('rounded-md px-3 py-1 text-xs font-medium text-(--text-secondary)',
                      mode === option && 'bg-(--accent-soft) text-(--accent)')}
                    onClick={() => { setMode(option); setEnabled([]); }}>
                    {option === 'add' ? 'Add' : 'Replace'}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs leading-5 text-(--text-secondary)" role="status">{preview()}</p>
            {manual.map(topic => (
              <label key={topic} className="flex items-center gap-2 text-xs">
                <input type="checkbox" className="accent-(--action)" checked={enabled.includes(topic)}
                  onChange={event => setEnabled(event.target.checked ? [...enabled, topic] : enabled.filter(t => t !== topic))} />
                Enable {topic} for this session only
              </label>
            ))}
          </section>
        )}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:px-5">
        <button type="button" className="nx-button" onClick={onClose}>Cancel</button>
        <button type="button" className="nx-primary" disabled={!plan.valid || busy || unchanged} onClick={apply}>
          {!session ? 'Use in draft' : mode === 'replace' ? 'Replace subscriptions' : 'Add subscriptions'}
        </button>
      </footer>
    </FormDialog>
  );
}
