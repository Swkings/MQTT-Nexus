import { useState } from 'react';
import { ArrowRight, ChevronDown, Pencil, Plus, Server } from 'lucide-react';
import { brokerUrl } from '../lib/config';
import { brokerTopics, subscriptionPlan } from '../lib/topics';
import type { BrokerConfig } from '../types';

interface WelcomeProps {
  brokers: BrokerConfig[];
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
  onEdit: (broker: BrokerConfig) => void;
}

export function Welcome({ brokers, onSelect, onAdd, onEdit }: WelcomeProps) {
  const [selected, setSelected] = useState('');
  const broker = brokers.find(item => item.id === selected) ?? brokers[0];
  const { automatic: scoped, manual, invalid } = subscriptionPlan(brokerTopics(broker));
  const enabled = new Set(broker?.subscriptions);
  const automatic = scoped.filter(topic => enabled.has(topic));
  const available = scoped.filter(topic => !enabled.has(topic));
  return (
    <div className="flex h-full overflow-y-auto px-5 py-8">
      <div className="m-auto w-full min-w-0 max-w-[428px] text-center">
        {broker ? (
          <div className="rounded-xl border bg-(--bg-secondary) p-4 text-left shadow-sm sm:p-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-(--text-secondary)">Saved broker</span>
              <button type="button" className="nx-icon -mr-1 h-7 w-auto gap-1.5 px-1.5 text-xs"
                onClick={() => onEdit(broker)} title="Edit selected broker">
                <Pencil size={13} /> Edit
              </button>
            </div>
            <label className="relative flex min-w-0 items-center gap-3 rounded-lg border border-(--border-strong) bg-(--input) px-3 py-2.5 hover:border-(--accent) focus-within:ring-2 focus-within:ring-(--accent)">
              <Server size={17} className="shrink-0 text-(--accent)" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{broker.name}</span>
                <span className="mt-0.5 block truncate font-mono text-xs text-(--text-secondary)">{brokerUrl(broker)}</span>
              </span>
              <ChevronDown size={15} className="shrink-0 text-(--text-secondary)" />
              <select
                className="absolute inset-0 size-full opacity-0"
                aria-label="Saved broker"
                title={brokerUrl(broker)}
                value={broker.id}
                onChange={event => setSelected(event.target.value)}
              >
                {brokers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.host}:{item.port}</option>)}
              </select>
            </label>
            <div className="my-4 text-xs leading-5 text-(--text-secondary)" aria-live="polite">
              <p>
                {automatic.length
                  ? `${automatic.length} automatic subscription${automatic.length === 1 ? '' : 's'}`
                  : 'No automatic subscriptions'}
              </p>
              {!!automatic.length && (
                <p className="truncate font-mono text-(--text-primary)" title={automatic.join('\n')}>{automatic.join(' · ')}</p>
              )}
              {!!available.length && (
                <p className="truncate" title={available.join('\n')}>
                  Available in Subscriptions <code className="text-(--text-primary)">{available.join(' · ')}</code>
                </p>
              )}
              {!!manual.length && (
                <p className="text-(--warning)">Enable <code>{manual.join(', ')}</code> manually after connecting.</p>
              )}
              {!!invalid.length && <p className="text-(--danger)">Edit this broker to fix invalid filters.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="nx-button h-10 grow" onClick={onAdd}><Plus size={16} /> Add broker</button>
              <button className="nx-primary h-10 grow-[2]" onClick={() => onSelect(broker)}>
                Connect <ArrowRight size={16} />
              </button>
            </div>
          </div>
        ) : (
          <button className="nx-primary" onClick={onAdd}><Plus size={16} /> Add broker</button>
        )}
      </div>
    </div>
  );
}
