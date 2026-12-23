import { useState } from 'react';
import { Activity, ArrowRight, ChevronDown, Pencil, Plus, Server } from 'lucide-react';
import { brokerUrl } from '../lib/config';
import { subscriptionPlan } from '../lib/topics';
import type { BrokerConfig } from '../types';

interface WelcomeProps {
  brokers: BrokerConfig[];
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
  onEdit: (broker: BrokerConfig) => void;
}

function ConnectionGraphic() {
  return (
    <div className="relative mb-3 grid h-28 w-full place-items-center" aria-hidden="true">
      <div className="nx-signal absolute -inset-y-10 inset-x-0" />
      <svg viewBox="0 0 360 120" fill="none" className="absolute h-full max-w-full text-(--border-strong)">
        {[1, -1].map(direction => (
          <g key={direction} transform={`translate(180 60) scale(${direction} 1)`} stroke="currentColor" strokeWidth="1.5">
            <path d="M30 0H141 M30 -10H60Q64 -10 68 -14L84 -30Q88 -34 92 -34H115 M30 10H60Q64 10 68 14L84 30Q88 34 92 34H115" />
            <circle cx="145" r="4" fill="var(--bg-secondary)" />
            {[-34, 34].map(y => (
              <circle key={y} cx="119" cy={y} r="4" fill="var(--bg-secondary)" />
            ))}
            <g stroke="var(--accent)" strokeLinecap="round">
              <path d={direction > 0 ? 'M52 10H60Q64 10 68 14L73 19' : 'M93 0H106'} />
              <circle cx="119" cy={direction * -34} r="3" fill="var(--accent-soft)" />
            </g>
          </g>
        ))}
      </svg>
      <div className="relative grid size-[68px] place-items-center rounded-[18px] border border-(--accent)/35 bg-(--accent-soft) text-(--accent) shadow-[0_0_0_7px_var(--bg-primary),0_0_0_8px_var(--border-primary)]">
        <Activity size={34} strokeWidth={1.8} />
      </div>
    </div>
  );
}

export function Welcome({ brokers, onSelect, onAdd, onEdit }: WelcomeProps) {
  const [selected, setSelected] = useState('');
  const broker = brokers.find(item => item.id === selected) ?? brokers[0];
  const { automatic, manual, invalid } = subscriptionPlan(broker?.subscriptions);
  return (
    <div className="flex h-full overflow-y-auto px-5 py-8">
      <div className="m-auto w-full min-w-0 max-w-[428px] pb-[4vh] text-center">
        <ConnectionGraphic />
        <h1 className="text-[24px] font-semibold tracking-[-0.03em]">
          {broker ? 'Connect to a broker' : 'Add your first broker'}
        </h1>
        {broker ? (
          <div className="mt-5 rounded-xl border bg-(--bg-secondary) p-4 text-left shadow-sm sm:p-5">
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
          <button className="nx-primary mt-6" onClick={onAdd}><Plus size={16} /> Add broker</button>
        )}
      </div>
    </div>
  );
}
