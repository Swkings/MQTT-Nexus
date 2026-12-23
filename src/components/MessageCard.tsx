import { memo, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronRight, Clock3, Hash, type LucideIcon } from 'lucide-react';
import type { MqttMessage } from '../hooks/useMqtt';
import { formatTime, parsePayload } from '../lib/messages';
import { cn } from '../lib/utils';
import { CopyButton } from './CopyButton';
import { DiffViewer } from './DiffViewer';

interface MessageCardProps {
  message: MqttMessage;
  showDate?: boolean;
  onSelectTopic?: (topic: string) => void;
}

export function EmptyMessages({ icon: Icon, title, children }: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-[13px] leading-5 text-(--text-secondary)">
      <span className="mb-1 grid size-10 place-items-center rounded-xl bg-(--accent-soft) text-(--accent)">
        <Icon size={21} aria-hidden="true" />
      </span>
      <h3 className="text-sm font-semibold text-(--text-primary)">{title}</h3>
      <div className="max-w-[38ch] text-pretty">{children}</div>
    </div>
  );
}

export function MessageMeta({ message }: { message: MqttMessage }) {
  const time = formatTime(message.timestamp);
  return (
    <div className="@container/time min-w-0 flex-1 basis-64 font-mono text-xs text-(--text-secondary)">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
        <CopyButton title="Copy formatted time" text={time} icon={Clock3}>
          <span title={time}><span className="hidden @[390px]/time:inline">{time.slice(0, 11)}</span>{time.slice(11)}</span>
        </CopyButton>
        <CopyButton title="Copy timestamp" text={String(message.timestamp)} icon={Hash}>{message.timestamp}</CopyButton>
        {message.encoding && <span className="text-(--accent)">Base64</span>}
        <span className="whitespace-nowrap">QoS {message.qos}</span>
      </div>
    </div>
  );
}

export const MessageCard = memo(function MessageCard({ message, onSelectTopic, showDate }: MessageCardProps) {
  const [expanded, setExpanded] = useState(false);
  const payload = useMemo(() => parsePayload(message.payload), [message.payload]);
  const time = formatTime(message.timestamp);

  return (
    <article className={cn('border-b border-(--border-primary)', expanded && 'bg-(--bg-secondary)')}>
      <div className="flex items-center gap-1 pr-2 hover:bg-(--bg-tertiary) focus-within:bg-(--bg-tertiary)">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2.5 text-left text-xs focus-visible:-outline-offset-2 @[440px]/feed:px-3"
        >
          <ChevronRight size={14} className={cn('shrink-0 text-(--text-tertiary)', expanded && 'rotate-90 text-(--accent)')} />
          <span className={cn('grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 @[440px]/feed:gap-x-3',
            showDate ? '@[620px]/feed:grid-cols-[auto_minmax(0,1fr)_auto]' : '@[620px]/feed:grid-cols-[minmax(8rem,1fr)_minmax(0,1.5fr)_auto_auto]')}>
            {showDate ? (
              <time className="font-mono tabular-nums" dateTime={time.replace(' ', 'T')} title={time}>
                <span className="text-(--text-secondary)">{time.slice(0, 10)}</span> {time.slice(11)}
              </time>
            ) : (
              <span className={cn('truncate font-mono text-[13px] font-semibold', expanded && 'text-(--accent)')} title={message.topic}>
                {message.topic}
              </span>
            )}
            <span className={cn('row-start-2 truncate font-mono text-[13px] leading-5 @[620px]/feed:row-auto',
              showDate ? 'col-span-2 @[620px]/feed:col-auto' : 'text-(--text-secondary)',
              !message.payload && 'font-sans text-xs italic text-(--text-tertiary)')}>
              {message.payload.slice(0, 256) || 'Empty payload'}
            </span>
            <span className="flex items-center justify-end gap-2 whitespace-nowrap text-(--text-secondary)">
              <span className="min-w-11 rounded bg-(--accent-soft) px-1.5 py-0.5 text-center text-[11px] font-medium text-(--accent)">
                {message.encoding ? 'Base64' : payload.kind}
              </span>
              <span className="tabular-nums">QoS {message.qos}</span>
            </span>
            {!showDate && (
              <time className="text-right font-mono tabular-nums text-(--text-tertiary)" dateTime={time.replace(' ', 'T')} title={time}>
                {time.slice(11)}
              </time>
            )}
          </span>
        </button>
        {onSelectTopic && (
          <button
            type="button"
            className="nx-icon"
            aria-label={`View topic ${message.topic}`}
            title={`View topic ${message.topic}`}
            onClick={() => onSelectTopic(message.topic)}
          >
            <ArrowUpRight size={15} />
          </button>
        )}
      </div>
      {expanded && (
        <div className="space-y-2 px-3 pb-3">
          <MessageMeta message={message} />
          <DiffViewer payload={payload} previousPayload={message.previousPayload} compact />
        </div>
      )}
    </article>
  );
});
