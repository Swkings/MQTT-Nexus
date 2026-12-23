import { useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, ChevronRight, Library, LoaderCircle, Plus, Star } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { brokerTopics, isValidTopicFilter, requiresManualSubscription } from '../lib/topics';
import { cn } from '../lib/utils';

type SubscriptionProps = Pick<BrokerSession, 'active' | 'subscriptions' | 'pending' | 'connected'
  | 'toggleSubscription' | 'favorite' | 'messageLimit' | 'setMessageLimit'>;

// Percentages keep the panel within half of the sidebar when the window resizes.
const minHeight = 20;
const maxHeight = 50;
const defaultHeight = 42;

export function SubscriptionPanel({ onTopics, ...props }: SubscriptionProps & { onTopics: () => void }) {
  const [height, setHeight] = useState(defaultHeight);
  const [collapsed, setCollapsed] = useState(false);
  const drag = useRef<{ startY: number; height: number; available: number } | null>(null);
  const filters = [...new Set([...brokerTopics(props.active), ...props.subscriptions, ...(props.active?.favoriteTopics ?? [])])];
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  const action = collapsed ? 'Expand subscriptions' : 'Collapse subscriptions';

  function resize(percent: number) {
    setHeight(Math.max(minHeight, Math.min(maxHeight, percent)));
  }

  return (
    <section
      aria-label="Subscriptions"
      className="relative flex min-h-0 shrink-0 flex-col border-t"
      style={{ height: collapsed ? undefined : `${height}%` }}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-label="Resize subscriptions"
          aria-controls="subscription-controls"
          aria-orientation="horizontal"
          aria-valuemin={minHeight}
          aria-valuemax={maxHeight}
          aria-valuenow={Math.round(height)}
          aria-valuetext={`${Math.round(height)}% of sidebar height`}
          title="Drag or use ↑ and ↓ to resize. Double-click to reset."
          tabIndex={0}
          className="nx-resize-subscriptions"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            const available = event.currentTarget.closest('aside')?.clientHeight;
            if (!available) return;
            drag.current = { startY: event.clientY, height, available };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            resize(start.height + (start.startY - event.clientY) * 100 / start.available);
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onDoubleClick={() => resize(defaultHeight)}
          onKeyDown={event => {
            const next = { ArrowUp: height + 2, ArrowDown: height - 2, Home: minHeight, End: maxHeight }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            resize(next);
          }}
        />
      )}
      <header className="nx-panel-heading h-11 gap-1 px-2">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-controls="subscription-controls"
            aria-label={action}
            title={action}
            onClick={() => setCollapsed(!collapsed)}
            className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-1 text-left hover:bg-(--bg-tertiary)"
          >
            <Chevron size={15} className="shrink-0 text-(--text-secondary)" />
            Subscriptions
            <span className="nx-count" title="Active subscriptions / available topics">
              {props.subscriptions.length}{filters.length > props.subscriptions.length && `/${filters.length}`}
            </span>
          </button>
        </h2>
        {!collapsed && (
          <button
            type="button"
            className="nx-icon w-auto gap-1 px-1.5 text-xs text-(--accent)"
            onClick={onTopics}
            title="Choose saved topics for this broker"
            aria-haspopup="dialog"
          >
            <Library size={14} /> Topics
          </button>
        )}
      </header>
      <div id="subscription-controls" className={cn('min-h-0 flex-1 flex-col overflow-y-auto', collapsed ? 'hidden' : 'flex')}>
        <SubscriptionControls key={props.active?.id} {...props} filters={filters} />
      </div>
    </section>
  );
}

function SubscriptionControls({
  active, subscriptions, pending, connected, toggleSubscription, favorite, messageLimit, setMessageLimit, filters,
}: SubscriptionProps & { filters: string[] }) {
  const [topic, setTopic] = useState('');
  const favorites = active?.favoriteTopics ?? [];
  const hasManual = filters.some(requiresManualSubscription);
  const valid = isValidTopicFilter(topic);
  const subscribed = subscriptions.includes(topic);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!connected || !valid || pending.includes(topic) || subscribed) return;
    if (await toggleSubscription(topic)) setTopic(prev => prev === topic ? '' : prev);
  }

  return (
    <>
      <form className="mx-3 mb-2 shrink-0" onSubmit={submit}>
        <div className="flex gap-1.5">
          <input
            className="nx-input h-[34px] min-w-0 flex-1 font-mono text-xs"
            aria-label="Topic filter"
            value={topic}
            onChange={event => setTopic(event.target.value)}
            placeholder="sensor/+/temp"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            aria-label="Subscribe"
            title={connected ? 'Subscribe at QoS 2' : 'Connect to subscribe'}
            disabled={!connected || !valid || pending.includes(topic) || subscribed}
            className="nx-primary size-[34px] px-0"
          >
            <Plus size={17} />
          </button>
        </div>
        {topic && (!valid || subscribed) ? (
          <p className="mt-1 text-xs text-(--text-secondary)" role="status">
            {subscribed ? 'Already subscribed.' : 'Use + for one level or # for all remaining levels.'}
          </p>
        ) : requiresManualSubscription(topic) || hasManual ? (
          <p className="mt-2 text-xs leading-4 text-(--text-secondary)">Manual filters turn off on reconnect.</p>
        ) : null}
      </form>
      <ul className="flex-auto px-2 pb-2">
        {!filters.length && (
          <li className="px-2 pt-1 text-xs leading-5 text-(--text-secondary)">
            {connected ? 'Enter a topic filter to receive messages.' : 'Connect to subscribe.'}
          </li>
        )}
        {filters.map(filter => {
          const enabled = subscriptions.includes(filter);
          const saved = favorites.includes(filter);
          const busy = pending.includes(filter);
          const invalid = !isValidTopicFilter(filter);
          const manual = requiresManualSubscription(filter);
          const action = enabled ? 'Unsubscribe from' : 'Subscribe to';
          const starLabel = saved ? 'Remove from favorites' : 'Add to favorites';
          return (
            <li key={filter} data-topic={filter} className={cn('group flex items-center gap-1 rounded-md hover:bg-(--bg-tertiary)',
              enabled && 'text-(--accent)')}>
              <button
                className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2 text-left font-mono text-xs disabled:cursor-default"
                type="button"
                onClick={() => void toggleSubscription(filter)}
                aria-pressed={enabled}
                aria-label={`${action} ${filter}`}
                title={invalid ? 'Edit this invalid filter in the broker settings.'
                  : connected ? `${action} ${filter}` : `Connect to subscribe to ${filter}`}
                disabled={!connected || busy || invalid}
              >
                {busy ? <LoaderCircle size={14} className="shrink-0 animate-spin" /> : (
                  <span className={cn('grid size-3.5 shrink-0 place-items-center rounded border border-(--border-strong)',
                    enabled && 'border-transparent bg-(--action) text-(--action-text)')}>
                    {enabled && <Check size={11} strokeWidth={3} />}
                  </span>
                )}
                <span className={cn('min-w-0 truncate whitespace-pre', invalid && 'text-(--warning)')}>{filter || '(empty)'}</span>
                {manual && <span className="nx-count ml-auto font-sans text-(--warning)">Manual</span>}
              </button>
              <button
                className={cn('nx-icon', saved ? 'text-(--accent)' : 'row-actions')}
                title={starLabel}
                aria-label={`${starLabel} ${filter}`}
                aria-pressed={saved}
                disabled={invalid && !saved}
                onClick={() => favorite(filter)}
              >
                <Star size={14} fill={saved ? 'currentColor' : 'none'} />
              </button>
            </li>
          );
        })}
      </ul>
      <label className="flex shrink-0 items-center justify-between gap-1 border-t px-4 py-2 text-xs text-(--text-secondary)">
        Live rows per topic
        <select
          className="nx-input px-2 py-1 text-xs tabular-nums"
          value={messageLimit}
          onChange={event => setMessageLimit(Number(event.target.value))}
        >
          {[10, 20, 50, 100, 500, 1000].map(count => <option key={count}>{count}</option>)}
        </select>
      </label>
    </>
  );
}
