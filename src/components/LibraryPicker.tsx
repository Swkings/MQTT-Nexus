import { useState, type FormEvent, type ReactNode } from 'react';
import { Library, Plus } from 'lucide-react';
import { parseFilters, parseLibraryItem, type LibraryDraft, type LibraryItem, type LibraryKind } from '../lib/brokerForm';
import { FormDialog } from './FormDialog';
import { labelClass, LibraryList, TopicFilters } from './LibraryFields';
import { SearchField } from './SearchField';

interface LibraryPickerProps {
  kind: LibraryKind;
  draft: Omit<LibraryDraft, 'alias' | 'id'>;
  items: LibraryItem[];
  onSelect: (item: LibraryItem) => void;
  onSave: (item: LibraryItem) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  children?: ReactNode;
  topicListId?: string;
}

const labels = {
  hosts: { title: 'Saved hosts', label: 'host' },
  credentials: { title: 'Saved credentials', label: 'credentials' },
  topics: { title: 'Saved topics', label: 'topics' },
};

export function LibraryPicker({
  kind, draft, items, onSelect, onSave, onDelete, onClose, children, topicListId,
}: LibraryPickerProps) {
  const [alias, setAlias] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [topics, setTopics] = useState(draft.topics ?? '');
  const { label, title } = labels[kind];
  const pickingTopics = kind === 'topics';
  const configured = pickingTopics ? new Set(parseFilters(draft.topics ?? '')) : undefined;
  const search = query.trim().toLowerCase();
  const matches = !search ? items : items.filter(item =>
    item.alias.toLowerCase().includes(search) ||
    ('topics' in item && item.topics.some(topic => topic.toLowerCase().includes(search))));

  function select(item: LibraryItem) {
    onSelect(item);
    onClose();
    if (topicListId && 'topics' in item) {
      const added = item.topics.find(topic => !configured?.has(topic)) ?? item.topics[0];
      // Wait for the picker to restore focus and the selected row to mount.
      requestAnimationFrame(() => {
        const rows = document.getElementById(topicListId)?.querySelectorAll<HTMLElement>('[data-topic]');
        if (rows) [...rows].find(row => row.dataset.topic === added)?.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseLibraryItem(kind, { ...draft, alias, topics }, items);
    if ('error' in result) return setError(result.error);
    onSave(result.value);
    if ('topics' in result.value) select(result.value);
    else onClose();
  }

  const saveForm = (
    <form onSubmit={save} className="space-y-2">
      {pickingTopics && (
        <TopicFilters id="library-topics" label="Topic filters" value={topics}
          onChange={text => { setTopics(text); setError(''); }} />
      )}
      <label className={labelClass} htmlFor="library-alias">
        {pickingTopics ? 'Name (optional)' : `Save current ${label} as`}
      </label>
      <div className="flex items-center gap-2">
        <input
          id="library-alias"
          data-initial-focus={kind === 'topics' ? undefined : true}
          className="nx-input min-w-0 flex-1"
          value={alias}
          onChange={event => { setAlias(event.target.value); setError(''); }}
          autoComplete="off"
          placeholder="Name"
        />
        <button type="submit" className="nx-primary" disabled={pickingTopics ? !topics : !alias.trim()}>
          {pickingTopics ? 'Save and add' : 'Save'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-(--danger)">{error}</p>}
    </form>
  );

  return (
    <FormDialog title={title} icon={Library} onClose={onClose} className="max-w-md">
      <div className="min-h-0 overflow-y-auto">
        {pickingTopics && items.length > 0 && (
          <div className="pt-3 pb-1">
            <SearchField label="Search saved topics" value={query} onChange={setQuery} autoFocus />
          </div>
        )}
        {children}
        <div className="max-h-[40dvh] overflow-y-auto px-3 py-1">
          {search && !matches.length ? (
            <p role="status" className="py-6 text-center text-sm text-(--text-secondary)">No matching topics.</p>
          ) : (
            <LibraryList items={matches} action="Use" onDelete={onDelete} configured={configured} topicSearch={search}
              onSelect={select} />
          )}
        </div>
        <div className="border-t p-4">
          {pickingTopics && items.length ? (
            <details>
              <summary className="flex cursor-pointer items-center gap-1 text-xs font-medium text-(--accent)">
                <Plus size={14} /> Save topics to library
              </summary>
              <div className="pt-3">{saveForm}</div>
            </details>
          ) : saveForm}
        </div>
      </div>
    </FormDialog>
  );
}
