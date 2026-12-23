import { useRef, useState } from 'react';
import { Check, FileJson, Pencil, Plug, Plus, SearchX, Server, Trash2 } from 'lucide-react';
import { isSidebarBroker, matchesBroker } from '../lib/brokers';
import { brokerUrl } from '../lib/config';
import { brokerTopics } from '../lib/topics';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { SearchField } from './SearchField';

interface BrokerManagerProps {
  brokers: BrokerConfig[];
  active?: BrokerConfig;
  inert: boolean;
  onVisibility: (ids: ReadonlySet<string>, visible: boolean) => void;
  onAdd: () => void;
  onEdit: (broker: BrokerConfig) => void;
  onDelete: (broker: BrokerConfig) => void;
  onOpen: (broker: BrokerConfig) => void;
  onConfigure: () => void;
  onDone: () => void;
}

type Filter = 'All' | 'In sidebar' | 'Hidden';

export function BrokerManager({
  brokers, active, inert, onVisibility, onAdd, onEdit, onDelete, onOpen, onConfigure, onDone,
}: BrokerManagerProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const scroll = useRef<HTMLDivElement>(null);
  const matching = brokers.filter(item => matchesBroker(item, search));
  const shown = matching.filter(isSidebarBroker).length;
  const counts = { All: matching.length, 'In sidebar': shown, Hidden: matching.length - shown };
  const results = matching.filter(item => filter === 'All' || isSidebarBroker(item) === (filter === 'In sidebar'));
  const filtered = !!search.trim() || filter !== 'All';

  function updateFilter(next: Filter, query: string) {
    setFilter(next);
    setSearch(query);
    scroll.current?.scrollTo(0, 0);
  }

  function setResultsVisible(visible: boolean) {
    onVisibility(new Set(results.map(item => item.id)), visible);
  }

  return (
    <section id="broker-manager" aria-labelledby="manager-heading" inert={inert}
      className="@container flex min-w-0 flex-1 flex-col">
      <div className="mx-auto flex min-h-0 w-full max-w-[1320px] flex-1 flex-col px-3 py-4 @xl:px-6 @xl:py-6 @4xl:px-8">
        <header className="flex flex-wrap items-center gap-2">
          <h1 id="manager-heading" className="mr-auto text-xl font-semibold tracking-tight">Manage brokers</h1>
          <button className="nx-button h-8 @max-xl:px-2" aria-label="Broker configuration" title="Edit broker configuration as JSON" onClick={onConfigure}>
            <FileJson size={15} /> <span className="@max-xl:sr-only">Configuration</span>
          </button>
          <button className="nx-button h-8 @max-xl:px-2" aria-label="Add broker" title="Add broker" onClick={onAdd}>
            <Plus size={15} /> <span className="@max-xl:sr-only">Add broker</span>
          </button>
          <button className="nx-primary h-8 @max-xl:px-2" onClick={onDone} aria-label="Done" title="Return to workspace">
            <Check size={15} /> Done
          </button>
        </header>
        <p className="mt-1.5 text-[13px] text-(--text-secondary)">
          Checked brokers appear in the sidebar. Changes are saved automatically.
        </p>
        <div className="my-4 flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:justify-between">
          <div className="flex w-fit max-w-full gap-0.5 rounded-lg bg-(--bg-tertiary) p-0.5" role="group" aria-label="Sidebar visibility">
            {(Object.keys(counts) as Filter[]).map(option => (
              <button key={option} aria-pressed={filter === option} onClick={() => updateFilter(option, search)}
                className="flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium text-(--text-secondary) hover:text-(--text-primary) aria-pressed:bg-(--bg-primary) aria-pressed:text-(--accent) aria-pressed:shadow-sm @sm:px-3">
                {option} <span className="text-[11px] tabular-nums">{counts[option]}</span>
              </button>
            ))}
          </div>
          <div className="-mx-3 @2xl:w-[min(46%,360px)]">
            <SearchField label="Search by name or address" value={search} onChange={query => updateFilter(filter, query)} />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
          <div className="flex shrink-0 items-center gap-1 border-b bg-(--bg-secondary) px-2 py-1.5 text-xs @md:px-4">
            <span className="mr-auto font-medium text-(--text-secondary)" aria-live="polite">
              {results.length} {results.length === 1 ? 'broker' : 'brokers'}
            </span>
            <button className="nx-icon h-7 w-auto px-2 text-xs text-(--accent)"
              disabled={!results.some(item => !isSidebarBroker(item))} onClick={() => setResultsVisible(true)}>
              {filtered ? 'Show results' : 'Show all'}
            </button>
            <span className="h-3 border-l" />
            <button className="nx-icon h-7 w-auto px-2 text-xs" disabled={!results.some(isSidebarBroker)}
              onClick={() => setResultsVisible(false)}>
              {filtered ? 'Hide results' : 'Hide all'}
            </button>
          </div>
          <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto">
            {results.length === 0 ? (
              <div className="grid h-full min-h-36 place-content-center justify-items-center gap-2 text-sm text-(--text-secondary)">
                {brokers.length ? <SearchX size={22} /> : <Server size={22} />}
                {brokers.length ? 'No matching brokers' : 'No saved brokers'}
                {brokers.length
                  ? <button className="nx-button h-8" onClick={() => updateFilter('All', '')}>Clear filters</button>
                  : <button className="nx-button h-8" onClick={onAdd}><Plus size={14} /> Add broker</button>}
              </div>
            ) : (
              <table className="w-full table-fixed text-left text-[13px]">
                <thead className="sticky top-0 z-10 bg-(--bg-primary) text-xs text-(--text-secondary) shadow-[0_1px_var(--border-primary)]">
                  <tr className="h-10 [&>th]:font-medium">
                    <th className="w-[76px] text-center @max-sm:w-11">
                      <span className="@max-sm:sr-only">Sidebar</span>
                      <Check size={15} className="mx-auto @sm:hidden" aria-hidden="true" />
                    </th>
                    <th>Broker</th>
                    <th className="hidden w-[33%] @2xl:table-cell">Address</th>
                    <th className="hidden w-28 text-center @4xl:table-cell">Topics</th>
                    <th className="w-[110px] pr-4 text-right @lg:w-[174px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {results.map(item => {
                    const url = brokerUrl(item);
                    const topics = brokerTopics(item);
                    const current = item.id === active?.id;
                    const open = current ? 'Open' : 'Connect';
                    return (
                      <tr key={item.id} className="h-[54px] hover:bg-(--bg-secondary)">
                        <td>
                          <label className="grid h-[52px] cursor-pointer place-items-center">
                            <input type="checkbox" className="size-4 cursor-pointer accent-(--action)"
                              checked={isSidebarBroker(item)} aria-label={`Show ${item.name} in sidebar`}
                              onChange={event => onVisibility(new Set([item.id]), event.target.checked)} />
                          </label>
                        </td>
                        <td className="pr-2">
                          <div className="flex items-center gap-2.5">
                            <span className={cn('hidden size-8 shrink-0 place-items-center rounded-lg border @lg:grid',
                              current ? 'border-transparent bg-(--accent-soft) text-(--accent)' : 'text-(--text-secondary)')}>
                              <Server size={16} />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-semibold" title={item.name}>{item.name}</div>
                              <div className="truncate font-mono text-xs text-(--text-secondary) @2xl:hidden" title={url}>{url}</div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden truncate pr-2 font-mono text-xs text-(--text-secondary) @2xl:table-cell" title={url}>{url}</td>
                        <td className="hidden text-center tabular-nums text-(--text-secondary) @4xl:table-cell"
                          title={topics.join('\n')}>{topics.length}</td>
                        <td>
                          <div className="flex items-center justify-end gap-0.5 pr-1.5 @lg:pr-3">
                            <button className="nx-icon text-(--accent) @lg:mr-1 @lg:w-auto @lg:gap-1.5 @lg:px-2 @lg:text-xs"
                              aria-label={`${open} ${item.name}`} title={open} onClick={() => onOpen(item)}>
                              <Plug size={15} /><span className="@max-lg:sr-only">{open}</span>
                            </button>
                            <button className="nx-icon" aria-label={`Edit ${item.name}`} title="Edit broker" onClick={() => onEdit(item)}>
                              <Pencil size={14} />
                            </button>
                            <button className="nx-icon hover:text-(--danger)" aria-label={`Delete ${item.name}`} title="Delete broker" onClick={() => onDelete(item)}>
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
