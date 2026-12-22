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
  cursor?: HistoryCursor;
}

export interface HistoryPage {
  rows: LogRow[];
  start?: HistoryCursor;
  next?: HistoryCursor;
  skipped: number;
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

// Scan from an exclusive byte offset. Only a single line spanning block boundaries
// needs assembly. Newlines inside escaped JSON strings are never literal LF bytes.
async function* reverseRecords(log: Reader, name: string, end: number, signal: AbortSignal) {
  let offset = end;
  const fragments: Uint8Array[] = [];
  let lastYield = Date.now();

  function record(head: Uint8Array, start: number) {
    const length = end - start;
    let bytes = head;
    if (fragments.length) {
      bytes = new Uint8Array(length);
      bytes.set(head);
      let pos = head.length;
      while (fragments.length) {
        const part = fragments.pop()!;
        bytes.set(part, pos);
        pos += part.length;
      }
    }
    return { start, end, length, value: parseRecord(bytes) };
  }

  while (offset > 0) {
    // Active OPFS handles complete synchronously. Yield for cancellation and MQTT traffic.
    if (Date.now() - lastYield >= 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = Date.now();
    }
    signal.throwIfAborted();
    const length = Math.min(BLOCK_BYTES, offset);
    offset -= length;
    const block = await log.readBlock(name, offset, length);
    signal.throwIfAborted();
    let right = length;
    while (right > 0) {
      const lf = block.lastIndexOf(10, right - 1);
      if (lf === -1) break;
      const start = offset + lf + 1;
      if (start < end) yield record(block.subarray(lf + 1, right), start);
      right = lf;
      end = start - 1;
    }
    if (offset === 0 && end > 0) yield record(block.subarray(0, right), 0);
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

  cancel() {
    this.search?.abort();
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
        for await (const line of reverseRecords(this.log, file.name, file.size, signal)) {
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
    const { brokerId, topic, from, to, cursor } = query;
    const key = JSON.stringify([brokerId, topic, from, to, query.limit]);
    if (cursor) {
      const snapshot = this.snapshot;
      if (!snapshot || key !== snapshot.key || snapshot.id !== cursor.snapshot ||
        !Number.isSafeInteger(cursor.file) || cursor.file < 0 || cursor.file >= snapshot.files.length ||
        !Number.isSafeInteger(cursor.end) || cursor.end < 0 || cursor.end > snapshot.files[cursor.file].size) {
        throw new Error(expired);
      }
      return snapshot;
    }
    const folder = await topicDirectory(brokerId, topic);
    signal.throwIfAborted();
    const files = await this.log.segments(folder);
    signal.throwIfAborted();
    // Snapshot only names and lengths. A new append cannot shift any saved page boundary.
    this.snapshot = { id: crypto.randomUUID(), key, files };
    return this.snapshot;
  }

  async page(query: HistoryQuery): Promise<HistoryPage> {
    validate(query);
    this.search = newRequest(this.search);
    const { signal } = this.search;
    const snapshot = await this.getSnapshot(query, signal);
    const { files, id } = snapshot;
    const result: HistoryPage = { rows: [], skipped: 0 };
    if (!files.length) return result;
    const start = query.cursor ?? { snapshot: id, file: 0, end: files[0].size };
    result.start = start;
    let bytes = 0;

    try {
      for (let file = start.file; file < files.length; file++) {
        signal.throwIfAborted();
        const { name, size } = files[file];
        const end = file === start.file ? start.end : size;
        // Only trust recorded bounds. Files can be copied and clocks can move backwards.
        if (end === size && size >= MIB && (query.from !== undefined || query.to !== undefined)) {
          const range = segmentTime(await this.log.readBlock(name, size - 96, 96));
          if (range && (range.max < (query.from ?? -Infinity) || range.min > (query.to ?? Infinity))) continue;
        }
        for await (const line of reverseRecords(this.log, name, end, signal)) {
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
            result.next = { snapshot: id, file, end: line.end };
            return result;
          }
          result.rows.push({ ...row, id: id + '-' + file + '-' + line.start, bytes: line.length });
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
