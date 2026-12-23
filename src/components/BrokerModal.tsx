import { useState, type FormEvent } from 'react';
import { Library, List, Pencil, Server, X } from 'lucide-react';
import type { BrokerConfig, SavedHost, SavedCredential, SavedTopicTemplate } from '../types';
import { cn } from '../lib/utils';
import { desktop } from '../lib/desktop';
import { isValidTopicFilter, requiresManualSubscription } from '../lib/topics';
import {
  addBrokerTopics, brokerDraft, changeProtocol, formatFilters, parseBroker, parseFilters, protocols,
  type BrokerDraft, type LibraryItem, type LibraryKind, type Protocol,
} from '../lib/brokerForm';
import { FormDialog } from './FormDialog';
import { fieldClass, labelClass, PasswordField, TopicFilters } from './LibraryFields';
import { LibraryPicker } from './LibraryPicker';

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
  const [editText, setEditText] = useState(!draft.topics);
  const filters = parseFilters(draft.topics);
  const isWebSocket = draft.protocol.startsWith('ws');

  const library = {
    hosts: { label: 'Hosts', items: savedHosts, remove: props.onDeleteHost },
    credentials: { label: 'Credentials', items: savedCredentials, remove: props.onDeleteCredential },
    topics: { label: 'Topics', items: savedTopicTemplates, remove: props.onDeleteTopicTemplate },
  };

  function update(changes: Partial<BrokerDraft>) {
    setDraft(previous => ({ ...previous, ...changes }));
    setError('');
  }

  function applyItem(item: LibraryItem) {
    if ('host' in item) update({ host: item.host });
    else if ('topics' in item) {
      update(addBrokerTopics(draft, item.topics));
      setEditText(false);
    } else update({ username: item.username ?? '', password: item.password ?? '' });
  }

  function saveItem(item: LibraryItem) {
    if ('host' in item) props.onSaveHost(item);
    else if ('topics' in item) props.onSaveTopicTemplate(item);
    else props.onSaveCredential(item);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseBroker(draft);
    if ('error' in result) {
      setError(result.error);
      if (result.field === 'topics') setEditText(true);
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>(`[name="${result.field}"]`)?.focus());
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
        aria-label={label}
        className="-my-1 inline-flex min-h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-(--accent) hover:bg-(--accent-soft)"
      >
        <Library className="size-3.5" />
        {label} <span className="nx-count">{items.length}</span>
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
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <h3 className="mr-auto text-[13px] font-semibold">Broker topics <span className="nx-count">{filters.length}</span></h3>
                {filters.length > 0 && (
                  <button type="button" className="nx-icon -my-1 h-7 w-auto gap-1 px-1 text-xs hover:text-(--accent)"
                    title={editText ? 'Show list' : 'Edit as text'} onClick={() => setEditText(!editText)}>
                    {editText ? <List size={14} /> : <Pencil size={13} />}
                    <span className="max-sm:sr-only">{editText ? 'Show list' : 'Edit as text'}</span>
                  </button>
                )}
                {libraryButton('topics')}
              </div>
              {editText || !filters.length ? (
                <TopicFilters id="broker-topics" value={draft.topics}
                  onChange={topics => { setEditText(true); update({ topics }); }}
                  hint="Typed topics default to Auto. Choose Show list to change this." />
              ) : (
                <BrokerTopicList filters={filters} inactiveTopics={draft.inactiveTopics} update={update} />
              )}
            </section>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-(--border-primary) px-4 py-3 sm:px-5">
            {error && <p role="alert" className="mr-auto min-w-44 flex-1 text-xs text-(--danger)">{error}</p>}
            <button type="button" className="nx-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="nx-primary">{initialData ? 'Save Changes' : 'Add Broker'}</button>
          </footer>
        </form>
      </FormDialog>

      {picker && (
        <LibraryPicker
          kind={picker}
          topicListId="broker-topic-list"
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

interface BrokerTopicListProps {
  filters: string[];
  inactiveTopics: string[];
  update: (changes: Partial<BrokerDraft>) => void;
}

function BrokerTopicList({ filters, inactiveTopics, update }: BrokerTopicListProps) {
  const inactive = new Set(inactiveTopics);

  function remove(topic: string) {
    update({
      topics: formatFilters(filters.filter(value => value !== topic)),
      inactiveTopics: inactiveTopics.filter(value => value !== topic),
    });
  }

  function setAutomatic(topic: string, enabled: boolean) {
    update({ inactiveTopics: enabled ? inactiveTopics.filter(value => value !== topic) : [...inactiveTopics, topic] });
  }

  return (
    <>
      <ul id="broker-topic-list" aria-label="Broker topics" className="max-h-40 divide-y overflow-y-auto rounded-lg border bg-(--input)">
        {filters.map(topic => (
          <li key={topic} data-topic={topic} className="flex items-center gap-2 py-0.5 pr-1 pl-3 text-xs">
            <code className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap">{topic}</code>
            {!isValidTopicFilter(topic) ? <span className="text-(--danger)">Invalid</span>
              : requiresManualSubscription(topic) ? <span className="nx-count text-(--warning)">Manual</span> : (
                <label className="flex cursor-pointer items-center gap-1.5 text-(--text-secondary)">
                  <input type="checkbox" className="accent-(--action)" aria-label={`Subscribe to ${topic} on connect`}
                    checked={!inactive.has(topic)} onChange={event => setAutomatic(topic, event.target.checked)} />
                  Auto
                </label>
              )}
            <button type="button" className="nx-icon size-7 hover:text-(--danger)"
              aria-label={`Remove ${topic} from broker`} title="Remove from broker" onClick={() => remove(topic)}>
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs leading-5 text-(--text-secondary)">
        Check Auto to subscribe on connect. Other topics stay available in Subscriptions.
      </p>
    </>
  );
}
