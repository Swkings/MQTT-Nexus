import { useCallback, useRef, useState } from 'react';
import { Download, HardDrive, Library, Pencil, Plus, Server, Trash2, Upload } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { Notify } from '../hooks/useConfig';
import { brokerUrl } from '../lib/config';
import { isSidebarBroker, matchesBroker } from '../lib/brokers';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { AppUpdates } from './AppUpdates';
import { BrokerConnection } from './BrokerConnection';
import { SearchField } from './SearchField';
import { StorageSettings } from './StorageSettings';
import { SubscriptionPanel } from './SubscriptionPanel';

interface BrokerSidebarProps {
  brokers: BrokerConfig[];
  session: BrokerSession;
  onActiveVisible: (visible: boolean) => void;
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
  onManage: () => void;
  onEdit: (broker: BrokerConfig) => void;
  onDelete: (broker: BrokerConfig) => void;
  onTopics: () => void;
  onOpenLibrary: () => void;
  onExportConfig: () => void;
  onImportConfig: (file: File) => Promise<void>;
  notify: Notify;
}

export function BrokerSidebar({
  brokers, session, onActiveVisible, onSelect, onAdd, onManage, onEdit, onDelete, onTopics, onOpenLibrary, onExportConfig, onImportConfig, notify,
}: BrokerSidebarProps) {
  const [search, setSearch] = useState('');
  const [storageOpen, setStorageOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { active, status } = session;
  const visible = brokers.filter(isSidebarBroker);
  const filtered = visible.filter(broker => matchesBroker(broker, search));

  // Keep the connection accessible in the toolbar when the selected row is out of view.
  const trackActiveRow = useCallback((row: HTMLLIElement | null) => {
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    onActiveVisible(true);
    const observer = new IntersectionObserver(([entry]) => {
      onActiveVisible(entry.intersectionRatio >= 0.95);
    }, { threshold: 0.95 });
    observer.observe(row);
    return () => {
      observer.disconnect();
      onActiveVisible(false);
    };
  }, [onActiveVisible]);

  return (
    <>
      <section className="flex min-h-0 flex-1 flex-col">
        <header className="nx-panel-heading gap-1.5">
          <h2>Brokers</h2>
          <span className="nx-count" title={`${visible.length} of ${brokers.length} in sidebar`}>
            {visible.length}{visible.length !== brokers.length && `/${brokers.length}`}
          </span>
          <button type="button" onClick={onManage} className="nx-icon ml-auto h-7 w-auto px-1.5 text-xs"
            aria-label="Manage brokers" title="Choose which brokers appear in the sidebar">
            Manage
          </button>
          <button type="button" onClick={onAdd} className="nx-icon h-7 w-auto gap-1 bg-(--accent-soft) px-2 text-xs text-(--accent)" title="Add broker" aria-label="Add broker">
            <Plus size={15} /> Add
          </button>
        </header>
        <SearchField label="Search brokers" value={search} onChange={setSearch} />
        <ul className="mt-2 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
          {filtered.length === 0 && (
            <li className="px-2 py-5 text-center text-xs text-(--text-secondary)">
              {!brokers.length ? 'No saved brokers' : visible.length ? 'No matching brokers' : 'All brokers are hidden'}
              {visible.length < brokers.length && (
                <button className="mx-auto mt-2 block font-medium text-(--accent) hover:underline" onClick={onManage}>
                  View all brokers
                </button>
              )}
            </li>
          )}
          {filtered.map(broker => {
            const selected = broker.id === active?.id;
            const action = selected && session.live ? status === 'connected' ? 'Disconnect' : 'Cancel connection to' : 'Connect to';
            const url = brokerUrl(broker);
            return (
              <li key={broker.id} ref={selected ? trackActiveRow : undefined}
                data-connection={selected ? status : undefined}
                className={cn('group relative flex items-center rounded-lg border', !selected && 'border-transparent hover:bg-(--bg-tertiary)')}>
                {selected && <BrokerConnection session={session} />}
                <button
                  onClick={() => onSelect(broker)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-2 text-left"
                  aria-current={selected || undefined}
                  aria-label={`${action} ${broker.name}`}
                  title={`${action} ${broker.name}\n${url}`}
                >
                  {!selected && (
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border text-(--text-secondary)">
                      <Server size={16} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate pr-14 text-[13px] font-semibold">{broker.name}</span>
                    <span className="mt-0.5 block truncate font-mono text-xs tracking-tight text-(--text-secondary)">{url}</span>
                  </span>
                </button>
                <div className="row-actions absolute right-1 top-0.5 flex">
                  <button className="nx-icon size-7" title="Edit broker" aria-label={`Edit ${broker.name}`} onClick={() => onEdit(broker)}>
                    <Pencil size={13} />
                  </button>
                  <button
                    className="nx-icon size-7 hover:text-(--danger)"
                    title="Delete broker"
                    aria-label={`Delete ${broker.name}`}
                    onClick={() => onDelete(broker)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {active && <SubscriptionPanel {...session} onTopics={onTopics} />}
      <footer className="mt-auto flex shrink-0 flex-wrap items-center gap-1 border-t px-2 py-2.5">
        <button className="nx-icon mr-auto w-auto gap-1.5 px-1.5" onClick={onOpenLibrary} title="Manage saved libraries">
          <Library size={16} /> Library
        </button>
        <button
          type="button"
          className="nx-icon"
          title="Message storage"
          aria-label="Message storage"
          aria-haspopup="dialog"
          onClick={() => setStorageOpen(true)}
        >
          <HardDrive size={16} />
        </button>
        <button className="nx-icon" onClick={() => fileInput.current?.click()} title="Import configuration" aria-label="Import configuration">
          <Upload size={15} />
        </button>
        <button className="nx-icon" onClick={onExportConfig} title="Export configuration with saved credentials" aria-label="Export configuration">
          <Download size={15} />
        </button>
        <AppUpdates notify={notify} />
        <input
          type="file"
          hidden
          accept=".json,application/json"
          ref={fileInput}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void onImportConfig(file);
          }}
        />
      </footer>
      {storageOpen && <StorageSettings onClose={() => setStorageOpen(false)} notify={notify} />}
    </>
  );
}
