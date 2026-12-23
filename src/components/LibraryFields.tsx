import { useId, useState } from 'react';
import { Eye, EyeOff, Pencil, Trash2 } from 'lucide-react';
import { useConfirm } from '../contexts/ConfirmContext';
import { cn } from '../lib/utils';
import type { LibraryItem } from '../lib/brokerForm';

export const labelClass = 'block min-w-0 text-xs font-medium text-(--text-secondary)';
export const fieldClass = 'nx-input mt-1.5 block w-full min-w-0 font-normal';

export function PasswordField({ value, onChange }: { value: string; onChange: (password: string) => void }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const title = visible ? 'Hide password' : 'Show password';
  return (
    <div
      className="min-w-0"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false);
      }}
    >
      <label htmlFor={id} className={labelClass}>Password</label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name="password"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={event => onChange(event.target.value)}
          className="nx-input block w-full min-w-0 pr-10"
          autoComplete="new-password"
        />
        <button
          type="button"
          className="nx-icon absolute inset-y-0 right-0.5 my-auto"
          aria-label={title}
          title={title}
          onClick={() => setVisible(previous => !previous)}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

interface LibraryListProps {
  items: LibraryItem[];
  onDelete: (id: string) => void;
  onSelect: (item: LibraryItem) => void;
  editingId?: string;
  action: 'Edit' | 'Use';
}

export function LibraryList({ items, onDelete, onSelect, editingId, action }: LibraryListProps) {
  const confirm = useConfirm();
  if (!items.length) {
    return <p className="py-8 text-center text-sm text-(--text-secondary)">No items saved yet.</p>;
  }
  return (
    <ul className="divide-y divide-(--border-primary)">
      {items.map(item => {
        const detail = 'host' in item ? item.host : 'topics' in item ? item.topics.join(', ') : item.username || 'Password saved';
        return (
          <li
            key={item.id}
            className={cn(
              'flex items-center gap-1 rounded-md px-1.5 hover:bg-(--bg-tertiary)',
              editingId === item.id && 'bg-(--accent-soft)',
            )}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 px-1 py-2 text-left"
              onClick={() => onSelect(item)}
              aria-label={`${action} ${item.alias}`}
              title={`${item.alias}\n${detail}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{item.alias}</span>
                <span className="block truncate text-xs text-(--text-secondary)">{detail}</span>
              </span>
              {action === 'Edit' && <Pencil className="size-3.5 text-(--text-secondary)" />}
            </button>
            <button
              type="button"
              className="nx-icon hover:text-(--danger)"
              aria-label={`Delete ${item.alias}`}
              title={`Delete ${item.alias}`}
              onClick={async () => {
                if (await confirm('Delete library item', `Delete “${item.alias}” from the library?`, 'Delete')) {
                  onDelete(item.id);
                }
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
