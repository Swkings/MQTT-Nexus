import {
  brokerDirectory, isLogName, MIB, segmentTime, topicDirectory, VIEW_BYTES,
  type LogRow, type LogSegment, type MessageLog, type ReceivedMessage,
} from './messageLog.js';
import { isValidPublishTopic, validTopicString } from './topic.js';

export interface HistoryCursor {
  snapshot: string;
  file: number;
  end: number;
}

export interface HistoryQuery {
  brokerId: string;
  topic: string;
  from?: number;
  to?: number;
  limit: number;
  order?: 'asc' | 'desc';
  cursor?: HistoryCursor;
  /** Read only appends since this snapshot without changing its page boundaries. */
  since?: string;
}

export interface HistoryPage {
  snapshot: string;
  rows: LogRow[];
  start?: HistoryCursor;
  next?: HistoryCursor;
  skipped: number;
  more?: boolean;
}

type Reader = Pick<MessageLog, 'segments' | 'readBlock' | 'topicFiles'>;
interface Snapshot {
  id: string;
  key: string;
  files: LogSegment[];
}

const BLOCK_BYTES = 64 * 1024;
const TOPIC_SUGGESTIONS = 50;
const decoder = new TextDecoder('utf-8', { fatal: true });
const expired = 'The history snapshot has expired. Run the search again.';

function validateBroker(id: string) {
  if (typeof id !== 'string' || !validTopicString(id)) throw new Error('Choose a saved broker.');
}

function validate(query: HistoryQuery) {
  validateBroker(query.brokerId);
  if (typeof query.topic !== 'string' || !isValidPublishTopic(query.topic)) {
    throw new Error('Enter an exact topic without wildcards.');
  }
  for (const value of [query.from, query.to]) {
    if (value !== undefined && (!Number.isSafeInteger(value) || Math.abs(value) > 8.64e15)) {
      throw new Error('Enter a valid date and time.');
    }
  }
  if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
    throw new Error('Start time must be before or equal to end time.');
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100) {
    throw new Error('Page size must be between 1 and 100.');
  }
  if (query.order !== undefined && query.order !== 'asc' && query.order !== 'desc') {
    throw new Error('Invalid history order.');
  }
  if (query.since && query.cursor) throw new Error(expired);
}

function parseRecord(bytes: Uint8Array): ReceivedMessage | undefined {
  try {
    const record = JSON.parse(decoder.decode(bytes));
    if (record && typeof record.topic === 'string' && typeof record.brokerId === 'string'
      && typeof record.payload === 'string' && Number.isSafeInteger(record.timestamp)
      && Math.abs(record.timestamp) <= 8.64e15 && [0, 1, 2].includes(record.qos)) return record;
  } catch {
    // An interrupted last write or a damaged line must not hide older records.
  }
  return undefined;
}

// Scan [low, high) in either direction. Only a line spanning block boundaries
// needs assembly. Escaped newlines inside JSON strings are never literal LF bytes.
async function* records(log: Reader, name: string, low: number, high: number, signal: AbortSignal, forward = false) {
  let offset = forward ? low : high;
  let boundary = offset;
  const fragments: Uint8Array[] = [];
  let lastYield = Date.now();

  function record(part: Uint8Array, start: number, end: number) {
    const length = end - start;
    let bytes = part;
    if (fragments.length) {
      fragments.push(part);
      if (!forward) fragments.reverse();
      bytes = new Uint8Array(length);
      let pos = 0;
      for (const fragment of fragments) {
        bytes.set(fragment, pos);
        pos += fragment.length;
      }
      fragments.length = 0;
    }
    return { start, end, length, value: parseRecord(bytes) };
  }

  while (forward ? offset < high : offset > low) {
    // Active OPFS handles complete synchronously. Yield for cancellation and MQTT traffic.
    if (Date.now() - lastYield >= 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = Date.now();
    }
    signal.throwIfAborted();
    const length = Math.min(BLOCK_BYTES, forward ? high - offset : offset - low);
    if (!forward) offset -= length;
    const block = await log.readBlock(name, offset, length);
    signal.throwIfAborted();
    if (forward) {
      let left = 0;
      for (let lf = block.indexOf(10); lf !== -1; lf = block.indexOf(10, left)) {
        const end = offset + lf;
        if (end > boundary) yield record(block.subarray(left, lf), boundary, end);
        left = lf + 1;
        boundary = end + 1;
      }
      offset += length;
      if (offset === high && boundary < high) yield record(block.subarray(left), boundary, high);
      else if (left < length) fragments.push(block.subarray(left));
      continue;
    }
    let right = length;
    while (right > 0) {
      const lf = block.lastIndexOf(10, right - 1);
      if (lf === -1) break;
      const start = offset + lf + 1;
      if (start < boundary) yield record(block.subarray(lf + 1, right), start, boundary);
      right = lf;
      boundary = start - 1;
    }
    if (offset === low && boundary > low) yield record(block.subarray(0, right), low, boundary);
    else if (right) fragments.push(block.subarray(0, right));
  }
}

function newRequest(previous?: AbortController) {
  previous?.abort();
  return new AbortController();
}

export class HistoryReader {
  private snapshot?: Snapshot;
  private search?: AbortController;
  private suggestions?: AbortController;

  constructor(private log: Reader) {}

  cancelSearch() {
    this.search?.abort();
  }

  cancel() {
    this.cancelSearch();
    this.suggestions?.abort();
  }

  async topics(brokerId: string, search: string) {
    validateBroker(brokerId);
    this.suggestions = newRequest(this.suggestions);
    const { signal } = this.suggestions;
    const folder = await brokerDirectory(brokerId);
    const matches: string[] = [];
    const term = search.toLowerCase();
    for await (const file of this.log.topicFiles(folder)) {
      signal.throwIfAborted();
      if (!isLogName(file.name) || !file.name.startsWith(folder + '/')) continue;
      const parts = file.name.split('/').slice(1, -1);
      let topic: string | undefined;
      if (parts.some(part => part.startsWith('~'))) {
        // Very long or deep topics have a hashed path. Recover their original name from disk.
        for await (const line of records(this.log, file.name, 0, file.size, signal)) {
          if (line.value?.brokerId === brokerId) {
            topic = line.value.topic;
            break;
          }
        }
      } else {
        try {
          topic = parts.map(part => part === '%00' ? '' : decodeURIComponent(part)).join('/');
        } catch { continue; }
      }
      if (topic && isValidPublishTopic(topic) && topic.toLowerCase().includes(term)) matches.push(topic);
      if (matches.length === TOPIC_SUGGESTIONS) break;
    }
    return matches.sort();
  }

  private async getSnapshot(query: HistoryQuery, signal: AbortSignal) {
    const { brokerId, topic, from, to, cursor, since, order = 'desc' } = query;
    const key = JSON.stringify([brokerId, topic, from, to, query.limit, order]);
    if (cursor || since) {
      const snapshot = this.snapshot;
      if (!snapshot || key !== snapshot.key || snapshot.id !== (since ?? cursor?.snapshot)) throw new Error(expired);
      if (cursor && (
        !Number.isSafeInteger(cursor.file) || cursor.file < 0 || cursor.file >= snapshot.files.length ||
        !Number.isSafeInteger(cursor.end) || cursor.end < 0 || cursor.end > snapshot.files[cursor.file].size)) {
        throw new Error(expired);
      }
      return snapshot;
    }
    const folder = await topicDirectory(brokerId, topic);
    signal.throwIfAborted();
    const files = await this.log.segments(folder);
    signal.throwIfAborted();
    // Snapshot only names and lengths. A new append cannot shift any saved page boundary.
    this.snapshot = { id: crypto.randomUUID(), key, files: order === 'asc' ? files.reverse() : files };
    return this.snapshot;
  }

  async page(query: HistoryQuery): Promise<HistoryPage> {
    validate(query);
    this.search = newRequest(this.search);
    const { signal } = this.search;
    const snapshot = await this.getSnapshot(query, signal);
    const { id } = snapshot;
    const forward = !query.since && query.order === 'asc';
    const offsets = query.since ? new Map(snapshot.files.map(file => [file.name, file.size])) : undefined;
    const files = offsets ? await this.log.segments(await topicDirectory(query.brokerId, query.topic)) : snapshot.files;
    signal.throwIfAborted();
    const result: HistoryPage = { snapshot: id, rows: [], skipped: 0 };
    if (!files.length) return result;
    const start = query.cursor ?? { snapshot: id, file: 0, end: forward ? 0 : files[0].size };
    if (!offsets) result.start = start;
    let bytes = 0;

    try {
      for (let file = start.file; file < files.length; file++) {
        signal.throwIfAborted();
        const { name, size } = files[file];
        const base = name.slice(name.lastIndexOf('/') + 1);
        const low = forward && file === start.file ? start.end : offsets?.get(name) ?? 0;
        const end = !forward && file === start.file ? start.end : size;
        if (low > end) throw new Error(expired);
        if (low === end) continue;
        // Only trust recorded bounds. Files can be copied and clocks can move backwards.
        if (end === size && end - low >= MIB && (query.from !== undefined || query.to !== undefined)) {
          const range = segmentTime(await this.log.readBlock(name, size - 96, 96));
          if (range && (range.max < (query.from ?? -Infinity) || range.min > (query.to ?? Infinity))) continue;
        }
        for await (const line of records(this.log, name, low, end, signal, forward)) {
          const row = line.value;
          if (!row) {
            result.skipped++;
            continue;
          }
          if (row.brokerId !== query.brokerId || row.topic !== query.topic ||
            (query.from !== undefined && row.timestamp < query.from) ||
            (query.to !== undefined && row.timestamp > query.to)) continue;
          // One matching record of lookahead avoids an empty extra page on exact multiples.
          if (result.rows.length === query.limit || (bytes && bytes + line.length > VIEW_BYTES)) {
            if (offsets) result.more = true;
            else result.next = { snapshot: id, file, end: forward ? line.start : line.end };
            return result;
          }
          result.rows.push({ ...row, id: base + '-' + line.start, bytes: line.length });
          bytes += line.length;
        }
      }
    } catch (error) {
      if (error instanceof Error && (error.name === 'NotFoundError' || ('code' in error && error.code === 'ENOENT'))) {
        this.snapshot = undefined;
        throw new Error(expired);
      }
      throw error;
    }
    return result;
  }
}
