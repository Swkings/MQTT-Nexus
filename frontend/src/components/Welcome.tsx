import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Check, ChevronDown, Pencil, Plus, Server } from 'lucide-react';
import { brokerUrl } from '../lib/config';
import { brokerTopics, subscriptionPlan } from '../lib/topics';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { IconButton } from './IconButton';

interface WelcomeProps {
  brokers: BrokerConfig[];
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
  onEdit: (broker: BrokerConfig) => void;
}

function BrokerLabel({ broker }: { broker: BrokerConfig }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[13px] font-semibold">{broker.name}</span>
      <span className="mt-0.5 block truncate font-mono text-xs text-(--text-secondary)">{brokerUrl(broker)}</span>
    </span>
  );
}

function SavedBrokerPicker({ brokers, broker, onChange }: {
  brokers: BrokerConfig[];
  broker: BrokerConfig;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const search = useRef({ prefix: '', time: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const index = brokers.findIndex(item => item.id === cursor);
  const open = index >= 0;

  useLayoutEffect(() => {
    if (open) list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
    else search.current.prefix = '';
  }, [open, index]);

  function choose(item: BrokerConfig) {
    onChange(item.id);
    setCursor(null);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const { key, timeStamp } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      setCursor(open ? brokers[(index + step + brokers.length) % brokers.length].id : broker.id);
    } else if (key === 'Home' || key === 'End') {
      setCursor(brokers[key === 'Home' ? 0 : brokers.length - 1].id);
    } else if (key === 'Enter' || key === ' ') {
      if (open) choose(brokers[index]);
      else setCursor(broker.id);
    } else if (key === 'Escape' && open) {
      setCursor(null);
    } else if (key.length === 1) {
      const prefix = (timeStamp - search.current.time < 700 ? search.current.prefix : '') + key.toLowerCase();
      search.current = { prefix, time: timeStamp };
      const match = brokers.find(item => item.name.toLowerCase().startsWith(prefix));
      if (match) setCursor(match.id);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="relative">
      <button
        type="button"
        role="combobox"
        aria-label="Saved broker"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${index}` : undefined}
        title={brokerUrl(broker)}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg border border-(--border-strong) bg-(--input) px-3 py-2.5 text-left text-(--text-primary)',
          'hover:border-(--accent) aria-expanded:border-(--accent) focus-visible:-outline-offset-2',
        )}
        onClick={event => {
          event.currentTarget.focus();
          setCursor(open ? null : broker.id);
        }}
        onBlur={() => setCursor(null)}
        onKeyDown={navigate}
      >
        <Server size={17} className="shrink-0 text-(--accent)" />
        <BrokerLabel broker={broker} />
        <ChevronDown size={15} className={cn('shrink-0 text-(--text-secondary)', open && 'rotate-180 text-(--accent)')} />
      </button>
      {open && (
        <ul
          id={id}
          ref={list}
          role="listbox"
          aria-label="Saved brokers"
          className={cn(
            'absolute inset-x-0 top-full z-10 mt-1 max-h-[min(16rem,35dvh)] overflow-y-auto overscroll-contain',
            'rounded-lg border border-(--border-strong) bg-(--bg-primary) p-1 shadow-lg',
          )}
          onMouseDown={event => event.preventDefault()}
        >
          {brokers.map((item, i) => (
            <li
              key={item.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={item.id === broker.id}
              title={brokerUrl(item)}
              onClick={() => choose(item)}
              className={cn(
                'flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-(--text-primary) hover:bg-(--bg-tertiary)',
                i === index && 'bg-(--bg-tertiary)',
                item.id === broker.id && 'bg-(--accent-soft) text-(--accent)',
              )}
            >
              <BrokerLabel broker={item} />
              {item.id === broker.id && <Check size={16} className="shrink-0" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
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
              <IconButton icon={Pencil} label="Edit selected broker" className="-mr-1" onClick={() => onEdit(broker)} />
            </div>
            <SavedBrokerPicker brokers={brokers} broker={broker} onChange={setSelected} />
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
