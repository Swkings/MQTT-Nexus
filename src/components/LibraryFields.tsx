import { useId, useState } from 'react';
import { ArrowUpRight, Check, Eye, EyeOff, Hand, Pencil, Trash2 } from 'lucide-react';
import { useConfirm } from '../contexts/ConfirmContext';
import { cn } from '../lib/utils';
import { parseFilters, type LibraryItem } from '../lib/brokerForm';
import { hasTopicPathAlias, isValidTopicFilter, requiresManualSubscription, subscriptionPlan } from '../lib/topics';

export const labelClass = 'block min-w-0 text-xs font-medium text-(--text-secondary)';
export const fieldClass = 'nx-input mt-1.5 block w-full min-w-0 font-normal';

interface TopicFiltersProps {
  id: string;
  label?: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}

export function TopicFilters({ id, label, hint, value, onChange }: TopicFiltersProps) {
  const { manual } = subscriptionPlan(parseFilters(value));
  return (
    <div>
      <label htmlFor={id} className={label ? 'text-[13px] font-semibold' : 'sr-only'}>{label ?? 'Broker topics'}</label>
      <textarea
        id={id}
        name="topics"
        aria-describedby={id + '-hint'}
        className="nx-input mt-2 block min-h-20 w-full font-mono leading-5"
        rows={3}
        value={value}
        onChange={event => onChange(event.target.value)}
        spellCheck={false}
        placeholder={'factory/+/status\nplant/line-1/#'}
      />
      <div id={id + '-hint'} className="mt-1.5 space-y-1 text-xs leading-5 text-(--text-secondary)">
        <p>One per line or comma-separated. Escape commas with <code>\,</code>.</p>
        {hint && <p>{hint}</p>}
        {manual.length > 0 && (
          <p className="flex items-start gap-1.5 text-(--warning)">
            <Hand size={14} className="mt-0.5 shrink-0" />
            <span>Enable <code>{manual.join(', ')}</code> manually after connecting.</span>
          </p>
        )}
      </div>
    </div>
  );
}

export function PasswordField({ value, onChange }: { value: string; onChange: (password: string) => void }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const title = visible ? 'Hide password' : 'Show password';
  return (
    <div
      className="min-w-0"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false);
      }}
    >
      <label htmlFor={id} className={labelClass}>Password</label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name="password"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={event => onChange(event.target.value)}
          className="nx-input block w-full min-w-0 pr-10"
          autoComplete="new-password"
        />
        <button
          type="button"
          className="nx-icon absolute inset-y-0 right-0.5 my-auto"
          aria-label={title}
          title={title}
          onClick={() => setVisible(previous => !previous)}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

interface LibraryListProps {
  items: LibraryItem[];
  onDelete: (id: string) => void;
  onSelect: (item: LibraryItem) => void;
  editingId?: string;
  action: 'Edit' | 'Use';
  configured?: ReadonlySet<string>;
  topicSearch?: string;
}

export function LibraryList({ items, onDelete, onSelect, editingId, action, configured, topicSearch }: LibraryListProps) {
  const confirm = useConfirm();
  const matches = (topic: string) => !!topicSearch && topic.toLowerCase().includes(topicSearch);
  if (!items.length) {
    return <p className="py-8 text-center text-sm text-(--text-secondary)">No items saved yet.</p>;
  }
  return (
    <ul className="divide-y divide-(--border-primary)">
      {items.map(item => {
        const detail = 'host' in item ? item.host : 'topics' in item ? item.topics.join(', ') : item.username || 'Password saved';
        const entry = action === 'Use' && 'topics' in item ? item : undefined;
        const pathAlias = entry && hasTopicPathAlias(entry);
        const topics = entry?.topics;
        const filters = pathAlias ? [entry.alias] : topics;
        const multiple = filters && filters.length > 1;
        const invalid = filters && (!filters.length || !filters.every(isValidTopicFilter));
        const added = filters && !invalid && filters.every(topic => configured?.has(topic));
        const name = filters?.length === 1 ? filters[0] : item.alias;
        const subtitle = entry ? item.alias : detail;
        // Search promotes matching choices without changing the order of the saved group.
        const choices = topics && (multiple || pathAlias)
          ? [...topics.filter(matches), ...topics.filter(topic => !matches(topic))]
          : [];
        return (
          <li
            key={item.id}
            className={cn(
              'flex flex-wrap items-center gap-x-1 rounded-md px-1.5 hover:bg-(--bg-tertiary)',
              editingId === item.id && 'bg-(--accent-soft)',
            )}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 px-1 py-2 text-left disabled:opacity-60"
              onClick={() => onSelect(pathAlias ? { ...entry, topics: [entry.alias] } : item)}
              disabled={invalid}
              aria-label={`${action} ${name}`}
              title={entry ? filters?.join('\n') : `${item.alias}\n${detail}`}
            >
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-[13px] font-medium', filters?.length === 1 && 'font-mono whitespace-pre')}>
                  {name}
                  {filters?.length === 1 && requiresManualSubscription(name) && <span className="ml-2 font-sans text-xs text-(--warning)">Manual</span>}
                </span>
                {invalid ? (
                  <span className="block text-xs text-(--warning)">Fix invalid filters in Library.</span>
                ) : subtitle !== name && (
                  <span className="block truncate text-xs text-(--text-secondary)">{subtitle}</span>
                )}
              </span>
              {action === 'Edit' ? <Pencil className="size-3.5 shrink-0 text-(--text-secondary)" /> : (
                <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-(--accent)">
                  {added ? <><Check size={14} /> Added</> : <>{multiple ? 'Use all' : 'Use'} <ArrowUpRight size={14} /></>}
                </span>
              )}
            </button>
            <button
              type="button"
              className="nx-icon hover:text-(--danger)"
              aria-label={`Delete ${item.alias}`}
              title={`Delete ${item.alias}`}
              onClick={async () => {
                if (await confirm('Delete library item', `Delete “${item.alias}” from the library?`, 'Delete')) {
                  onDelete(item.id);
                }
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
            {entry && choices.length > 0 && (
              <div className="flex min-w-0 basis-full flex-wrap gap-1 px-1 pb-2">
                {pathAlias && <span className="self-center text-xs text-(--text-secondary)">Original filter</span>}
                {choices.map(topic => (
                  <button key={topic} type="button" disabled={!isValidTopicFilter(topic)}
                    aria-label={`Use ${topic} from ${item.alias}`} title={topic}
                    className={cn(
                      'max-w-full truncate rounded border bg-(--bg-secondary) px-2 py-1 font-mono text-xs whitespace-pre hover:border-(--accent) hover:text-(--accent) disabled:opacity-50',
                      matches(topic) && 'border-(--accent) bg-(--accent-soft) text-(--accent)',
                    )}
                    onClick={() => onSelect({ ...entry, topics: [topic] })}>
                    {configured?.has(topic) && <Check size={12} className="mr-1 inline text-(--accent)" />}
                    {topic}{requiresManualSubscription(topic) && <span className="ml-1 font-sans text-(--warning)">Manual</span>}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
