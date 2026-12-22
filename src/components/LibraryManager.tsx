import { useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent, type SetStateAction } from 'react';
import { Hash, KeyRound, Library, Plus, Server } from 'lucide-react';
import type { SavedCredential, SavedHost, SavedTopicTemplate } from '../types';
import { formatFilters, parseLibraryItem, type LibraryDraft, type LibraryItem, type LibraryKind } from '../lib/brokerForm';
import { cn } from '../lib/utils';
import { FormDialog } from './FormDialog';
import { fieldClass, labelClass, LibraryList, PasswordField } from './LibraryFields';

interface LibraryManagerProps {
  isOpen: boolean;
  onClose: () => void;
  hosts: SavedHost[];
  setHosts: Dispatch<SetStateAction<SavedHost[]>>;
  credentials: SavedCredential[];
  setCredentials: Dispatch<SetStateAction<SavedCredential[]>>;
  topicTemplates: SavedTopicTemplate[];
  setTopicTemplates: Dispatch<SetStateAction<SavedTopicTemplate[]>>;
}

const categories = [
  { id: 'hosts', label: 'Hosts', icon: Server },
  { id: 'credentials', label: 'Credentials', icon: KeyRound },
  { id: 'topics', label: 'Topic templates', icon: Hash },
] as const;

function upsert<T extends LibraryItem>(items: T[], entry: T) {
  if (!items.some(item => item.id === entry.id)) return [...items, entry];
  return items.map(item => item.id === entry.id ? entry : item);
}

export function LibraryManager(props: LibraryManagerProps) {
  return props.isOpen ? <LibraryEditor {...props} /> : null;
}

function LibraryEditor({ onClose, hosts, setHosts, credentials, setCredentials, topicTemplates, setTopicTemplates }: LibraryManagerProps) {
  const [tab, setTab] = useState<LibraryKind>('hosts');
  const [drafts, setDrafts] = useState<Record<LibraryKind, LibraryDraft>>({
    hosts: { alias: '' }, credentials: { alias: '' }, topics: { alias: '' },
  });
  const [error, setError] = useState('');
  const aliasRef = useRef<HTMLInputElement>(null);
  const draft = drafts[tab];
  const items = { hosts, credentials, topics: topicTemplates }[tab];

  function replaceDraft(next: LibraryDraft) {
    setDrafts(previous => ({ ...previous, [tab]: next }));
    setError('');
  }

  function reset() {
    replaceDraft({ alias: '' });
    aliasRef.current?.focus();
  }

  function switchTab(next: LibraryKind) {
    setTab(next);
    setError('');
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    const count = categories.length;
    const index = {
      ArrowLeft: (current + count - 1) % count,
      ArrowRight: (current + 1) % count,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    switchTab(categories[index].id);
    document.getElementById(`library-tab-${categories[index].id}`)?.focus();
  }

  function edit(item: LibraryItem) {
    replaceDraft('topics' in item ? { ...item, topics: formatFilters(item.topics) } : item);
    aliasRef.current?.focus();
  }

  function remove(id: string) {
    if (tab === 'hosts') setHosts(previous => previous.filter(item => item.id !== id));
    else if (tab === 'credentials') setCredentials(previous => previous.filter(item => item.id !== id));
    else setTopicTemplates(previous => previous.filter(item => item.id !== id));
    if (draft.id === id) reset();
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseLibraryItem(tab, draft, items);
    if ('error' in result) {
      setError(result.error);
      event.currentTarget.querySelector<HTMLElement>(`[name="${result.field}"]`)?.focus();
      return;
    }
    const item = result.value;
    if ('host' in item) setHosts(previous => upsert(previous, item));
    else if ('topics' in item) setTopicTemplates(previous => upsert(previous, item));
    else setCredentials(previous => upsert(previous, item));
    reset();
  }

  return (
    <FormDialog title="Library Manager" icon={Library} onClose={onClose} className="max-w-2xl">
      <div
        role="tablist"
        aria-label="Library categories"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-(--border-primary) p-2 sm:px-4"
      >
        {categories.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id}
            id={`library-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="library-items"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => switchTab(id)}
            onKeyDown={event => navigate(event, index)}
            className={cn(
              'flex min-h-8 items-center gap-2 rounded-md px-2 text-xs font-medium sm:px-3 sm:text-[13px]',
              tab === id
                ? 'bg-(--accent-soft) text-(--accent)'
                : 'text-(--text-secondary) hover:bg-(--bg-tertiary)',
            )}
          >
            <Icon className="hidden size-3.5 sm:block" />{label}
          </button>
        ))}
      </div>
      <div
        id="library-items"
        role="tabpanel"
        aria-labelledby={`library-tab-${tab}`}
        className="grid min-h-0 gap-5 overflow-y-auto p-4 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:p-5"
      >
        <form onSubmit={save} className="min-w-0 space-y-3" autoComplete="off">
          <h3 className="text-[13px] font-semibold">{draft.id ? 'Edit item' : 'Add item'}</h3>
          <label className={labelClass}>
            Name
            <input
              ref={aliasRef}
              data-initial-focus
              name="alias"
              className={fieldClass}
              value={draft.alias}
              onChange={event => replaceDraft({ ...draft, alias: event.target.value })}
            />
          </label>
          {tab === 'hosts' && (
            <label className={labelClass}>
              Host
              <input
                name="host"
                className={fieldClass}
                value={draft.host ?? ''}
                onChange={event => replaceDraft({ ...draft, host: event.target.value })}
                placeholder="broker.example.com"
                spellCheck={false}
              />
            </label>
          )}
          {tab === 'credentials' && (
            <>
              <label className={labelClass}>
                Username
                <input
                  name="username"
                  className={fieldClass}
                  value={draft.username ?? ''}
                  onChange={event => replaceDraft({ ...draft, username: event.target.value })}
                />
              </label>
              <PasswordField
                key={draft.id ?? 'new'}
                value={draft.password ?? ''}
                onChange={password => replaceDraft({ ...draft, password })}
              />
            </>
          )}
          {tab === 'topics' && (
            <label className={labelClass}>
              Topic filters
              <textarea
                name="topics"
                className={cn(fieldClass, 'min-h-24 font-mono')}
                value={draft.topics ?? ''}
                onChange={event => replaceDraft({ ...draft, topics: event.target.value })}
                placeholder={'#\nfactory/+/status'}
                spellCheck={false}
              />
            </label>
          )}
          {error && <p role="alert" className="text-xs text-(--danger)">{error}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="submit" className="nx-primary">
              {!draft.id && <Plus className="size-3.5" />}
              {draft.id ? 'Save changes' : 'Add to library'}
            </button>
            {draft.id && <button type="button" onClick={reset} className="nx-button">Cancel</button>}
          </div>
        </form>
        <section className="min-w-0 border-t border-(--border-primary) pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
          <h3 className="mb-2 text-[13px] font-semibold">
            Saved {tab === 'topics' ? 'topic templates' : tab}
            <span className="ml-1 font-normal text-(--text-secondary)">({items.length})</span>
          </h3>
          <div className="max-h-[45dvh] overflow-y-auto">
            <LibraryList items={items} action="Edit" editingId={draft.id} onSelect={edit} onDelete={remove} />
          </div>
        </section>
      </div>
    </FormDialog>
  );
}
