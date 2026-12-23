import { useRef, useState } from 'react';
import { Download, HardDrive, Library, Pencil, Plus, RefreshCw, Server, Trash2, Upload } from 'lucide-react';
import { useConfirm } from '../contexts/ConfirmContext';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { Notify } from '../hooks/useConfig';
import { brokerUrl } from '../lib/config';
import { desktop } from '../lib/desktop';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import { SearchField } from './SearchField';
import { StorageSettings } from './StorageSettings';
import { SubscriptionPanel } from './SubscriptionPanel';

interface BrokerSidebarProps {
  brokers: BrokerConfig[];
  session: BrokerSession;
  onSelect: (broker: BrokerConfig) => void;
  onAdd: () => void;
  onEdit: (broker: BrokerConfig) => void;
  onOpenLibrary: () => void;
  onExportConfig: () => void;
  onImportConfig: (file: File) => Promise<void>;
  notify: Notify;
}

function CheckUpdates({ notify }: { notify: Notify }) {
  const [checking, setChecking] = useState(false);
  if (!desktop) return null;

  async function check() {
    if (!desktop) return;
    setChecking(true);
    try {
      const { status, version, message } = await desktop.checkForUpdates();
      const messages = {
        current: `MQTT Nexus ${version} is up to date.`,
        manual: `Version ${version} is available. Opened the downloads page.`,
        unavailable: 'Updates are unavailable for this build.',
      };
      notify({
        type: status === 'unavailable' ? 'error' : 'success',
        message: message || messages[status],
      });
    } catch (error) {
      notify({ type: 'error', message: error instanceof Error ? error.message : 'Could not check for updates.' });
    } finally {
      setChecking(false);
    }
  }

  return (
    <button className="nx-icon" disabled={checking} title="Check for updates" aria-label="Check for updates" onClick={check}>
      <RefreshCw size={15} className={checking ? 'animate-spin' : ''} />
    </button>
  );
}

export function BrokerSidebar({
  brokers, session, onSelect, onAdd, onEdit, onOpenLibrary, onExportConfig, onImportConfig, notify,
}: BrokerSidebarProps) {
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [storageOpen, setStorageOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { active, status, deleteBroker } = session;
  const query = search.trim().toLowerCase();
  const filtered = brokers.filter(broker =>
    broker.name.toLowerCase().includes(query) || brokerUrl(broker).toLowerCase().includes(query));

  return (
    <>
      <section className={cn('flex min-h-0 flex-col', active ? 'max-h-[44%] min-h-[158px] flex-auto' : 'flex-1')}>
        <header className="flex items-center gap-2 px-4 py-3">
          <h2 className="text-sm font-semibold">Brokers</h2>
          <span className="nx-count">{brokers.length}</span>
          <button type="button" onClick={onAdd} className="nx-icon -mr-1.5 ml-auto" title="Add broker" aria-label="Add broker">
            <Plus size={18} />
          </button>
        </header>
        <SearchField label="Search brokers" value={search} onChange={setSearch} />
        <ul className="mt-2 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
          {filtered.length === 0 && (
            <li className="px-2 py-5 text-center text-xs text-(--text-secondary)">
              {brokers.length ? 'No matching brokers' : 'No saved brokers'}
            </li>
          )}
          {filtered.map(broker => {
            const selected = broker.id === active?.id;
            const action = selected && session.live ? status === 'connected' ? 'Disconnect' : 'Cancel connection to' : 'Connect to';
            const url = brokerUrl(broker);
            return (
              <li key={broker.id} className={cn(
                'group relative flex items-center rounded-lg',
                selected ? 'bg-(--accent-soft)' : 'hover:bg-(--bg-tertiary)',
              )}>
                <button
                  onClick={() => onSelect(broker)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2.5 text-left"
                  aria-label={`${action} ${broker.name}`}
                  title={`${action} ${broker.name}\n${url}`}
                >
                  <span className={cn('relative grid size-8 shrink-0 place-items-center rounded-lg border',
                    selected ? 'border-transparent bg-(--bg-secondary) text-(--accent)' : 'text-(--text-secondary)')}>
                    <Server size={16} />
                    <span className={cn(
                      'absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-(--bg-secondary)',
                      selected && status === 'connected' ? 'bg-(--success)' :
                      selected && status === 'connecting' ? 'bg-(--warning)' :
                      selected && status === 'error' ? 'bg-(--danger)' : 'bg-(--text-tertiary)',
                    )} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate pr-14 text-[13px] font-semibold">{broker.name}</span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-(--text-secondary)">{url}</span>
                  </span>
                </button>
                <div className="row-actions absolute right-1 top-1 flex">
                  <button className="nx-icon size-7" title="Edit broker" aria-label={`Edit ${broker.name}`} onClick={() => onEdit(broker)}>
                    <Pencil size={13} />
                  </button>
                  <button
                    className="nx-icon size-7 hover:text-(--danger)"
                    title="Delete broker"
                    aria-label={`Delete ${broker.name}`}
                    onClick={async () => {
                      if (await confirm('Delete broker', `Delete “${broker.name}” and its saved subscriptions?`, 'Delete')) {
                        deleteBroker(broker.id);
                      }
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {active && <SubscriptionPanel key={active.id} {...session} />}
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
        <CheckUpdates notify={notify} />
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
