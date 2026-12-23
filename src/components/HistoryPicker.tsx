import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { matchesBroker } from '../lib/brokers';
import { brokerUrl } from '../lib/config';
import { messageStorage } from '../lib/messageStorage';
import { isValidPublishTopic } from '../lib/topics';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { labelClass } from './LibraryFields';

type PickerProps = {
  value: string;
  onChange: (value: string) => void;
} & (
  | { kind: 'broker'; brokers: BrokerConfig[] }
  | { kind: 'topic'; brokerId: string; liveTopics?: string[] }
);

interface Option {
  value: string;
  label: string;
  detail?: string;
}

export function HistoryPicker(props: PickerProps) {
  const { kind, value, onChange } = props;
  const broker = kind === 'broker';
  const brokers = broker ? props.brokers : undefined;
  const liveTopics = broker ? undefined : props.liveTopics;
  const brokerId = broker ? '' : props.brokerId;
  const disabled = brokers ? !brokers.length : !brokerId;
  const selected = brokers?.find(item => item.id === value);
  const title = selected ? selected.name + ' · ' + brokerUrl(selected) : value;
  const duplicate = selected && brokers?.some(item => item.id !== value && item.name === selected.name);
  const displayed = selected && !duplicate ? selected.name : title;
  const label = broker ? 'Broker' : 'Topic';
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string>();
  const [topics, setTopics] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  const query = draft ?? '';

  // Search on disk as the user types so the first 50 matches never limit access
  // to a broker's other topics. Discard late results when the scope changes.
  useEffect(() => {
    if (!open || !brokerId) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void messageStorage.historyTopics(brokerId, query).then(names => {
        if (current) setTopics(names);
      }).catch(() => {
        if (current) setFailed(true);
      });
    }, query ? 150 : 0);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [brokerId, open, query]);

  const options = useMemo<Option[]>(() => {
    if (!open) return [];
    if (brokers) {
      return brokers.filter(item => matchesBroker(item, query)).map(item => ({
        value: item.id, label: item.name, detail: brokerUrl(item),
      }));
    }
    const term = query.toLowerCase();
    const names = new Set<string>();
    if (value && value.toLowerCase().includes(term)) names.add(value);
    for (const source of [topics, liveTopics]) {
      for (const name of source ?? []) {
        if (names.size >= 50) break;
        if (name.toLowerCase().includes(term)) names.add(name);
      }
    }
    return [...names].sort().map(name => ({ value: name, label: name }));
  }, [open, brokers, liveTopics, query, topics, value]);

  // Keep keyboard selection on the same topic when disk results arrive.
  const index = options.findIndex(item => item.value === highlighted);
  useEffect(() => {
    if (index >= 0) list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
    else if (list.current) list.current.scrollTop = 0;
  }, [index]);

  function edit(next: string | null) {
    setHighlighted(undefined);
    setDraft(next);
    if ((next ?? '') !== query) {
      if (list.current) list.current.scrollTop = 0;
      setTopics(undefined);
      setFailed(false);
    }
  }

  function close() {
    setOpen(false);
    edit(null);
    setTopics(undefined);
    setFailed(false);
  }

  function choose(next: string) {
    close();
    if (next !== value) onChange(next);
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setOpen(true);
      if (options.length) {
        const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? options.length - 1 : index - 1;
        setHighlighted(options[next % options.length].value);
      }
    } else if (event.key === 'Escape' && open) {
      close();
    } else if (event.key === 'Enter' && open) {
      if (options[index]) choose(options[index].value);
      else if (!broker && isValidPublishTopic(query)) choose(query);
      else if (options.length) choose(options[0].value);
    } else return;
    event.stopPropagation();
    event.preventDefault();
  }

  return (
    <div className="relative min-w-0">
      <label className={labelClass} htmlFor={`history-${kind}`}>{label}</label>
      <div className="relative mt-1.5">
        <input
          ref={input}
          id={`history-${kind}`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-activedescendant={open && options[index] ? `${id}-${index}` : undefined}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          className={cn('nx-input h-9 w-full truncate py-0 pr-9', !broker && 'font-mono')}
          value={draft ?? displayed}
          title={title}
          placeholder={broker ? 'Search name or address' : 'Search saved topics'}
          onFocus={event => { setOpen(true); event.target.select(); }}
          onClick={event => { setOpen(true); if (draft === null) event.currentTarget.select(); }}
          onBlur={close}
          onChange={event => { setOpen(true); edit(event.target.value); }}
          onKeyDown={navigate}
        />
        <button type="button" tabIndex={-1} disabled={disabled}
          aria-label={broker ? 'Show saved brokers' : 'Show saved topics'}
          className="nx-icon absolute top-0.5 right-0.5"
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            if (open) close();
            else {
              input.current?.focus();
              setOpen(true);
            }
          }}>
          <ChevronDown size={15} className={cn(open && 'rotate-180')} />
        </button>
      </div>
      {open && (
        <ul ref={list} id={id} role="listbox" aria-label={broker ? 'Saved brokers' : 'Saved topics'}
          onMouseDown={event => event.preventDefault()}
          className={cn('absolute inset-x-0 top-full z-10 mt-1 max-h-[min(16rem,40dvh)] overflow-auto rounded-lg border border-(--border-strong) bg-(--bg-primary) p-1 shadow-lg',
            broker && '@[500px]/history:min-w-72')}>
          {options.map((item, i) => (
            <li key={item.value} id={`${id}-${i}`} role="option" aria-selected={item.value === value}
              title={item.detail ?? item.label} onClick={() => choose(item.value)}
              className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] hover:bg-(--bg-tertiary)',
                i === index && 'bg-(--bg-tertiary)', item.value === value && 'text-(--accent)')}>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate whitespace-pre', !broker && 'font-mono')}>{item.label}</span>
                {item.detail && <span className="block truncate font-mono text-xs text-(--text-secondary)">{item.detail}</span>}
              </span>
              {item.value === value && <Check size={14} />}
            </li>
          ))}
          {!options.length && (
            <li role="presentation" className="p-2 text-xs leading-5 text-(--text-secondary)">
              {broker ? 'No matching brokers' : failed ? 'Topic search unavailable.' : !topics ? 'Loading topics…'
                : 'No matching topics.'}
              {!broker && query && (isValidPublishTopic(query) ? ' Press Enter to use this topic.' : ' Enter a topic without wildcards.')}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
