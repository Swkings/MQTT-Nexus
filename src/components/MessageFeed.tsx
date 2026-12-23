import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Inbox, Pause, Play, SearchX } from 'lucide-react';
import type { MqttMessage } from '../hooks/useMqtt';
import { filterMessages } from '../lib/messages';
import { IconButton } from './IconButton';
import { EmptyMessages, MessageCard } from './MessageCard';
import { SearchField } from './SearchField';

interface MessageFeedProps {
  messages: MqttMessage[];
  actions: ReactNode;
}

const PAGE_SIZE = 100;

export function MessageFeed({ messages, actions }: MessageFeedProps) {
  const [search, setSearch] = useState('');
  const [oldestFirst, setOldestFirst] = useState(false);
  const [paused, setPaused] = useState<MqttMessage[] | null>(null);
  const [hovered, setHovered] = useState<MqttMessage[] | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const snapshot = messages.length ? paused ?? hovered ?? messages : messages;
  const filtered = useMemo(() => filterMessages(snapshot, search, oldestFirst), [snapshot, search, oldestFirst]);
  const pauseLabel = `${paused ? 'Resume' : 'Pause'} recent message updates`;
  const sortLabel = oldestFirst ? 'Sort newest first' : 'Sort oldest first';
  useEffect(() => {
    if (!messages.length) {
      setPaused(null);
      setHovered(null);
      setLimit(PAGE_SIZE);
    }
  }, [messages.length]);

  return (
    <section className="@container/feed flex h-full min-h-0 min-w-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-2 border-b border-(--border-primary) px-3 py-2">
        <h2 className="mr-auto flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-(--text-primary)">
          Recent
          <span className="nx-count">{filtered.length}</span>
        </h2>
        <div className="order-last w-full @[680px]/feed:order-none @[680px]/feed:w-[44%] @[680px]/feed:max-w-md">
          <div className="-mx-3 @[680px]/feed:mx-0">
            <SearchField
              label="Search topic, payload or time"
              value={search}
              onChange={value => { setSearch(value); setLimit(PAGE_SIZE); }}
            />
          </div>
        </div>
        {(paused || hovered) && (
          <span className="mr-1 text-xs font-medium whitespace-nowrap text-(--accent)">{paused ? 'Paused' : 'On hold'}</span>
        )}
        <IconButton icon={paused ? Play : Pause} label={pauseLabel} aria-pressed={!!paused}
          className="aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent)"
          disabled={!messages.length} onClick={() => setPaused(paused ? null : snapshot)} />
        <IconButton icon={oldestFirst ? ArrowUp : ArrowDown} label={sortLabel}
          onClick={() => setOldestFirst(!oldestFirst)} />
        {actions}
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onPointerEnter={event => {
          // Keep recent rows still while inspecting them. Live charts and latest data keep updating.
          if (event.pointerType === 'mouse' && !paused && messages.length) setHovered(messages);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {filtered.slice(0, limit).map(message => (
          <MessageCard key={message.id} message={message} />
        ))}
        {filtered.length > limit && (
          <div className="p-3 text-center">
            <button type="button" className="nx-button" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Show {Math.min(PAGE_SIZE, filtered.length - limit)} more
            </button>
          </div>
        )}
        {!filtered.length && (
          <EmptyMessages icon={search ? SearchX : Inbox} title={search ? 'No matching messages' : 'No messages yet'}>
            {search ? (
              <button type="button" className="nx-button mt-1 h-8" onClick={() => setSearch('')}>Clear search</button>
            ) : (
              <p>New messages will appear here.</p>
            )}
          </EmptyMessages>
        )}
      </div>
    </section>
  );
}
