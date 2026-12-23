import { Search, X } from 'lucide-react';
import { useRef } from 'react';

interface SearchFieldProps {
  label: string;
  autoFocus?: boolean;
  value: string;
  onChange: (value: string) => void;
}

export function SearchField({ label, value, onChange, autoFocus = false }: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative mx-3">
      <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-(--text-tertiary)" />
      <input
        type="search"
        autoFocus={autoFocus}
        data-initial-focus={autoFocus || undefined}
        ref={input}
        className="nx-input h-[34px] w-full px-8"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation();
            onChange('');
          }
        }}
      />
      {value && (
        <button className="nx-icon absolute right-0 top-px" aria-label="Clear search" onClick={() => {
          onChange('');
          input.current?.focus();
        }}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}
