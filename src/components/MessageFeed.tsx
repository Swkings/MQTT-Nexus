import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Inbox, Pause, Play, SearchX } from 'lucide-react';
import type { MqttMessage } from '../hooks/useMqtt';
import { filterMessages } from '../lib/messages';
import { cn } from '../lib/utils';
import { MessageCard } from './MessageCard';
import { SearchField } from './SearchField';

interface MessageFeedProps {
  messages: MqttMessage[];
  history?: boolean;
  onSelectTopic?: (topic: string) => void;
  actions: ReactNode;
}

const PAGE_SIZE = 100;

export function MessageFeed({ messages, history, onSelectTopic, actions }: MessageFeedProps) {
  const [search, setSearch] = useState('');
  const [oldestFirst, setOldestFirst] = useState(false);
  const [paused, setPaused] = useState<MqttMessage[] | null>(null);
  const [hovered, setHovered] = useState<MqttMessage[] | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const snapshot = messages.length ? paused ?? hovered ?? messages : messages;
  const filtered = useMemo(() => filterMessages(snapshot, search, oldestFirst), [snapshot, search, oldestFirst]);
  const pauseLabel = paused ? 'Resume' : 'Pause';
  useEffect(() => {
    if (!messages.length) {
      setPaused(null);
      setHovered(null);
      setLimit(PAGE_SIZE);
    }
  }, [messages.length]);

  return (
    <section className="@container/feed flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-(--border-primary) px-3 py-2">
        <h2 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-(--text-primary)">
          {history ? 'Recent' : 'All topics'}
          <span className="nx-count">{filtered.length}</span>
        </h2>
        <div className="order-last mt-1 w-full @[680px]/feed:order-none @[680px]/feed:mt-0 @[680px]/feed:w-[44%]">
          <div className="-mx-3 @[680px]/feed:mx-0">
            <SearchField
              label="Search topic, payload or time"
              value={search}
              onChange={value => { setSearch(value); setLimit(PAGE_SIZE); }}
            />
          </div>
        </div>
        {(paused || hovered) && (
          <span className="text-xs font-medium text-(--accent)">{paused ? 'Paused' : 'On hold'}</span>
        )}
        <button
          type="button"
          disabled={!messages.length}
          onClick={() => setPaused(paused ? null : snapshot)}
          className={cn('nx-icon', paused && 'bg-(--accent-soft) text-(--accent)')}
          title={`${pauseLabel} ${history ? 'recent message' : 'message'} updates`}
          aria-pressed={!!paused}
        >
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
        <button
          type="button"
          className="nx-icon"
          title={oldestFirst ? 'Sort newest first' : 'Sort oldest first'}
          onClick={() => setOldestFirst(!oldestFirst)}
        >
          {oldestFirst ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
        </button>
        {actions}
      </div>
      <div
        className="custom-scrollbar flex-1 overflow-y-auto"
        onPointerEnter={event => {
          // Keep history still while inspecting rows. Live charts and latest data keep updating.
          if (history && event.pointerType === 'mouse' && !paused && messages.length) setHovered(messages);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {filtered.slice(0, limit).map(message => (
          <MessageCard key={message.id} message={message} onSelectTopic={onSelectTopic} />
        ))}
        {filtered.length > limit && (
          <div className="p-3 text-center">
            <button type="button" className="nx-button" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
            </button>
          </div>
        )}
        {!filtered.length && (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[13px] text-(--text-secondary)">
            {search ? <SearchX size={24} /> : <Inbox size={24} />}
            <h3 className="font-medium text-(--text-primary)">{search ? 'No matching messages' : 'No messages yet'}</h3>
            {search ? (
              <button type="button" className="text-(--accent)" onClick={() => setSearch('')}>Clear search</button>
            ) : (
              <p>{history ? 'New messages will appear here.' : 'Subscribe to a topic or publish a message to see it here.'}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
