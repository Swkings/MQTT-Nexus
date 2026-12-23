import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChartNoAxesCombined, Check, Ellipsis, Eraser, FileJson, Filter, KeyRound, List, ListFilter, WrapText, X } from 'lucide-react';
import {
  comparePayloads, formatPayload, parsePayload,
  type Field, type Payload, type PayloadLine,
} from '../lib/messages';
import { cn } from '../lib/utils';
import { CopyButton } from './CopyButton';
import { IconButton } from './IconButton';
import { JsonText } from './JsonText';
import { SearchField } from './SearchField';

type ViewMode = 'latest' | 'inline' | 'split' | 'raw';

interface Monitoring {
  charts?: Field[];
  toggleChart?: (field: Field) => void;
}

interface DiffViewerProps extends Monitoring {
  payload: Payload;
  previousPayload?: string;
  compact?: boolean;
}

function FieldActions({ field, charts, toggleChart }: Monitoring & { field: Field }) {
  const [open, setOpen] = useState(false);
  const { path, keys, value } = field;
  const key = keys[keys.length - 1];
  const active = charts?.some(chart => chart.path === path);
  const scalar = value !== null && typeof value !== 'object';

  return (
    <span
      className="relative ml-auto flex shrink-0 items-center gap-0.5 pl-1"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {toggleChart && scalar && (
        <button
          type="button"
          onClick={() => toggleChart(field)}
          className={cn('rounded-md p-1 hover:bg-(--accent-soft) hover:text-(--accent)', active ? 'bg-(--accent-soft) text-(--accent)' : 'text-(--text-secondary)')}
          title={active ? `Stop monitoring ${path}` : `Monitor ${path}`}
          aria-pressed={active}
        >
          <ChartNoAxesCombined size={14} />
        </button>
      )}
      <button
        type="button"
        title={`Copy options for ${path}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="rounded-md p-1 text-(--text-secondary) [@media(hover:hover)_and_(pointer:fine)]:hidden"
      >
        <Ellipsis size={14} />
      </button>
      <span className={cn('row-actions', open
        ? 'absolute right-6 z-10 flex rounded-md border bg-(--bg-primary) shadow-sm'
        : 'hidden [@media(hover:hover)_and_(pointer:fine)]:flex')}>
        <CopyButton title={`Copy key and value: ${path}`} text={() => JSON.stringify({ [key]: value }, null, 2)} />
        <CopyButton title={`Copy key: ${path}`} text={key} icon={KeyRound} />
        <CopyButton title={`Copy value: ${path}`} text={() => typeof value === 'string' ? value : JSON.stringify(value, null, 2)} icon={FileJson} />
      </span>
    </span>
  );
}

interface FieldPickerProps {
  fields: Field[];
  selected: Field[];
  onChange: (fields: Field[]) => void;
  onClose: () => void;
}

function FieldPicker({ fields, selected, onChange, onClose }: FieldPickerProps) {
  const [search, setSearch] = useState('');
  const visible = fields.filter(field => field.path.toLowerCase().includes(search.toLowerCase()));
  const chosen = new Set(selected.map(field => field.path));

  return (
    <div
      className="max-h-1/2 shrink-0 overflow-y-auto border-b p-2"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-1">
        <div className="-mx-3 min-w-0 flex-1">
          <SearchField label="Search fields" autoFocus value={search} onChange={setSearch} />
        </div>
        <IconButton icon={Eraser} label="Clear selected fields" disabled={!selected.length} onClick={() => onChange([])} />
        <IconButton icon={X} label="Close fields" onClick={onClose} />
      </div>
      <div className="custom-scrollbar mt-2 flex max-h-[min(18vh,9rem)] flex-wrap gap-1 overflow-auto">
        {visible.map(field => {
          const active = chosen.has(field.path);
          return (
            <button
              key={field.path}
              type="button"
              className={cn('inline-flex max-w-full items-center gap-1 rounded-md px-2 py-1 font-mono break-all hover:text-(--accent)',
                active ? 'bg-(--accent-soft) text-(--accent)' : 'bg-(--bg-tertiary) text-(--text-secondary)')}
              aria-pressed={active}
              onClick={() => onChange(active ? selected.filter(item => item.path !== field.path) : [...selected, field])}
            >
              {active && <Check size={13} />}
              {field.path}
            </button>
          );
        })}
        {!visible.length && <span className="p-1 text-(--text-secondary)">No matching fields</span>}
      </div>
    </div>
  );
}

const modeLabels = { latest: 'Latest', inline: 'Inline', split: 'Split', raw: 'Raw' };
const ROW_BATCH = 120;

export const DiffViewer = memo(function DiffViewer({
  payload, previousPayload, compact = false, charts, toggleChart,
}: DiffViewerProps) {
  const [wrap, setWrap] = useState(true);
  const [mode, setMode] = useState<ViewMode>(compact ? 'latest' : 'inline');
  const [selected, setSelected] = useState<Field[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [showOnly, setShowOnly] = useState(false);
  const [limit, setLimit] = useState(ROW_BATCH);
  const showMore = useRef<HTMLButtonElement>(null);
  const hasPrevious = previousPayload !== undefined;
  const compare = hasPrevious && (mode === 'inline' || mode === 'split');
  const filtered = showOnly && selected.length > 0 && mode !== 'raw';
  const lines = useMemo(() => formatPayload(payload, [], compare), [payload, compare]);
  const fields = useMemo(() => lines.flatMap(line => line.field ? [line.field] : []), [lines]);
  const latest = useMemo(() => filtered ? formatPayload(payload, selected) : lines, [filtered, lines, payload, selected]);
  const previous = useMemo(() =>
    compare ? formatPayload(parsePayload(previousPayload), filtered ? selected : [], !filtered) : [],
  [compare, previousPayload, filtered, selected]);
  const rows = useMemo(() =>
    compare ? comparePayloads(previous, latest) : latest.map(line => ({ latest: line, previous: undefined, changed: false })),
  [compare, previous, latest]);
  const split = compare && mode === 'split';
  const modes: ViewMode[] = compact ? ['latest', 'raw', 'inline'] : ['latest', 'inline', 'split', 'raw'];
  const copyLatest = () => mode === 'raw' ? payload.raw : latest.map(line => line.text).join('\n');
  const moreRows = mode !== 'raw' && rows.length > limit;

  // Large arrays can have thousands of fields. Grow the DOM as the user
  // scrolls, while search, comparison and copying still use the entire payload.
  useEffect(() => {
    const target = showMore.current;
    if (!target || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit(current => current + ROW_BATCH);
    }, { root: target.parentElement, rootMargin: '240px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [moreRows, limit]);

  function renderLine(line: PayloadLine | undefined, number: number, sign = '') {
    if (!line) return <div className="bg-(--bg-secondary)" />;
    return (
      <div className={cn(
        'group flex min-h-[22px] min-w-0 items-start pr-2 hover:bg-(--bg-tertiary)',
        sign === '+' && 'bg-emerald-500/10',
        sign === '-' && 'bg-rose-500/10',
      )}>
        <span aria-hidden="true" data-line={number} className="nx-line-number self-stretch group-hover:text-(--text-primary)" />
        {compare && (
          <span aria-hidden="true" className={cn('w-4 shrink-0 text-center select-none', sign === '+' ? 'text-(--success)' : 'text-(--danger)')}>
            {sign}
          </span>
        )}
        <span className={cn(!compare && 'pl-3', wrap ? 'min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]' : 'shrink-0 whitespace-pre')}>
          {payload.kind === 'JSON' || line.field ? <JsonText text={line.text} /> : line.text}
        </span>
        {line.field && <FieldActions field={line.field} charts={charts} toggleChart={toggleChart} />}
      </div>
    );
  }

  let previousLine = 0;
  let latestLine = 0;
  return (
    <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-lg border bg-(--bg-primary) text-xs',
      compact ? 'max-h-[min(70vh,32rem)]' : 'min-h-40 flex-1')}>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-(--bg-secondary) p-1.5">
        <div role="group" aria-label="Message view" className="flex items-center gap-0.5">
          {modes.map(value => {
            const label = compact && value === 'latest' ? 'Formatted' : compact && value === 'inline' ? 'Diff' : modeLabels[value];
            const disabled = !hasPrevious && (value === 'inline' || value === 'split');
            const active = !compare && mode !== 'raw' ? value === 'latest' : mode === value;
            return (
              <button
                key={value}
                type="button"
                disabled={disabled}
                title={disabled ? 'Waiting for a previous message' : label}
                aria-pressed={active}
                className={cn('rounded-md px-2 py-1.5 font-medium disabled:opacity-45', active
                  ? 'bg-(--accent-soft) text-(--accent)'
                  : 'text-(--text-secondary) enabled:hover:bg-(--bg-tertiary)')}
                onClick={() => setMode(value)}
              >{label}</button>
            );
          })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {mode !== 'raw' && (fields.length > 0 || selected.length > 0) && (
            <>
              <IconButton icon={Filter} label="Filter JSON fields"
                title={selected.length ? `Filter JSON fields (${selected.length} selected)` : 'Filter JSON fields'}
                aria-expanded={showPicker}
                className={cn((showPicker || selected.length > 0) && 'bg-(--accent-soft) text-(--accent)')}
                onClick={() => setShowPicker(!showPicker)} />
              {selected.length > 0 && (
                <IconButton icon={filtered ? List : ListFilter} label={filtered ? 'Show all fields' : 'Show selected fields only'}
                  aria-pressed={filtered} className="aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent)"
                  onClick={() => setShowOnly(!showOnly)} />
              )}
            </>
          )}
          <IconButton icon={WrapText} label="Wrap long lines" aria-pressed={wrap} onClick={() => setWrap(!wrap)}
            className="aria-pressed:bg-(--accent-soft) aria-pressed:text-(--accent)" />
          {!split && <CopyButton title="Copy payload" className="nx-icon" text={copyLatest} />}
        </div>
      </div>
      {showPicker && mode !== 'raw' && (
        <FieldPicker
          fields={fields}
          selected={selected}
          onChange={items => { setSelected(items); if (!items.length) setShowOnly(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
      <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
        {mode === 'raw' ? (
          <pre className={cn('nx-code p-3', wrap && 'whitespace-pre-wrap [overflow-wrap:anywhere]')}>{payload.raw}</pre>
        ) : (
          <div className={cn('nx-code py-2 select-text', !wrap && 'w-max',
            split ? 'grid min-w-[max(100%,40rem)] grid-cols-2 pt-0 [&>*:nth-child(odd)]:border-r' : 'min-w-full')}>
            {split && (
              <>
                <div className="sticky top-0 z-10 flex items-center justify-between border-r border-(--border-primary) bg-(--bg-tertiary) px-3 py-1 font-sans">
                  Previous <CopyButton title="Copy previous payload" text={() => previous.map(line => line.text).join('\n')} />
                </div>
                <div className="sticky top-0 z-10 flex items-center justify-between bg-(--bg-tertiary) px-3 py-1 font-sans">
                  Latest <CopyButton title="Copy latest payload" text={copyLatest} />
                </div>
              </>
            )}
            {rows.slice(0, limit).map(({ previous, latest, changed }, i) => {
              if (previous) previousLine++;
              if (latest) latestLine++;
              return (
                <Fragment key={i}>
                  {(split || (changed && previous)) && renderLine(previous, previousLine, changed ? '-' : '')}
                  {(split || latest) && renderLine(latest, latestLine, changed ? '+' : '')}
                </Fragment>
              );
            })}
          </div>
        )}
        {moreRows && (
          <button ref={showMore} type="button" className="w-full p-2 text-(--accent)" onClick={() => setLimit(limit + ROW_BATCH)}>
            Show more lines
          </button>
        )}
      </div>
    </div>
  );
});
