import { useState, type FormEvent } from 'react';
import { Check, LoaderCircle, Plus, Star } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { isValidTopicFilter } from '../lib/topics';
import { cn } from '../lib/utils';

type SubscriptionProps = Pick<BrokerSession, 'active' | 'subscriptions' | 'pending' | 'connected'
  | 'toggleSubscription' | 'favorite' | 'messageLimit' | 'setMessageLimit'>;

export function SubscriptionPanel({
  active, subscriptions, pending, connected, toggleSubscription, favorite, messageLimit, setMessageLimit,
}: SubscriptionProps) {
  const [topic, setTopic] = useState('');
  const favorites = active?.favoriteTopics ?? [];
  const filters = [...new Set([...favorites, ...(active?.subscriptions ?? []), ...subscriptions])];
  const valid = isValidTopicFilter(topic);
  const subscribed = subscriptions.includes(topic);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!connected || !valid || pending.includes(topic) || subscribed) return;
    if (await toggleSubscription(topic)) setTopic(prev => prev === topic ? '' : prev);
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col border-t">
      <h2 className="flex items-center gap-2 px-4 pb-3 pt-4 text-sm font-semibold">
        Subscriptions <span className="nx-count">{subscriptions.length}</span>
      </h2>
      <form className="mx-3 mb-2" onSubmit={submit}>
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
        {topic && (!valid || subscribed) && (
          <p className="mt-1 text-xs text-(--text-secondary)" role="status">
            {subscribed ? 'Already subscribed.' : 'Use + for one level or # for all remaining levels.'}
          </p>
        )}
      </form>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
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
          const action = enabled ? 'Unsubscribe from' : 'Subscribe to';
          const starLabel = saved ? 'Remove from favorites' : 'Add to favorites';
          return (
            <li key={filter} className="group flex items-center gap-1 rounded-md hover:bg-(--bg-tertiary)">
              <button
                className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2 text-left font-mono text-xs disabled:cursor-default"
                type="button"
                onClick={() => void toggleSubscription(filter)}
                aria-pressed={enabled}
                aria-label={`${action} ${filter}`}
                title={invalid ? 'Edit this invalid filter in the broker settings.' : `${action} ${filter}`}
                disabled={!connected || busy || invalid}
              >
                {busy ? <LoaderCircle size={14} className="shrink-0 animate-spin" /> : (
                  <span className={cn('grid size-3.5 shrink-0 place-items-center rounded border border-(--border-strong)',
                    enabled && 'border-transparent bg-(--action) text-(--action-text)')}>
                    {enabled && <Check size={11} strokeWidth={3} />}
                  </span>
                )}
                <span className={cn('truncate whitespace-pre', invalid && 'text-(--warning)')}>{filter || '(empty)'}</span>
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
      <label className="flex items-center justify-between gap-1 px-4 py-2 text-xs text-(--text-secondary)">
        Live rows per topic
        <select
          className="nx-input px-2 py-1 text-xs tabular-nums"
          value={messageLimit}
          onChange={event => setMessageLimit(Number(event.target.value))}
        >
          {[10, 20, 50, 100, 500, 1000].map(count => <option key={count}>{count}</option>)}
        </select>
      </label>
    </section>
  );
}
