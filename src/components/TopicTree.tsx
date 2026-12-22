import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder, FolderOpen, Hash, Layers, Star } from 'lucide-react';
import { cn } from '../lib/utils';
import { buildTopicTree, scrollToTopic, TOPIC_ROW_HEIGHT, topicWindow, visibleTopicRows, type TopicRow } from '../lib/topics';
import { SearchField } from './SearchField';

interface TopicTreeProps {
  messageCounts: Record<string, number>;
  topicNames?: string[];
  selectedTopic: string | null;
  onSelectTopic: (topic: string | null) => void;
  favorites: string[];
  onFavorite: (topic: string) => void;
}

function focusRow(list: HTMLDivElement, index: number) {
  const row = list.querySelector(`[data-row="${index}"]`);
  const button = row?.querySelector<HTMLButtonElement>('[data-select]:enabled') ?? row?.querySelector<HTMLButtonElement>('button:enabled');
  button?.focus({ preventScroll: true });
}

export function TopicTree({ messageCounts, topicNames, selectedTopic, onSelectTopic, favorites, onFavorite }: TopicTreeProps) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<number | null>(null);
  const savedTopics = useMemo(() => new Set(favorites), [favorites]);

  // Only the topic index drives the hierarchy. Read fresh counters for visible rows below.
  const source = topicNames ?? messageCounts;
  const { branches, rows, total } = useMemo(() => {
    const { branches, rows, total } = buildTopicTree(source);
    return { branches, rows, total };
  }, [source]);
  const query = search.trim().toLowerCase();
  const searching = !!query;
  const visible = useMemo(() => visibleTopicRows(rows, collapsed, query), [rows, query, collapsed]);
  const allExpanded = rows.length === visible.length;
  const { start, end } = topicWindow(visible.length, scrollTop, height);

  useLayoutEffect(() => {
    const list = viewport.current!;
    const measure = () => setHeight(list.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (pendingFocus.current === null) return;
    focusRow(viewport.current!, pendingFocus.current);
    pendingFocus.current = null;
  }, [scrollTop]);

  function resetScroll() {
    if (viewport.current) viewport.current.scrollTop = 0;
    setScrollTop(0);
  }

  function toggle(path: string) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function navigate(event: KeyboardEvent, index: number) {
    const list = viewport.current!;
    const row = visible[index];
    const branch = branches.has(row.path);
    let next = index;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = visible.length - 1; break;
      case 'ArrowUp': next--; break;
      case 'ArrowDown': next++; break;
      case 'ArrowRight':
        if (branch && !searching && collapsed.has(row.path)) toggle(row.path);
        else if (branch) next++;
        break;
      case 'ArrowLeft':
        if (branch && !searching && !collapsed.has(row.path)) toggle(row.path);
        else if (row.depth) {
          while (next > 0 && visible[next].depth >= row.depth) next--;
        }
        break;
      default: return;
    }
    event.preventDefault();
    if (next < 0 || next >= visible.length || next === index) return;
    const top = scrollToTopic(next, list.scrollTop, height);
    if (top === list.scrollTop) {
      focusRow(list, next);
    } else {
      pendingFocus.current = next;
      list.scrollTop = top;
      setScrollTop(list.scrollTop);
    }
  }

  function renderRow(node: TopicRow, offset: number) {
    const index = start + offset;
    const branch = branches.has(node.path);
    const expanded = searching || !collapsed.has(node.path);
    const Icon = branch ? (expanded ? FolderOpen : Folder) : Hash;
    const Chevron = expanded ? ChevronDown : ChevronRight;
    const matches = !searching || node.path.toLowerCase().includes(query);
    const messages = matches && Object.hasOwn(messageCounts, node.path) ? messageCounts[node.path] : 0;
    const target = messages ? node.path : node.path + '/#';
    const saved = savedTopics.has(target);
    const toggleLabel = `${expanded ? 'Collapse' : 'Expand'} ${node.path || '/'}`;
    return (
      <li
        key={node.path}
        data-row={index}
        aria-posinset={index + 1}
        aria-setsize={visible.length}
        onKeyDown={event => navigate(event, index)}
        className={cn('group absolute inset-x-0 flex items-center rounded-md pr-1',
          selectedTopic === node.path ? 'bg-(--accent-soft) text-(--accent)' : 'hover:bg-(--bg-tertiary)')}
        style={{ top: index * TOPIC_ROW_HEIGHT, height: TOPIC_ROW_HEIGHT, paddingLeft: Math.min(node.depth, 6) * 12 }}
      >
        {branch ? (
          <button
            className="nx-icon h-8 w-5"
            disabled={searching}
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={expanded}
            onClick={() => toggle(node.path)}
          >
            <Chevron size={14} />
          </button>
        ) : <span className="w-5 shrink-0" />}
        <button
          data-select
          className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left"
          title={node.path || '/'}
          disabled={!messages && searching}
          aria-label={messages ? `View ${node.path}` : toggleLabel}
          onClick={() => messages ? onSelectTopic(node.path) : toggle(node.path)}
        >
          <Icon size={15} className={cn('shrink-0', branch ? 'text-(--text-secondary)' : 'text-(--accent)')} />
          <span className="truncate text-[13px]">{node.name || (node.depth ? '(empty)' : '/')}</span>
        </button>
        <button
          onClick={() => onFavorite(target)}
          className={cn('nx-icon size-7', saved ? 'text-(--accent)' : 'row-actions')}
          aria-pressed={saved}
          title={saved ? `Remove ${target} from favorites` : `Add ${target} to favorites`}
        >
          <Star size={13} fill={saved ? 'currentColor' : 'none'} />
        </button>
        <span className="pr-1 text-[11px] tabular-nums text-(--text-secondary)" title={messages ? 'Messages' : 'Topics'}>
          {messages || node.topics}
        </span>
      </li>
    );
  }

  return (
    <>
      <header className="flex items-center gap-2 px-4 py-3">
        <h2 className="text-sm font-semibold">Topic tree</h2>
        <span className="nx-count">{total}</span>
        <button
          className="nx-icon -mr-1.5 ml-auto"
          onClick={() => {
            setCollapsed(allExpanded ? branches : new Set());
            resetScroll();
          }}
          disabled={!branches.size || searching}
          title={allExpanded ? 'Collapse all topics' : 'Expand all topics'}
        >
          {allExpanded ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}
        </button>
      </header>
      <SearchField label="Filter topics" value={search} onChange={value => { setSearch(value); resetScroll(); }} />
      <div className="mt-2 flex min-h-0 flex-1 flex-col px-2 pb-3">
        <button
          className={cn('mb-1 flex w-full shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-[13px] font-medium',
            !selectedTopic ? 'bg-(--accent-soft) text-(--accent)' : 'hover:bg-(--bg-tertiary)')}
          onClick={() => onSelectTopic(null)}
        >
          <Layers size={15} /> All topics
        </button>
        <div ref={viewport} className="min-h-0 flex-1 overflow-y-auto" onScroll={event => setScrollTop(event.currentTarget.scrollTop)}>
          {visible.length ? (
            <ul className="relative" style={{ height: visible.length * TOPIC_ROW_HEIGHT }}>
              {visible.slice(start, end).map(renderRow)}
            </ul>
          ) : (
            <p className="py-5 text-center text-xs text-(--text-secondary)">{searching ? 'No matching topics' : 'No topics yet'}</p>
          )}
        </div>
      </div>
    </>
  );
}
