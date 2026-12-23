import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder, FolderOpen, Hash, Star } from 'lucide-react';
import { cn } from '../lib/utils';
import { buildTopicTree, scrollToTopic, subscribedTopics, TOPIC_ROW_HEIGHT, topicWindow, visibleTopicRows, type TopicRow } from '../lib/topics';
import { SearchField } from './SearchField';

interface TopicTreeProps {
  subscriptions: string[];
  search: string;
  onSearch: (value: string) => void;
  messageCounts: Record<string, number>;
  topicNames?: string[];
  selectedTopic: string | null;
  onSelectTopic: (topic: string) => void;
  favorites: string[];
  onFavorite: (topic: string) => void;
}

function focusRow(list: HTMLDivElement, index: number) {
  const row = list.querySelector(`[data-row="${index}"]`);
  const button = row?.querySelector<HTMLButtonElement>('[data-select]:enabled') ?? row?.querySelector<HTMLButtonElement>('button:enabled');
  button?.focus({ preventScroll: true });
}

export function TopicTree({
  subscriptions, search, onSearch, messageCounts, topicNames, selectedTopic, onSelectTopic, favorites, onFavorite,
}: TopicTreeProps) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<number | null>(null);
  const savedTopics = useMemo(() => new Set(favorites), [favorites]);
  const query = search.trim().toLowerCase();
  const searching = !!query;

  // Only confirmed subscriptions and the live name index drive the hierarchy.
  // Read fresh counters for visible rows without rebuilding the tree.
  const source = topicNames ?? messageCounts;
  const { branches, rows, total, destinations } = useMemo(() => {
    const destinations = subscribedTopics(source, subscriptions);
    const { branches, rows, total } = buildTopicTree(Array.from(destinations));
    return { branches, rows, total, destinations };
  }, [source, subscriptions]);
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
    const direct = destinations.has(node.path);
    const selectable = direct && matches;
    const messages = Object.hasOwn(messageCounts, node.path) ? messageCounts[node.path] : 0;
    const target = direct ? node.path : node.path + '/#';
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
          selectable && selectedTopic === node.path ? 'bg-(--accent-soft) text-(--accent)' : 'hover:bg-(--bg-tertiary)')}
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
          disabled={!selectable && searching}
          aria-label={selectable ? `View ${node.path}` : toggleLabel}
          aria-current={selectable && selectedTopic === node.path ? 'true' : undefined}
          onClick={() => selectable ? onSelectTopic(node.path) : toggle(node.path)}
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
        <span className="pr-1 text-[11px] tabular-nums text-(--text-secondary)" title={selectable ? 'Messages' : 'Topics'}>
          {selectable ? messages : node.topics}
        </span>
      </li>
    );
  }

  return (
    <>
      <header className="nx-panel-heading">
        <h2>Topic tree</h2>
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
      <SearchField label="Filter topics" value={search} onChange={value => { onSearch(value); resetScroll(); }} />
      <div
        ref={viewport}
        className="mx-2 mt-2 mb-3 min-h-0 flex-1 overflow-y-auto"
        onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
      >
        {visible.length ? (
          <ul className="relative" style={{ height: visible.length * TOPIC_ROW_HEIGHT }}>
            {visible.slice(start, end).map(renderRow)}
          </ul>
        ) : (
          <p className="py-5 text-center text-xs text-(--text-secondary)">
            {searching ? 'No matching topics' : subscriptions.length ? 'Waiting for messages' : 'No active subscriptions'}
          </p>
        )}
      </div>
    </>
  );
}
