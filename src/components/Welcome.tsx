import { useState } from 'react';
import { Activity, ArrowRight, ChevronDown, Plus, Server } from 'lucide-react';
import { brokerUrl } from '../lib/config';
import type { BrokerConfig } from '../types';

interface WelcomeProps {
  brokers: BrokerConfig[];
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
}

function ConnectionGraphic() {
  return (
    <div className="relative mb-4 grid h-32 w-full place-items-center" aria-hidden="true">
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

export function Welcome({ brokers, onSelect, onAdd }: WelcomeProps) {
  const [selected, setSelected] = useState('');
  const broker = brokers.find(item => item.id === selected) ?? brokers[0];
  return (
    <div className="flex h-full overflow-y-auto px-5 py-8">
      <div className="m-auto w-full max-w-[450px] pb-[5vh] text-center">
        <ConnectionGraphic />
        <h1 className="text-[24px] font-semibold tracking-[-0.03em]">
          {broker ? 'Connect to a broker' : 'Add your first broker'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-(--text-secondary)">
          {broker ? 'Choose a connection to explore topics and publish messages.' : 'Save a connection to start sending and receiving messages.'}
        </p>
        {broker && (
          <div className="mx-auto mt-6 flex max-w-[386px] flex-wrap items-stretch justify-center gap-2">
            <label className="relative flex min-w-[190px] flex-1 items-center gap-2.5 rounded-lg border border-(--border-strong) bg-(--bg-secondary) px-3 py-2 text-left focus-within:ring-2 focus-within:ring-(--accent)">
              <Server size={17} className="shrink-0 text-(--text-secondary)" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{broker.name}</span>
                <span className="block truncate font-mono text-[11px] text-(--text-secondary)">{broker.host}:{broker.port}</span>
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
            <button className="nx-primary h-auto min-h-11 px-5 max-[358px]:w-full" onClick={() => onSelect(broker)}>
              Connect <ArrowRight size={16} />
            </button>
          </div>
        )}
        <button className={broker ? 'nx-icon mt-4 w-auto px-3' : 'nx-primary mt-6'} onClick={onAdd}>
          <Plus size={16} /> Add broker
        </button>
      </div>
    </div>
  );
}
