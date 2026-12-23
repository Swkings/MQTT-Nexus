import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { Code2, List, Inbox, Maximize2, Minimize2, Network, Trash2, X } from 'lucide-react';
import type { MqttMessage } from '../hooks/useMqtt';
import { parsePayload, type Field } from '../lib/messages';
import { cn } from '../lib/utils';
import { DiffViewer } from './DiffViewer';
import { EmptyMessages, MessageMeta } from './MessageCard';
import { MessageFeed } from './MessageFeed';

const ChartPanel = lazy(() => import('./ChartPanel').then(module => ({ default: module.ChartPanel })));
const CodeGenModal = lazy(() => import('./CodeGenModal').then(module => ({ default: module.CodeGenModal })));

interface TopicViewProps {
  topic: string | null;
  messages: MqttMessage[];
  onClear: () => void;
  onShowTopics?: () => void;
}

export function TopicView({ topic, messages, onClear, onShowTopics }: TopicViewProps) {
  const [fullScreen, setFullScreen] = useState(false);
  const topicMessages = useMemo(() => messages.filter(message => message.topic === topic), [topic, messages]);

  if (!topic) {
    return (
      <EmptyMessages icon={Network} title="Select a topic">
        <p>Choose a subscribed topic in the tree for live messages. Open History to browse saved messages.</p>
        {onShowTopics && (
          <button type="button" className="nx-button mt-2" onClick={onShowTopics}>
            Open topic tree
          </button>
        )}
      </EmptyMessages>
    );
  }

  const actions = (
    <>
      <button
        type="button"
        className="nx-icon"
        title={fullScreen ? 'Exit full screen' : 'Full screen'}
        aria-pressed={fullScreen}
        onClick={() => setFullScreen(!fullScreen)}
      >
        {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
      <button
        type="button"
        className="nx-icon hover:text-(--danger)"
        title="Clear all messages"
        disabled={!messages.length}
        onClick={onClear}
      >
        <Trash2 size={16} />
      </button>
    </>
  );

  return (
    <section
      aria-label="Messages"
      className={cn('min-h-0 min-w-0 bg-(--bg-primary)', fullScreen ? 'fixed inset-0 z-50' : 'h-full')}
      onKeyDown={event => {
        if (event.key === 'Escape' && fullScreen && !event.defaultPrevented) setFullScreen(false);
      }}
    >
      <TopicDetails key={topic} topic={topic} messages={topicMessages} actions={actions} />
    </section>
  );
}

interface TopicDetailsProps {
  topic: string;
  messages: MqttMessage[];
  actions: React.ReactNode;
}

function TopicDetails({ topic, messages, actions }: TopicDetailsProps) {
  const [history, setHistory] = useState(false);
  const [charts, setCharts] = useState<Field[]>([]);
  const [codeSample, setCodeSample] = useState<object | null>(null);
  const latest = messages[0];
  const payload = useMemo(() => latest && parsePayload(latest.payload), [latest]);
  const sample = payload?.value;

  const toggleChart = useCallback((field: Field) => {
    setCharts(current => current.some(item => item.path === field.path)
      ? current.filter(item => item.path !== field.path) : [...current, field]);
  }, []);

  return (
    <div className="@container/topic flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        <h2 className="mr-1 flex min-w-0 flex-1 items-center gap-2 font-mono text-sm font-semibold">
          <span className="truncate" title={topic}>{topic}</span>
          <span className="nx-count">{messages.length}</span>
        </h2>
        <button
          type="button"
          className="nx-icon"
          title="Generate code structure from JSON"
          disabled={!sample || typeof sample !== 'object'}
          onClick={() => { if (sample && typeof sample === 'object') setCodeSample(sample); }}
        >
          <Code2 size={16} />
        </button>
        <button
          type="button"
          title="Toggle recent messages"
          className={cn('nx-icon @[460px]/topic:w-auto @[460px]/topic:px-2', history && 'bg-(--accent-soft) text-(--accent)')}
          aria-pressed={history}
          onClick={() => setHistory(!history)}
        >
          <List size={16} />
          <span className="hidden @[460px]/topic:inline">Recent</span>
        </button>
        {actions}
      </header>

      <div className="flex min-h-0 flex-1">
        <div className={cn('@container/latest flex min-w-0 flex-1 flex-col', history && 'hidden @[740px]/topic:flex')}>
          {latest && payload ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 px-3 py-2">
                <h3 className="text-[13px] font-medium">Latest message</h3>
                <MessageMeta message={latest} />
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 pb-3 @[840px]/latest:flex-row">
                <DiffViewer payload={payload} previousPayload={latest.previousPayload} charts={charts} toggleChart={toggleChart} />
                {charts.length > 0 && (
                  <aside className="h-[min(42%,13rem)] shrink-0 overflow-hidden rounded-lg border @[840px]/latest:h-full @[840px]/latest:w-[36%]">
                    <Suspense fallback={<p className="p-3 text-xs">Loading charts…</p>}>
                      <ChartPanel messages={messages} charts={charts} toggleChart={toggleChart} onClose={() => setCharts([])} />
                    </Suspense>
                  </aside>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-(--text-secondary)">
              <Inbox size={24} />
              No live messages for this topic
            </div>
          )}
        </div>
        {history && <HistoryPane messages={messages} onClose={() => setHistory(false)} />}
      </div>

      {codeSample && (
        <Suspense fallback={<span className="p-3 text-xs" role="status">Loading code generator…</span>}>
          <CodeGenModal isOpen onClose={() => setCodeSample(null)} json={codeSample} topicName={topic} />
        </Suspense>
      )}
    </div>
  );
}

function HistoryPane({ messages, onClose }: { messages: MqttMessage[]; onClose: () => void }) {
  const pane = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(360);

  function resize(next: number) {
    const parent = pane.current?.parentElement;
    if (parent) setWidth(Math.max(300, Math.min(parent.clientWidth / 2, next)));
  }

  return (
    <aside
      ref={pane}
      className="relative w-full shrink-0 @[740px]/topic:max-w-1/2 @[740px]/topic:border-l @[740px]/topic:w-(--history-width)"
      style={{ '--history-width': `${width}px` } as React.CSSProperties}
    >
      <div
        role="separator"
        aria-label="Resize recent messages"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={300}
        aria-valuemax={Math.max(width, (pane.current?.parentElement?.clientWidth ?? 0) / 2)}
        tabIndex={0}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none hover:bg-(--accent-soft) @[740px]/topic:block"
        onPointerDown={event => {
          if (event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (pane.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
            resize(pane.current.getBoundingClientRect().right - event.clientX);
          }
        }}
        onKeyDown={event => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            resize(width + (event.key === 'ArrowLeft' ? 20 : -20));
          }
        }}
      />
      <MessageFeed
        messages={messages}
        actions={<button type="button" className="nx-icon" title="Close recent messages" onClick={onClose}><X size={16} /></button>}
      />
    </aside>
  );
}
