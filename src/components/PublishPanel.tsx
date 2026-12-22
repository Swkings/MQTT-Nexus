import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, Send } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { Notice } from '../hooks/useConfig';
import { isValidPublishTopic, publishTopics, scrollToTopic, TOPIC_ROW_HEIGHT, topicWindow } from '../lib/topics';
import { cn } from '../lib/utils';
import { TopicView } from './TopicView';

export interface PublishTarget {
  custom: boolean;
  draft: string;
  existing: string;
}

interface PublishProps {
  session: BrokerSession;
  visible: boolean;
  target: PublishTarget;
  onTarget: (target: PublishTarget) => void;
}

const OPTION_HEIGHT = TOPIC_ROW_HEIGHT * 5;

// Keep the committed destination visible while searching. Typing, scrolling
// and newly discovered topics must never change where Publish will send.
function TopicOptions({ id, options, value, onClose }: {
  id: string;
  options: string[];
  value: string;
  onClose: (topic?: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(value);
  const [scrollTop, setScrollTop] = useState(0);
  const matches = useMemo(() => {
    const term = query.toLowerCase();
    return term ? options.filter(topic => topic.toLowerCase().includes(term)) : options;
  }, [options, query]);
  const index = useMemo(() => Math.max(0, matches.indexOf(cursor)), [matches, cursor]);
  const { start, end } = topicWindow(matches.length, scrollTop, OPTION_HEIGHT);

  useLayoutEffect(() => {
    const element = list.current!;
    element.scrollTop = scrollToTopic(index, element.scrollTop, OPTION_HEIGHT);
    setScrollTop(element.scrollTop);
  }, [index, query]);

  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'Escape': onClose(); break;
      case 'Enter': if (matches[index]) onClose(matches[index]); break;
      case 'ArrowUp': if (index > 0) setCursor(matches[index - 1]); break;
      case 'ArrowDown': if (index + 1 < matches.length) setCursor(matches[index + 1]); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-(--border-strong) bg-(--bg-primary) p-1.5 shadow-lg" onKeyDown={navigate}>
      <input
        type="search"
        role="combobox"
        aria-label="Search existing topics"
        aria-controls={id}
        aria-expanded="true"
        aria-autocomplete="list"
        aria-activedescendant={index >= start && index < end ? `${id}-${index}` : undefined}
        placeholder="Search existing topics"
        className="nx-input w-full"
        autoFocus
        value={query}
        onChange={event => { setQuery(event.target.value); setCursor(''); }}
      />
      <ul
        id={id}
        role="listbox"
        aria-label="Existing topics"
        ref={list}
        className="relative mt-1 overflow-y-auto"
        style={{ maxHeight: OPTION_HEIGHT }}
        onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
      >
        <li role="presentation" style={{ height: matches.length * TOPIC_ROW_HEIGHT }} />
        {matches.slice(start, end).map((topic, offset) => {
          const row = start + offset;
          return (
            <li
              key={topic}
              id={`${id}-${row}`}
              role="option"
              aria-selected={row === index}
              aria-posinset={row + 1}
              aria-setsize={matches.length}
              title={topic}
              className="absolute inset-x-0 cursor-pointer truncate rounded-md px-2 py-2 font-mono text-[13px] whitespace-pre hover:bg-(--bg-tertiary) aria-selected:bg-(--accent-soft) aria-selected:text-(--accent)"
              style={{ top: row * TOPIC_ROW_HEIGHT, height: TOPIC_ROW_HEIGHT }}
              onMouseDown={event => event.preventDefault()}
              onClick={() => onClose(topic)}
            >{topic}</li>
          );
        })}
      </ul>
      {!matches.length && <p className="p-2 text-xs text-(--text-secondary)">No matching topics</p>}
    </div>
  );
}

const ExistingTopic = memo(function ExistingTopic({ target, onTarget, options }: Pick<PublishProps, 'target' | 'onTarget'> & { options: string[] }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  if (options.length <= 100) {
    return (
      <select
        id="publish-topic"
        className="nx-input w-full font-mono"
        value={target.existing}
        onChange={event => onTarget({ ...target, existing: event.target.value })}
      >
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    );
  }
  return (
    <div className="relative" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button
        id="publish-topic"
        type="button"
        ref={trigger}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        title={target.existing}
        className="nx-input flex w-full items-center justify-between gap-2 font-mono"
        onClick={() => setOpen(!open)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="truncate whitespace-pre">{target.existing}</span>
        <ChevronDown size={15} className="shrink-0" />
      </button>
      {open && (
        <TopicOptions id={id} options={options} value={target.existing} onClose={topic => {
          if (topic) onTarget({ ...target, existing: topic });
          setOpen(false);
          trigger.current?.focus();
        }} />
      )}
    </div>
  );
});

export function PublishPanel({ session, visible, target, onTarget }: PublishProps) {
  const { connected, messages, topicNames, subscriptions, active, clearMessages, publishMessage } = session;
  const { custom, draft, existing } = target;
  const [payload, setPayload] = useState('{\n  "message": "Hello MQTT"\n}');
  const [qos, setQos] = useState<0 | 1 | 2>(0);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<Notice | null>(null);

  const available = useMemo(() => visible ? publishTopics(topicNames, active?.favoriteTopics ?? [], subscriptions) : [],
    [visible, topicNames, active?.favoriteTopics, subscriptions]);
  const options = useMemo(() => existing && isValidPublishTopic(existing) && !available.includes(existing)
    ? [existing, ...available] : available, [available, existing]);
  const bytes = useMemo(() => new TextEncoder().encode(payload).length, [payload]);
  useEffect(() => setFeedback(null), [target]);

  if (!visible) return null;
  const topic = custom ? draft : existing;
  const valid = isValidPublishTopic(topic);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !connected || sending) return;
    setFeedback(null);
    setSending(true);
    try {
      await publishMessage(topic, payload, qos);
      setFeedback({
        type: 'success',
        message: qos === 0 ? `Sent to ${topic}. QoS 0 has no acknowledgement.` : `Broker acknowledged the message on ${topic}.`,
      });
    } catch (error) {
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'Failed to publish message.' });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="@container/publish h-full">
      <div className="flex h-full min-h-0 flex-col overflow-auto @[760px]/publish:flex-row">
        <form
          onSubmit={submit}
          onChange={() => setFeedback(null)}
          className="flex min-h-[368px] shrink-0 flex-col border-b bg-(--bg-secondary) @[760px]/publish:order-last @[760px]/publish:h-full @[760px]/publish:min-h-0 @[760px]/publish:w-[40%] @[760px]/publish:min-w-[340px] @[760px]/publish:border-b-0 @[760px]/publish:border-l"
        >
          <h2 className="flex h-[49px] shrink-0 items-center gap-2 border-b px-4 text-sm font-semibold">
            <Send size={15} className="text-(--accent)" /> Publish message
          </h2>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="text-[13px] font-medium" htmlFor="publish-topic">Topic</label>
                <div className="flex rounded-lg bg-(--bg-tertiary) p-0.5">
                  {['Existing', 'Custom'].map((name, index) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => onTarget({ ...target, custom: index === 1, existing: existing || options[0] || '' })}
                      disabled={index === 0 && !options.length}
                      aria-pressed={custom === (index === 1)}
                      className="rounded-md px-2.5 py-1 text-xs font-medium text-(--text-secondary) aria-pressed:bg-(--input) aria-pressed:text-(--text-primary) aria-pressed:shadow-xs disabled:opacity-50"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
              {custom ? (
                <input
                  id="publish-topic"
                  className="nx-input w-full font-mono"
                  placeholder="devices/device-1/command"
                  value={draft}
                  onChange={event => onTarget({ ...target, draft: event.target.value })}
                  spellCheck={false}
                />
              ) : (
                <ExistingTopic target={target} onTarget={onTarget} options={options} />
              )}
              {topic && !valid && <p role="alert" className="mt-1.5 text-xs text-(--danger)">Enter a valid topic without + or #.</p>}
            </div>
            <label className="flex min-h-32 flex-1 flex-col gap-2 text-[13px] font-medium" htmlFor="publish-message">
              <span className="flex items-center justify-between">
                Message payload
                <span className="font-mono text-[11px] text-(--text-secondary)">{bytes} bytes</span>
              </span>
              <textarea
                id="publish-message"
                className="nx-input min-h-24 flex-1 resize-none font-mono font-normal leading-6"
                spellCheck={false}
                value={payload}
                onChange={event => setPayload(event.target.value)}
                placeholder="Enter message payload"
              />
            </label>
            {!connected && <p className="text-xs text-(--text-secondary)">Connect to a broker to publish.</p>}
            {feedback && (
              <p role="status" className={cn('flex gap-2 text-xs leading-5 wrap-anywhere',
                feedback.type === 'error' ? 'text-(--danger)' : 'text-(--success)')}>
                {feedback.type === 'error' ? <AlertCircle size={15} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}
                {feedback.message}
              </p>
            )}
            <div className="flex items-center gap-2">
              <select
                aria-label="Publish QoS"
                className="nx-input h-9 min-w-0 flex-1 py-0 text-xs"
                value={qos}
                onChange={event => setQos(Number(event.target.value) as 0 | 1 | 2)}
              >
                <option value={0}>QoS 0 · At most once</option>
                <option value={1}>QoS 1 · At least once</option>
                <option value={2}>QoS 2 · Exactly once</option>
              </select>
              <button type="submit" className="nx-primary" disabled={!connected || !valid || sending}>
                <Send size={15} /> {sending ? 'Publishing…' : 'Publish'}
              </button>
            </div>
          </div>
        </form>
        <section className="min-h-[315px] min-w-0 flex-1 @[760px]/publish:min-h-0" aria-label="Message preview">
          <TopicView topic={valid ? topic : null} messages={messages} onClear={clearMessages} />
        </section>
      </div>
    </div>
  );
}
