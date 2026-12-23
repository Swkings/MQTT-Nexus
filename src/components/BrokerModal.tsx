import { useState, type FormEvent } from 'react';
import { Library, Server } from 'lucide-react';
import type { BrokerConfig, SavedHost, SavedCredential, SavedTopicTemplate } from '../types';
import { cn } from '../lib/utils';
import { desktop } from '../lib/desktop';
import {
  brokerDraft, changeProtocol, formatFilters, parseBroker, parseLibraryItem, protocols,
  type BrokerDraft, type LibraryItem, type LibraryKind, type Protocol,
} from '../lib/brokerForm';
import { FormDialog } from './FormDialog';
import { fieldClass, labelClass, LibraryList, PasswordField, TopicFilters } from './LibraryFields';
import { TemplateSelect, TopicTemplates } from './TopicTemplates';

interface BrokerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (broker: BrokerConfig | Omit<BrokerConfig, 'id'>) => void;
  initialData?: BrokerConfig | null;
  savedHosts: SavedHost[];
  onSaveHost: (host: SavedHost) => void;
  onDeleteHost: (id: string) => void;
  savedCredentials: SavedCredential[];
  onSaveCredential: (cred: SavedCredential) => void;
  onDeleteCredential: (id: string) => void;
  savedTopicTemplates: SavedTopicTemplate[];
  onSaveTopicTemplate: (template: SavedTopicTemplate) => void;
  onDeleteTopicTemplate: (id: string) => void;
}

export function BrokerModal(props: BrokerModalProps) {
  return props.isOpen ? <BrokerEditor key={props.initialData?.id} {...props} /> : null;
}

function BrokerEditor(props: BrokerModalProps) {
  const { onClose, onSave, initialData, savedHosts, savedCredentials, savedTopicTemplates } = props;
  const [draft, setDraft] = useState(() => brokerDraft(initialData, !!desktop));
  const [error, setError] = useState('');
  const [picker, setPicker] = useState<LibraryKind | null>(null);
  const [appliedId, setAppliedId] = useState('');
  const applied = savedTopicTemplates.find(item => item.id === appliedId);
  const selected = applied ?? savedTopicTemplates.find(item => formatFilters(item.topics) === draft.topics);
  const isWebSocket = draft.protocol.startsWith('ws');

  const library = {
    hosts: { label: 'Hosts', items: savedHosts, remove: props.onDeleteHost },
    credentials: { label: 'Credentials', items: savedCredentials, remove: props.onDeleteCredential },
    topics: { label: savedTopicTemplates.length ? 'Templates' : 'New template', items: savedTopicTemplates },
  };

  function update(changes: Partial<BrokerDraft>) {
    setDraft(previous => ({ ...previous, ...changes }));
    setError('');
  }

  function applyItem(item: LibraryItem) {
    if ('host' in item) update({ host: item.host });
    else if (!('topics' in item)) update({ username: item.username ?? '', password: item.password ?? '' });
    setPicker(null);
  }

  function saveItem(item: LibraryItem) {
    if ('host' in item) props.onSaveHost(item);
    else if (!('topics' in item)) props.onSaveCredential(item);
    setPicker(null);
  }

  function fillFilters(topics: string, id: string) {
    update({ topics });
    setAppliedId(id);
    requestAnimationFrame(() => document.getElementById('broker-topics')?.focus());
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseBroker(draft);
    if ('error' in result) {
      setError(result.error);
      event.currentTarget.querySelector<HTMLElement>(`[name="${result.field}"]`)?.focus();
      return;
    }
    onSave(initialData ? { id: initialData.id, ...result.value } : result.value);
    onClose();
  }

  function libraryButton(kind: LibraryKind) {
    const { label, items } = library[kind];
    return (
      <button
        type="button"
        onClick={() => setPicker(kind)}
        aria-haspopup="dialog"
        aria-label={kind === 'topics' ? 'Topic templates' : undefined}
        className="-my-1 inline-flex min-h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-(--accent) hover:bg-(--accent-soft)"
      >
        <Library className="size-3.5" />
        {label} {kind !== 'topics' && <span className="nx-count">{items.length}</span>}
      </button>
    );
  }

  return (
    <>
      <FormDialog title={initialData ? 'Edit broker connection' : 'Add broker connection'} icon={Server} onClose={onClose}>
        <form className="flex min-h-0 flex-col" onSubmit={save} autoComplete="off" noValidate>
          <div className="min-h-0 space-y-3 overflow-y-auto p-4 sm:px-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                Connection name
                <input
                  name="name"
                  data-initial-focus
                  className={fieldClass}
                  value={draft.name}
                  onChange={event => update({ name: event.target.value })}
                  placeholder="My production broker"
                  required
                />
              </label>
              <label className={labelClass}>
                Client ID
                <input
                  name="clientId"
                  className={fieldClass}
                  value={draft.clientId}
                  onChange={event => update({ clientId: event.target.value })}
                  placeholder="Generate automatically"
                  spellCheck={false}
                />
              </label>
              <label className={cn(labelClass, !isWebSocket && 'sm:col-span-2')}>
                Protocol
                <select
                  name="protocol"
                  className={fieldClass}
                  value={draft.protocol}
                  onChange={event => update(changeProtocol(draft, event.target.value as Protocol))}
                >
                  {Object.entries(protocols).map(([value, { label }]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              {isWebSocket && (
                <label className={labelClass}>
                  Path
                  <input
                    name="path"
                    className={fieldClass}
                    value={draft.path}
                    onChange={event => update({ path: event.target.value })}
                    placeholder="/"
                    spellCheck={false}
                  />
                </label>
              )}
              {!desktop && !isWebSocket && (
                <p role="status" className="text-xs text-(--text-secondary) sm:col-span-2">
                  TCP connections require the desktop app. For the browser, use ws:// or wss://.
                </p>
              )}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-x-1">
                  <label htmlFor="broker-host" className={labelClass}>Host</label>
                  {libraryButton('hosts')}
                </div>
                <input
                  id="broker-host"
                  name="host"
                  className={fieldClass}
                  value={draft.host}
                  onChange={event => update({ host: event.target.value })}
                  placeholder="broker.emqx.io"
                  spellCheck={false}
                  required
                />
              </div>
              <label className={labelClass}>
                Port
                <input
                  name="port"
                  className={fieldClass}
                  type="number"
                  min={1}
                  max={65535}
                  value={draft.port}
                  onChange={event => update({ port: event.target.value })}
                  required
                />
              </label>
            </div>

            <section className="space-y-3 border-t border-(--border-primary) pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold">Authentication</h3>
                {libraryButton('credentials')}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  Username
                  <input
                    name="username"
                    className={fieldClass}
                    value={draft.username}
                    onChange={event => update({ username: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <PasswordField value={draft.password} onChange={password => update({ password })} />
              </div>
            </section>

            <section className="border-t pt-4">
              <TopicFilters
                id="broker-topics"
                label="Default topic subscriptions"
                action={
                  <div className="flex min-w-0 max-w-full items-center gap-1">
                    {savedTopicTemplates.length > 0 && (
                      <div className="min-w-0 max-w-48">
                        <TemplateSelect templates={savedTopicTemplates} value={selected?.id ?? ''}
                          onSelect={item => fillFilters(formatFilters(item.topics), item.id)} />
                      </div>
                    )}
                    {libraryButton('topics')}
                  </div>
                }
                template={applied?.alias}
                value={draft.topics}
                onChange={topics => { update({ topics }); setAppliedId(''); }}
              />
            </section>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-(--border-primary) px-4 py-3 sm:px-5">
            {error && <p role="alert" className="mr-auto min-w-44 flex-1 text-xs text-(--danger)">{error}</p>}
            <button type="button" className="nx-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="nx-primary">{initialData ? 'Save Changes' : 'Add Broker'}</button>
          </footer>
        </form>
      </FormDialog>

      {picker === 'topics' ? (
        <TopicTemplates
          target={{ draft: draft.topics, selectedId: selected?.id, onUse: fillFilters }}
          templates={savedTopicTemplates}
          onSave={props.onSaveTopicTemplate}
          onDelete={props.onDeleteTopicTemplate}
          onClose={() => setPicker(null)}
        />
      ) : picker && (
        <LibraryPicker
          kind={picker}
          draft={draft}
          items={library[picker].items}
          onSelect={applyItem}
          onSave={saveItem}
          onDelete={library[picker].remove}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}

interface LibraryPickerProps {
  kind: Exclude<LibraryKind, 'topics'>;
  draft: BrokerDraft;
  items: LibraryItem[];
  onSelect: (item: LibraryItem) => void;
  onSave: (item: LibraryItem) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

function LibraryPicker({ kind, draft, items, onSelect, onSave, onDelete, onClose }: LibraryPickerProps) {
  const [alias, setAlias] = useState('');
  const [error, setError] = useState('');
  const label = kind === 'hosts' ? 'host' : 'credentials';
  const title = kind === 'hosts' ? 'Saved hosts' : 'Saved credentials';

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseLibraryItem(kind, { ...draft, alias }, items);
    if ('error' in result) setError(result.error);
    else onSave(result.value);
  }

  return (
    <FormDialog title={title} icon={Library} onClose={onClose} className="max-w-md">
      <div className="min-h-0 overflow-y-auto">
        <div className="max-h-[40dvh] overflow-y-auto px-3 py-1">
          <LibraryList items={items} onSelect={onSelect} onDelete={onDelete} action="Use" />
        </div>
        <form onSubmit={save} className="space-y-2 border-t border-(--border-primary) p-4">
          <label className={labelClass} htmlFor="library-alias">Save current {label} as</label>
          <div className="flex items-center gap-2">
            <input
              id="library-alias"
              data-initial-focus
              className="nx-input min-w-0 flex-1"
              value={alias}
              onChange={event => { setAlias(event.target.value); setError(''); }}
              autoComplete="off"
              placeholder="Name"
            />
            <button type="submit" className="nx-primary" disabled={!alias.trim()}>Save</button>
          </div>
          {error && <p role="alert" className="text-xs text-(--danger)">{error}</p>}
        </form>
      </div>
    </FormDialog>
  );
}
