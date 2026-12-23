import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, Braces, CheckCircle2, ChevronDown, Send } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { Notice } from '../hooks/useConfig';
import { formatJson } from '../lib/jsonFormat';
import { isValidPublishTopic, publishTopics, scrollToTopic, TOPIC_ROW_HEIGHT, topicWindow } from '../lib/topics';
import { cn } from '../lib/utils';
import { IconButton } from './IconButton';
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
        className="nx-input h-9 w-full min-w-0 truncate py-0 font-mono"
        title={target.existing}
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
        className="nx-input flex h-9 w-full min-w-0 items-center justify-between gap-2 font-mono"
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
  const messageInput = useRef<HTMLTextAreaElement>(null);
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

  function formatDraft() {
    const formatted = formatJson(payload);
    if (formatted === null) {
      setFeedback({ type: 'error', message: 'Could not format this payload as JSON. The draft is unchanged.' });
      return;
    }
    setFeedback(null);
    setPayload(formatted);
    messageInput.current?.focus();
  }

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
    <div className="@container/publish h-full min-w-0">
      <div className="flex h-full min-h-0 flex-col overflow-auto @[760px]/publish:flex-row">
        <form
          aria-labelledby="publish-heading"
          onSubmit={submit}
          onChange={() => setFeedback(null)}
          className="@container/composer flex min-h-[368px] min-w-0 shrink-0 flex-col border-b bg-(--bg-secondary) @[760px]/publish:order-last @[760px]/publish:h-full @[760px]/publish:min-h-0 @[760px]/publish:w-[40%] @[760px]/publish:min-w-[340px] @[760px]/publish:border-b-0 @[760px]/publish:border-l"
        >
          <h2 id="publish-heading" className="flex h-[49px] shrink-0 items-center gap-2 border-b px-3 text-sm font-semibold @[380px]/composer:px-4">
            <Send size={15} className="text-(--accent)" /> Publish message
          </h2>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 @[380px]/composer:gap-4 @[380px]/composer:p-4">
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-[13px] font-medium" htmlFor="publish-topic">Topic</label>
                <div role="group" aria-label="Topic source" className="flex rounded-lg bg-(--bg-tertiary) p-0.5">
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
                  className="nx-input h-9 w-full min-w-0 font-mono"
                  aria-invalid={!!topic && !valid}
                  aria-describedby={topic && !valid ? 'publish-topic-error' : undefined}
                  placeholder="devices/device-1/command"
                  value={draft}
                  onChange={event => onTarget({ ...target, draft: event.target.value })}
                  spellCheck={false}
                />
              ) : (
                <ExistingTopic target={target} onTarget={onTarget} options={options} />
              )}
              {topic && !valid && <p id="publish-topic-error" role="alert" className="mt-1.5 text-xs text-(--danger)">Enter a valid topic without + or #.</p>}
            </div>
            <div className="flex min-h-32 min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <label className="mr-auto text-[13px] font-medium" htmlFor="publish-message">Message payload</label>
                <span id="publish-size" className="font-mono text-xs tabular-nums text-(--text-secondary)">{bytes} bytes</span>
                <IconButton icon={Braces} label="Format JSON" title="Format JSON (Alt+Shift+F)" aria-keyshortcuts="Alt+Shift+F"
                  disabled={!payload.trim()} onClick={formatDraft} />
              </div>
              <textarea
                ref={messageInput}
                id="publish-message"
                aria-describedby="publish-size"
                className="nx-input nx-code min-h-24 w-full min-w-0 flex-1 resize-none leading-[22px]"
                spellCheck={false}
                value={payload}
                onKeyDown={event => {
                  if (event.altKey && event.shiftKey && event.code === 'KeyF') {
                    event.preventDefault();
                    formatDraft();
                  }
                }}
                onChange={event => setPayload(event.target.value)}
                placeholder="Enter message payload"
              />
            </div>
            {!connected && <p className="text-xs text-(--text-secondary)">Connect to a broker to publish.</p>}
            {feedback && (
              <p role="status" className={cn('flex gap-2 text-xs leading-5 wrap-anywhere',
                feedback.type === 'error' ? 'text-(--danger)' : 'text-(--success)')}>
                {feedback.type === 'error' ? <AlertCircle size={15} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}
                {feedback.message}
              </p>
            )}
            <div className="grid grid-cols-1 items-center gap-2 @[330px]/composer:grid-cols-[minmax(0,1fr)_auto]">
              <select
                aria-label="Publish QoS"
                className="nx-input h-9 w-full min-w-0 py-0 pl-2 text-xs"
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
