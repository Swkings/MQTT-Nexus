import type { HistoryCursor, HistoryPage } from '../../shared/history';
import type { LogRow } from '../../shared/messageLog';

export interface HistoryResults {
  page: HistoryPage;
  previous: HistoryCursor[];
  updates?: HistoryPage;
  pinned?: HistoryPage;
}

function contains(page: HistoryPage | undefined, id: string) {
  return page?.rows.some(row => row.id === id);
}

// The original page stays immutable. Keep at most one additional batch around a
// selected live row, even when a burst pushes it outside the latest read.
export function addUpdates(current: HistoryResults, updates: HistoryPage, selected?: string): HistoryResults {
  const { page, previous } = current;
  const pinned = selected && !contains(page, selected)
    ? [current.pinned, current.updates].find(batch => contains(batch, selected))
    : undefined;
  const last = current.updates;
  if (last && current.pinned === pinned && last.more === updates.more && last.skipped === updates.skipped &&
      last.rows.length === updates.rows.length && last.rows.every((row, i) => row.id === updates.rows[i].id)) {
    return current;
  }
  return { page, previous, updates, pinned };
}

// Assemble oldest to newest first so comparisons always refer to the older payload.
// A divider separates non-adjacent pages. Never compare messages across a gap.
export function historyTimeline({ page, previous, pinned, updates }: HistoryResults, ascending: boolean) {
  const ranges: LogRow[][] = [ascending ? [...page.rows] : [...page.rows].reverse()];
  const batch = pinned ?? updates;
  if (batch?.rows.length) {
    if (page.rows.length && (batch.more || (ascending ? page.next : previous.length))) ranges.push([]);
    ranges.at(-1)!.push(...[...batch.rows].reverse());
  }
  if (pinned && updates?.rows.length) {
    const seen = new Set(pinned.rows.map(row => row.id));
    const newer = updates.rows.filter(row => !seen.has(row.id));
    if (updates.more && newer.length === updates.rows.length) ranges.push([]);
    ranges.at(-1)!.push(...newer.reverse());
  }
  // Timestamps from concurrent writers can overlap. Keep arrival order for ties.
  const rows: (LogRow | null)[] = [];
  for (const range of ranges) {
    if (rows.length) rows.push(null);
    rows.push(...range.sort((a, b) => a.timestamp - b.timestamp));
  }
  const messages = rows.map((row, index) => row && { ...row, previousPayload: rows[index - 1]?.payload });
  return ascending ? messages : messages.reverse();
}
