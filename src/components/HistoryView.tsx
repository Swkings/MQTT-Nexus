import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, History, LoaderCircle, Search, SearchX, X } from 'lucide-react';
import type { HistoryCursor, HistoryPage, HistoryQuery } from '../../shared/history';
import type { BrokerConfig } from '../types';
import { historyRange } from '../lib/historyRange';
import { messageStorage } from '../lib/messageStorage';
import { isValidPublishTopic } from '../lib/topics';
import { fieldClass, labelClass } from './LibraryFields';
import { EmptyMessages, MessageCard } from './MessageCard';

interface HistoryViewProps {
  brokers: BrokerConfig[];
  brokerId?: string;
  topic: string | null;
  selectionId?: number;
}

interface TopicInputProps {
  brokerId: string;
  value: string;
  onChange: (topic: string) => void;
}

function TopicInput({ brokerId, value, onChange }: TopicInputProps) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setIndex(-1);
    setOptions([]);
    setFailed(false);
    if (!open || !brokerId) return;

    let current = true;
    const timer = window.setTimeout(() => {
      void messageStorage.historyTopics(brokerId, value).then(topics => {
        if (current) setOptions(topics.slice(0, 20));
      }).catch(() => {
        if (current) setFailed(true);
      });
    }, 180);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, brokerId, value]);

  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  function choose(topic: string) {
    setOpen(false);
    onChange(topic);
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setOpen(true);
      if (options.length) {
        const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? options.length - 1 : index - 1;
        setIndex(next % options.length);
      }
    } else if (event.key === 'Escape' && open) {
      setOpen(false);
    } else if (event.key === 'Enter') {
      setOpen(false);
      // Enter on free text submits the exact topic, even when suggestions exist.
      if (!open || !options[index]) return;
      choose(options[index]);
    } else {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
  }

  return (
    <div className="relative min-w-0">
      <label className={labelClass} htmlFor="history-topic">Exact topic</label>
      <input
        id="history-topic"
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        placeholder="devices/sensor/temperature"
        className={fieldClass + ' h-9 font-mono'}
        value={value}
        required
        aria-autocomplete="list"
        aria-expanded={open && options.length > 0}
        aria-controls={open && options.length ? id : undefined}
        aria-activedescendant={open && index >= 0 ? `${id}-${index}` : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={event => { setOpen(true); onChange(event.target.value); }}
        onKeyDown={navigate}
      />
      {open && options.length > 0 && (
        <ul
          id={id}
          role="listbox"
          aria-label="Saved topics"
          ref={list}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-auto rounded-lg border border-(--border-strong) bg-(--bg-primary) p-1 shadow-lg"
          onMouseDown={event => event.preventDefault()}
        >
          {options.map((name, row) => (
            <li
              key={name}
              id={`${id}-${row}`}
              role="option"
              aria-selected={row === index}
              title={name}
              className="cursor-pointer truncate rounded-md px-2 py-2 font-mono text-[13px] whitespace-pre hover:bg-(--bg-tertiary) aria-selected:bg-(--accent-soft) aria-selected:text-(--accent)"
              onClick={() => choose(name)}
            >{name}</li>
          ))}
        </ul>
      )}
      {open && failed && <p role="status" className="mt-1 text-xs text-(--warning)">Suggestions unavailable. Enter the topic manually.</p>}
    </div>
  );
}

interface Results {
  page: HistoryPage;
  previous: HistoryCursor[];
}

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function HistoryView({ brokers, brokerId, topic, selectionId }: HistoryViewProps) {
  const initialBroker = brokers.find(broker => broker.id === brokerId)?.id ?? brokers[0]?.id ?? '';
  const [filters, setFilters] = useState({ brokerId: initialBroker, topic: topic ?? '', from: '', to: '' });
  const [limit, setLimit] = useState(50);
  const [result, setResult] = useState<Results>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'cancelled'>('idle');
  const [error, setError] = useState('');
  const active = useRef<HistoryQuery | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const pending = status === 'loading';
  const selected = brokers.find(broker => broker.id === filters.brokerId);
  const missing = !!filters.brokerId && !selected;
  const names = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { name } of brokers) counts.set(name, (counts.get(name) ?? 0) + 1);
    return counts;
  }, [brokers]);

  const cancel = useCallback((includeSuggestions = false) => {
    if (!active.current && !includeSuggestions) return;
    active.current = null;
    void messageStorage.cancelHistory().catch(reason => console.warn('Could not cancel history search', reason));
  }, []);

  const update = useCallback((changes: Partial<typeof filters>) => {
    cancel();
    setResult(undefined);
    setError('');
    setStatus('idle');
    setFilters(current => ({ ...current, ...changes }));
  }, [cancel]);

  useLayoutEffect(() => {
    update({ brokerId: initialBroker, topic: topic ?? '' });
    return () => cancel(true);
  }, [initialBroker, topic, selectionId, missing, update, cancel]);

  async function search(cursor?: HistoryCursor, previous: HistoryCursor[] = [], size = limit) {
    if (!filters.brokerId || !filters.topic) return;
    cancel();
    setError('');
    if (!cursor) setResult(undefined);
    let query: HistoryQuery;
    try {
      if (!isValidPublishTopic(filters.topic)) throw new Error('Enter an exact MQTT topic without + or # wildcards.');
      const range = historyRange(filters.from, filters.to);
      query = { brokerId: filters.brokerId, topic: filters.topic, ...range, cursor, limit: size };
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Invalid history filters.');
      setStatus('idle');
      return;
    }

    // The latest request owns the page. Only cursors survive a page change.
    active.current = query;
    setStatus('loading');
    try {
      const page = await messageStorage.history(query);
      if (active.current !== query) return;
      setResult({ page, previous });
      results.current?.scrollTo(0, 0);
    } catch (reason) {
      if (active.current === query) setError(reason instanceof Error ? reason.message : 'Could not read saved messages.');
    } finally {
      if (active.current === query) {
        active.current = null;
        setStatus('idle');
      }
    }
  }

  const { page, previous = [] } = result ?? {};
  // Disk rows are newest first. Link adjacent payloads after IPC, only on this page.
  const messages = useMemo(() => page?.rows.map((message, index, rows) => ({
    ...message,
    previousPayload: rows[index + 1]?.payload,
  })) ?? [], [page]);
  const count = messages.length;

  function next() {
    if (!page?.next || !page.start) return;
    void search(page.next, [...previous, page.start]);
  }

  return (
    <section className="@container/history flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-(--bg-primary)" aria-label="Message history">
      <form
        aria-label="Search saved messages"
        className="shrink-0 border-b bg-(--bg-secondary) p-3 @[640px]/history:px-4"
        onSubmit={event => { event.preventDefault(); if (!pending) void search(); }}
      >
        <div className="grid grid-cols-1 gap-3 @[1060px]/history:grid-cols-[minmax(0,1fr)_minmax(590px,1.2fr)]">
          <div className="grid min-w-0 grid-cols-1 gap-3 @[450px]/history:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <label className={labelClass}>
              Broker
              <select
                id="history-broker"
                title={selected && `${selected.name} · ${selected.host}:${selected.port}`}
                className={fieldClass + ' h-9 truncate py-0'}
                value={filters.brokerId}
                disabled={!brokers.length}
                onChange={event => {
                  const id = event.target.value;
                  update({ brokerId: id, topic: id === brokerId ? topic ?? '' : '' });
                }}
              >
                {!brokers.length && <option value="">No saved brokers</option>}
                {brokers.map(broker => (
                  <option key={broker.id} value={broker.id}>
                    {names.get(broker.name) === 1 ? broker.name : `${broker.name} · ${broker.host}:${broker.port}`}
                  </option>
                ))}
              </select>
            </label>
            <TopicInput brokerId={filters.brokerId} value={filters.topic} onChange={topic => update({ topic })} />
          </div>
          <div className="grid min-w-0 grid-cols-1 items-end gap-3 @[510px]/history:grid-cols-2 @[650px]/history:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className={labelClass} title={localZone}>
              From (local time)
              <input
                id="history-from"
                type="datetime-local"
                step="1"
                className={fieldClass + ' h-9 px-2 py-0 tabular-nums'}
                value={filters.from}
                onChange={event => update({ from: event.target.value })}
              />
            </label>
            <label className={labelClass} title={localZone}>
              To (inclusive)
              <input
                id="history-to"
                type="datetime-local"
                step="1"
                className={fieldClass + ' h-9 px-2 py-0 tabular-nums'}
                value={filters.to}
                onChange={event => update({ to: event.target.value })}
              />
            </label>
            <div className="@[510px]/history:col-span-2 @[650px]/history:col-span-1">
              {pending ? (
                <button type="button" className="nx-button w-full" onClick={event => {
                  event.preventDefault();
                  cancel();
                  setStatus('cancelled');
                }}>
                  <X size={15} /> Cancel
                </button>
              ) : (
                <button type="submit" className="nx-primary w-full" disabled={!filters.brokerId || !filters.topic}>
                  <Search size={15} /> Search
                </button>
              )}
            </div>
          </div>
        </div>
      </form>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 text-xs text-(--text-secondary) @[640px]/history:px-4">
        <label className="flex items-center gap-2">
          <span className="hidden @[440px]/history:inline">Per page</span>
          <select
            id="history-limit"
            aria-label="Per page"
            className="nx-input h-8 py-1 pl-2 tabular-nums"
            value={limit}
            onChange={event => {
              const size = Number(event.target.value);
              setLimit(size);
              if (result || pending) void search(undefined, [], size);
            }}
          >
            {[10, 20, 50, 100].map(size => <option key={size}>{size}</option>)}
          </select>
        </label>
        {(filters.from || filters.to) && (
          <button type="button" className="rounded px-1.5 py-1 text-(--accent) hover:bg-(--accent-soft)" onClick={() => update({ from: '', to: '' })}>
            Clear dates
          </button>
        )}
        <div role="group" aria-label="History pages" className="ml-auto flex items-center gap-1 whitespace-nowrap">
          <span aria-live="polite" className="mr-2 hidden tabular-nums @[480px]/history:inline">
            {page && `${count} ${count === 1 ? 'message' : 'messages'}`}
          </span>
          <button
            type="button"
            className="nx-icon"
            aria-label="Previous page"
            title="Previous page"
            disabled={pending || !previous.length}
            onClick={() => void search(previous.at(-1), previous.slice(0, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="px-1 font-medium tabular-nums text-(--text-primary)">Page {previous.length + 1}</span>
          <button
            type="button"
            className="nx-icon"
            aria-label="Next page"
            title="Next page"
            disabled={pending || !page?.next || !page.start}
            onClick={next}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      {error && <p role="alert" className="shrink-0 border-b px-4 py-2 text-xs wrap-anywhere text-(--danger)">{error}</p>}
      {pending && (
        <p role="status" className="flex shrink-0 items-center gap-2 border-b px-4 py-2 text-xs text-(--text-secondary)">
          <LoaderCircle size={14} className="motion-safe:animate-spin" /> Searching saved messages…
        </p>
      )}
      {status === 'cancelled' && <p role="status" className="shrink-0 border-b px-4 py-2 text-xs text-(--text-secondary)">Search cancelled.</p>}
      {!!page?.skipped && <p role="status" className="shrink-0 border-b px-4 py-2 text-xs text-(--warning)">Skipped {page.skipped} unreadable records.</p>}
      <div ref={results} aria-busy={pending} className="@container/feed min-h-40 flex-1 overflow-auto">
        {messages.map(message => <MessageCard key={message.id} message={message} showDate />)}
        {!count && !pending && !error && (
          <EmptyMessages icon={page ? SearchX : History} title={page ? 'No matching messages' : 'Search saved messages'}>
            <p>
              {!brokers.length ? 'Save a broker before searching its history.' : page
                ? 'Check the exact topic or widen the time range.'
                : 'Choose a broker and enter a topic. Leave either date blank for an open time range.'}
            </p>
          </EmptyMessages>
        )}
      </div>
    </section>
  );
}
