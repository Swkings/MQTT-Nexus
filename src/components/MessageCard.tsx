import { memo, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronRight, Clock3, Hash } from 'lucide-react';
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

export function MessageMeta({ message }: { message: MqttMessage }) {
  const time = formatTime(message.timestamp);
  return (
    <div className="@container/time min-w-0 flex-1 basis-64 font-mono text-xs text-(--text-secondary)">
      <div className="flex flex-wrap items-center gap-x-2">
        <CopyButton title="Copy formatted time" text={time} icon={Clock3}>
          <span title={time}><span className="hidden @[390px]/time:inline">{time.slice(0, 11)}</span>{time.slice(11)}</span>
        </CopyButton>
        <CopyButton title="Copy timestamp" text={String(message.timestamp)} icon={Hash}>{message.timestamp}</CopyButton>
        {message.encoding && <span>Base64</span>}
        <span>QoS {message.qos}</span>
      </div>
    </div>
  );
}

export const MessageCard = memo(function MessageCard({ message, onSelectTopic, showDate }: MessageCardProps) {
  const [expanded, setExpanded] = useState(false);
  const payload = useMemo(() => parsePayload(message.payload), [message.payload]);
  const time = formatTime(message.timestamp);

  return (
    <article className={cn('border-b border-(--border-primary)', expanded && 'bg-(--bg-tertiary)')}>
      <div className="flex items-center gap-1 pr-2 hover:bg-(--bg-tertiary)">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left text-xs"
        >
          <ChevronRight size={14} className={cn('shrink-0 text-(--text-secondary)', expanded && 'rotate-90')} />
          <span className={cn('grid min-w-0 flex-1 grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1',
            showDate ? '@[620px]/feed:grid-cols-[auto_minmax(0,1fr)_auto]' : '@[620px]/feed:grid-cols-[minmax(8rem,1fr)_minmax(0,1.5fr)_auto_auto]')}>
            {showDate ? (
              <time className="font-mono tabular-nums text-(--text-secondary)" title={time}>{time}</time>
            ) : (
              <span className="truncate font-mono text-[13px] font-medium text-(--text-primary)" title={message.topic}>
                {message.topic}
              </span>
            )}
            <span className={cn('row-start-2 truncate font-mono @[620px]/feed:row-auto',
              showDate ? 'col-span-2 text-[13px] @[620px]/feed:col-auto' : 'text-(--text-secondary)')}>
              {message.payload.slice(0, 256) || 'Empty payload'}
            </span>
            <span className="flex items-center justify-end gap-2 text-(--text-secondary)">
              <span className="rounded bg-(--accent-soft) px-1.5 py-0.5 text-[10px] font-medium text-(--accent)">{message.encoding ? 'Base64' : payload.kind}</span>
              <span className="whitespace-nowrap">QoS {message.qos}</span>
            </span>
            {!showDate && <time className="text-right font-mono text-(--text-secondary)" title={time}>{time.slice(11)}</time>}
          </span>
        </button>
        {onSelectTopic && (
          <button type="button" className="nx-icon" title={`View topic ${message.topic}`} onClick={() => onSelectTopic(message.topic)}>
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
