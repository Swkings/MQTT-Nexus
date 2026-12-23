import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, History, LoaderCircle, Search, SearchX, X } from 'lucide-react';
import { refreshSeconds, useHistory } from '../hooks/useHistory';
import { historyTimeline } from '../lib/historyTimeline';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { HistoryPicker } from './HistoryPicker';
import { fieldClass, labelClass } from './LibraryFields';
import { EmptyMessages, MessageCard } from './MessageCard';

export interface HistoryTarget {
  brokerId: string;
  topic: string;
}

interface HistoryViewProps {
  brokers: BrokerConfig[];
  target: HistoryTarget;
  onTarget: (next: HistoryTarget) => void;
  liveTopics?: string[];
  visible: boolean;
}

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function HistoryView({ brokers, target, onTarget, liveTopics, visible }: HistoryViewProps) {
  const { brokerId, topic } = target;
  return (
    <section className="@container/history flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-(--bg-primary)" aria-label="Message history">
      <header className="grid shrink-0 grid-cols-1 gap-3 bg-(--bg-secondary) p-3 @[460px]/history:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @[640px]/history:px-4">
        <HistoryPicker kind="broker" brokers={brokers} value={brokerId}
          onChange={id => onTarget({ brokerId: id, topic: '' })} />
        <HistoryPicker kind="topic" key={brokerId} brokerId={brokerId} liveTopics={liveTopics} value={topic}
          onChange={name => onTarget({ brokerId, topic: name })} />
      </header>
      {brokerId && topic ? (
        <HistoryResults brokerId={brokerId} topic={topic} visible={visible} />
      ) : (
        <div className="min-h-40 flex-1 border-t">
          <EmptyMessages icon={History} title={brokers.length ? 'Select a topic' : 'No saved brokers'}>
            <p>{brokers.length ? 'Choose a stored topic or enter its full name and press Enter.' : 'Add a broker to browse saved messages.'}</p>
          </EmptyMessages>
        </div>
      )}
    </section>
  );
}

function HistoryResults({ brokerId, topic, visible }: HistoryTarget & { visible: boolean }) {
  const {
    result, viewport, content, pending, status, error, paused, dates, updateDates, ascending, setAscending, limit, setLimit,
    onExpand, autoRefresh, toggleRefresh, search, submit, stop,
  } = useHistory(brokerId, topic, visible);
  const [showDates, setShowDates] = useState(false);
  const { page, previous = [], updates } = result ?? {};
  const hasDates = !!(dates.from || dates.to);
  const sortLabel = ascending ? 'Sort newest first' : 'Sort oldest first';
  const messages = useMemo(() => result ? historyTimeline(result, ascending) : [], [result, ascending]);
  const count = messages.filter(Boolean).length;
  const skipped = (page?.skipped ?? 0) + (updates?.skipped ?? 0);
  const loading = status === 'loading';

  function next() {
    if (!page?.next || !page.start) return;
    void search({ cursor: page.next, previous: [...previous, page.start] });
  }

  return (
    <>
      <form
        aria-label="Search saved messages"
        className="grid shrink-0 grid-cols-1 items-end gap-3 border-b bg-(--bg-secondary) px-3 pb-3 @[630px]/history:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @[640px]/history:px-4"
        onSubmit={event => { event.preventDefault(); void submit(); }}
      >
        {(['from', 'to'] as const).map(field => (
          <label key={field} className={cn(labelClass, !showDates && 'hidden @[630px]/history:block')} title={localZone}>
            {field === 'from' ? 'From (local time)' : 'To (inclusive)'}
            <input
              id={`history-${field}`}
              type="datetime-local"
              step="1"
              className={fieldClass + ' h-9 px-2 py-0 tabular-nums'}
              value={dates[field]}
              onChange={event => updateDates({ [field]: event.target.value })}
            />
          </label>
        ))}
        <div className="flex items-center gap-2">
          <button type="button" className={cn('nx-button flex-1 @[630px]/history:hidden', hasDates && 'text-(--accent)')}
            aria-controls="history-from history-to" aria-expanded={showDates} onClick={() => setShowDates(!showDates)}>
            <CalendarDays size={15} /> Date range
          </button>
          {hasDates && (
            <button type="button" className="nx-icon" aria-label="Clear dates" title="Clear dates"
              onClick={() => updateDates({ from: '', to: '' })}>
              <X size={15} />
            </button>
          )}
          {loading ? (
            <button type="button" className="nx-button flex-1" onClick={event => { event.preventDefault(); stop(); }}>
              <X size={15} /> Cancel
            </button>
          ) : (
            <button type="submit" className="nx-primary flex-1">
              <Search size={15} /> Search
            </button>
          )}
        </div>
      </form>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-3 py-2 text-xs text-(--text-secondary) @[640px]/history:px-4">
        <button id="history-auto-refresh" type="button" role="switch" aria-checked={autoRefresh}
          aria-label="Auto-refresh" title={`Check for new messages every ${refreshSeconds} seconds`}
          onClick={toggleRefresh} className="flex h-8 shrink-0 items-center gap-2 rounded text-xs font-medium">
          <span className={cn('flex h-[18px] w-8 items-center rounded-full p-0.5 transition-colors',
            autoRefresh ? 'bg-(--action)' : 'bg-(--border-strong)')}>
            <span className={cn('size-3.5 rounded-full shadow-sm transition-transform',
              autoRefresh ? 'translate-x-3.5 bg-(--action-text)' : 'bg-(--bg-primary)')} />
          </span>
          <span className={autoRefresh ? 'text-(--accent)' : 'text-(--text-primary)'}>Auto-refresh</span>
          {autoRefresh && <span className="nx-count">{paused ? 'Paused' : `${refreshSeconds}s`}</span>}
        </button>
        <button id="history-order" className="nx-icon w-auto gap-1.5 px-1.5 text-xs" type="button"
          aria-label={sortLabel} title={sortLabel} onClick={() => setAscending(!ascending)}>
          {ascending ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
          <span>{ascending ? 'Oldest' : 'Newest'}<span className="hidden @[400px]/history:inline"> first</span></span>
        </button>
        <div className="ml-auto flex w-full items-center justify-between gap-2 @[500px]/history:w-auto">
          {page && <span className="nx-count hidden @[720px]/history:inline" title="Displayed messages">{count} {count === 1 ? 'message' : 'messages'}</span>}
          <label className="flex items-center gap-2">
            <span className="@[500px]/history:hidden @[600px]/history:inline">Per page</span>
            <select id="history-limit" aria-label="Per page" className="nx-input h-8 py-0 pl-2 tabular-nums"
              value={limit} onChange={event => setLimit(Number(event.target.value))}>
              {[10, 20, 50, 100].map(size => <option key={size}>{size}</option>)}
            </select>
          </label>
          <div role="group" aria-label="History pages" className="flex items-center gap-1 border-l pl-1 @[400px]/history:pl-2">
            <button type="button" className="nx-icon" aria-label="Previous page" title="Previous page"
              disabled={loading || !previous.length}
              onClick={() => void search({ cursor: previous.at(-1), previous: previous.slice(0, -1) })}>
              <ChevronLeft size={16} />
            </button>
            <span className="font-medium tabular-nums text-(--text-primary)"><span className="max-[359px]:sr-only">Page </span>{previous.length + 1}</span>
            <button type="button" className="nx-icon" aria-label="Next page" title="Next page"
              disabled={loading || !page?.next || !page.start} onClick={next}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="shrink-0 border-b px-4 py-2 text-xs wrap-anywhere text-(--danger)">{error}</p>}
      {loading && !page && (
        <p role="status" className="flex shrink-0 items-center gap-2 border-b px-4 py-2 text-xs text-(--text-secondary)">
          <LoaderCircle size={14} className="motion-safe:animate-spin" /> Searching saved messages…
        </p>
      )}
      {status === 'cancelled' && <p role="status" className="shrink-0 border-b px-4 py-2 text-xs text-(--text-secondary)">Search cancelled.</p>}
      {!!skipped && <p role="status" className="shrink-0 border-b px-4 py-2 text-xs text-(--warning)">Skipped {skipped} unreadable records.</p>}
      <div ref={viewport} aria-busy={pending} className="@container/feed min-h-40 flex-1 overflow-auto [overflow-anchor:none] [scrollbar-gutter:stable]">
        <div key={page?.snapshot} ref={content}>
          {messages.map((message, index) => message
            ? <MessageCard key={message.id} message={message} onExpand={onExpand} showDate />
            : <div key={index} className="flex items-center justify-center gap-2 border-b bg-(--bg-secondary) py-1 text-xs text-(--text-secondary)">
                More messages on disk
                <button type="button" className="nx-icon w-auto px-2 text-xs text-(--accent)"
                  onClick={() => ascending ? setAscending(false) : void search()}>
                  Browse latest
                </button>
              </div>)}
        </div>
        {!count && !loading && !error && status !== 'cancelled' && (
          <EmptyMessages icon={SearchX} title={page ? 'No matching messages' : 'Search saved messages'}>
            <p>{page ? 'Try a wider time range.' : 'Leave either date blank for an open time range.'}</p>
          </EmptyMessages>
        )}
      </div>
    </>
  );
}
