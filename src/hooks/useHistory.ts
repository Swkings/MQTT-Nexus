import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HistoryCursor, HistoryQuery } from '../../shared/history';
import { historyRange } from '../lib/historyRange';
import { addUpdates, type HistoryResults } from '../lib/historyTimeline';
import { messageStorage } from '../lib/messageStorage';

export const refreshSeconds = 3;

interface SearchOptions {
  cursor?: HistoryCursor;
  previous?: HistoryCursor[];
  since?: string;
}

export function useHistory(brokerId: string, topic: string, visible: boolean) {
  const [dates, setDates] = useState({ from: '', to: '' });
  const [limit, setLimit] = useState(50);
  const [ascending, setAscending] = useState(false);
  const [result, setResult] = useState<HistoryResults>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'refreshing' | 'cancelled'>('idle');
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const active = useRef<HistoryQuery | null>(null);
  const selected = useRef(new Set<string>());
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ row: HTMLElement; top: number; rendered?: number } | null>(null);
  const pending = status === 'loading' || status === 'refreshing';
  const paused = !visible || hidden || !!error;
  const snapshot = result?.page.snapshot;

  const onExpand = useCallback((id: string, expanded: boolean) => {
    if (expanded) selected.current.add(id);
    else selected.current.delete(id);
    if (!selected.current.size && content.current) content.current.style.minHeight = '';
  }, []);

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    void messageStorage.cancelHistory().catch(reason => console.warn('Could not cancel history search', reason));
  }, []);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const search = useCallback(async ({ cursor, previous = [], since }: SearchOptions = {}) => {
    // Paging or a new search supersedes a background read without disabling the toolbar.
    if (active.current && (since || !active.current.since)) return;
    setError('');
    let query: HistoryQuery;
    try {
      query = {
        brokerId, topic, ...historyRange(dates.from, dates.to), limit,
        order: ascending ? 'asc' : 'desc', cursor, since,
      };
    } catch (reason) {
      setStatus('idle');
      setError(reason instanceof Error ? reason.message : 'Invalid history filters.');
      return;
    }
    active.current = query;
    setStatus(since ? 'refreshing' : 'loading');
    try {
      const page = await messageStorage.history(query);
      if (active.current !== query) return;
      if (since) {
        // Measure at response time so scrolling while a read is in flight is respected.
        const id = Array.from(selected.current).at(-1);
        const row = id && viewport.current?.querySelector<HTMLElement>(`article[data-message-id="${CSS.escape(id)}"]`);
        if (row) {
          const top = row.getBoundingClientRect().top;
          // Reuse the exact target across fractional row heights until the user scrolls.
          const last = anchor.current;
          anchor.current = { row, top: last?.row === row && last.rendered === top ? last.top : top };
        } else {
          anchor.current = null;
        }
        setResult(current => current && addUpdates(current, page, id));
      } else {
        setResult({ page, previous });
      }
    } catch (reason) {
      if (active.current !== query) return;
      setError(reason instanceof Error ? reason.message : 'Could not read saved messages.');
      setAutoRefresh(false);
    } finally {
      if (active.current === query) {
        active.current = null;
        setStatus('idle');
      }
    }
  }, [brokerId, topic, dates, limit, ascending]);

  useLayoutEffect(() => {
    const list = viewport.current;
    const saved = anchor.current;
    const body = content.current;
    if (!list || !body) return;
    if (!result?.updates) {
      anchor.current = null;
      selected.current.clear();
      body.style.minHeight = '';
      list.scrollTop = 0;
    } else if (saved && list.contains(saved.row)) {
      // Short lists need extra scroll range too. Compensate before the first paint,
      // using the actual rendered height (including expanded JSON and wrapped rows).
      const delta = saved.row.getBoundingClientRect().top - saved.top;
      if (delta) {
        const top = list.scrollTop + delta;
        body.style.minHeight = Math.ceil(top + list.clientHeight) + 'px';
        list.scrollTop = top;
      }
      saved.rendered = saved.row.getBoundingClientRect().top;
    }
  }, [result]);

  // Query immediately on entry, topic changes, sort and page size changes.
  // Date fields can be partially typed, so wait for Search or the refresh debounce.
  useLayoutEffect(() => {
    setResult(undefined);
    setStatus('loading');
    setError('');
    const timer = window.setTimeout(() => void search(), 0);
    return () => {
      window.clearTimeout(timer);
      cancel();
    };
  }, [brokerId, topic, limit, ascending, cancel]);

  useEffect(() => {
    if (!autoRefresh || paused || pending) return;
    // Even a cached, unchanged result can settle before React commits a pending state.
    const timer = window.setInterval(() => void search({ since: snapshot }), snapshot ? refreshSeconds * 1000 : 450);
    return () => window.clearInterval(timer);
  }, [autoRefresh, paused, pending, snapshot, search]);

  function updateDates(changes: Partial<typeof dates>) {
    cancel();
    setResult(undefined);
    setStatus('idle');
    setError('');
    setDates(current => ({ ...current, ...changes }));
  }

  function submit() {
    // With unchanged filters, a manual refresh should keep an open message too.
    return search({ since: selected.current.size && !error ? snapshot : undefined });
  }

  function toggleRefresh() {
    setAutoRefresh(!autoRefresh);
    if (!autoRefresh) void search({ since: snapshot });
    if (status === 'refreshing') {
      cancel();
      setStatus('idle');
    }
  }

  function stop() {
    cancel();
    setAutoRefresh(false);
    setStatus('cancelled');
  }

  return {
    result, viewport, content, pending, status, error, paused, dates, updateDates, ascending, setAscending, limit, setLimit,
    onExpand, autoRefresh, toggleRefresh, search, submit, stop,
  };
}
