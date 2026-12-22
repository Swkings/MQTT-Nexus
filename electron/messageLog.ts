import type { HistoryPage, HistoryQuery } from './history.js';

// Portable JSONL storage. All offsets and limits are in UTF-8 bytes, including the LF.
export interface LogRange { offset: number; length: number }
export interface LogWriter {
  append(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}
export interface LogSegment { name: string; size: number; mtimeMs: number }
export function newestFirst(a: LogSegment, b: LogSegment) {
  return b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name);
}

export interface LogFiles {
  segments(folder: string): Promise<LogSegment[]>;
  topicFiles(brokerFolder: string): AsyncIterable<{ name: string; size: number }>;
  latest(folder: string): Promise<LogSegment | undefined>;
  create(name: string): Promise<LogWriter>;
  reopen(name: string, size: number): Promise<LogWriter>;
  read(name: string, ranges: LogRange[]): Promise<Uint8Array[]>;
  list(): Promise<{ name: string; mtimeMs: number; size?: number }[]>;
  remove(name: string, cutoff?: number, expectedSize?: number): Promise<void | false>;
}

export interface StorageSettings { maxFileMiB: number; minMessages: number; retentionDays: number }
export const DEFAULT_SETTINGS: StorageSettings = { maxFileMiB: 1, minMessages: 500, retentionDays: 7 };
export const MIB = 1024 * 1024;
export const VIEW_BYTES = 2 * MIB;
export const MAX_HISTORY = 1000;
export const FEED_LIMIT = 500;
export const MAX_OFFSETS = 50_000;
const MAX_TOPIC_BYTES = 4 * MIB;
const DAY = 86_400_000;
const LOG_NAME = /^b-[^/]+\/(?:[^/]+\/)+messages-\d{13}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jsonl$/;

export const isLogName = (name: string) => LOG_NAME.test(name);

export function validateSettings(value: StorageSettings): StorageSettings {
  const minMessages = value?.minMessages === undefined ? DEFAULT_SETTINGS.minMessages : value.minMessages;
  if (!Number.isSafeInteger(minMessages) || minMessages < 500) {
    throw new Error('A file must contain at least 500 messages before rotation.');
  }
  if (!Number.isInteger(value?.maxFileMiB) || value.maxFileMiB < 1 || value.maxFileMiB > 1024 ||
      !Number.isInteger(value.retentionDays) || value.retentionDays < 0 || value.retentionDays > 3650) {
    throw new Error('Expected 1–1024 MiB and 0–3650 retention days.');
  }
  return { maxFileMiB: value.maxFileMiB, minMessages, retentionDays: value.retentionDays };
}

export interface ReceivedMessage {
  timestamp: number;
  brokerId: string;
  topic: string;
  qos: number;
  payload: string;
  encoding?: 'base64';
}

export interface LogRow extends ReceivedMessage {
  id: string;
  bytes: number;
}
export interface LogQuery {
  topic: string | null;
  limit: number;
  after: number;
  revision: number;
  refresh?: boolean;
}
export interface LogPage {
  rows: LogRow[];
  counts: [string, number][];
  revision: number;
  cursor: number;
  reset: boolean;
  replaceRows?: boolean;
}
export interface StorageBridge {
  settings(): Promise<StorageSettings & { location: string }>;
  configure(settings: StorageSettings): Promise<void>;
  openFolder?: () => Promise<void>;
  read(query: LogQuery): Promise<LogPage>;
  history(query: HistoryQuery): Promise<HistoryPage>;
  historyTopics(brokerId: string, search: string): Promise<string[]>;
  cancelHistory(): Promise<void>;
  clear(): Promise<void>;
}

interface Pointer extends LogRange {
  file: string;
  topic: string;
  sequence: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Apply the same newest-first window to disk offsets and to incremental renderer updates.
export class LiveWindowLimit {
  private counts = new Map<string, number>();
  private bytes = 0;
  private rows = 0;
  full = false;

  constructor(private topic: string | null, private limit: number) {}

  take(name: string, size: number) {
    if (this.full || (this.topic !== null && name !== this.topic)) return false;
    const count = this.counts.get(name) ?? 0;
    if (count >= this.limit) return false;
    if (this.rows && this.bytes + size > VIEW_BYTES) {
      this.full = true;
      return false;
    }
    this.counts.set(name, count + 1);
    this.bytes += size;
    this.rows++;
    this.full = this.bytes >= VIEW_BYTES || this.rows >= (this.topic === null ? FEED_LIMIT : this.limit);
    return true;
  }
}

// Only offsets survive a successful write. The same pointer is shared by both indexes.
class LiveIndex {
  private all = new Map<number, Pointer>();
  private topics = new Map<string, { count: number; entries: Pointer[] }>();
  private topicBytes = 0;
  private cursor = 0;
  private revision = 0;

  clear() {
    this.all.clear();
    this.topics.clear();
    this.topicBytes = 0;
    this.revision++;
  }

  private drop(pointer: Pointer) {
    this.all.delete(pointer.sequence);
    const topic = this.topics.get(pointer.topic)!;
    // Eviction always proceeds from the oldest offset within this topic.
    topic.entries.shift();
    if (!topic.entries.length) {
      this.topics.delete(pointer.topic);
      this.topicBytes -= encoder.encode(pointer.topic).length;
      this.revision++;
    }
  }

  forget(files: Set<string>) {
    if (!files.size) return;
    for (const [key, pointer] of this.all) {
      if (files.has(pointer.file)) this.all.delete(key);
    }
    for (const [name, topic] of this.topics) {
      topic.entries = topic.entries.filter(entry => !files.has(entry.file));
      if (!topic.entries.length) {
        this.topics.delete(name);
        this.topicBytes -= encoder.encode(name).length;
      }
    }
    this.revision++;
  }

  add(file: string, offset: number, length: number, name: string) {
    let topic = this.topics.get(name);
    if (!topic) {
      topic = { count: 0, entries: [] };
      this.topics.set(name, topic);
      this.topicBytes += encoder.encode(name).length;
    }
    // Reuse one topic string across all retained offsets, even for 64 KiB topic names.
    const pointer = { file, offset, length, topic: topic.entries[0]?.topic ?? name, sequence: ++this.cursor };
    this.all.set(pointer.sequence, pointer);
    topic.entries.push(pointer);
    topic.count++;
    if (topic.entries.length > MAX_HISTORY) this.drop(topic.entries[0]);
    while (this.all.size > MAX_OFFSETS || this.topicBytes > MAX_TOPIC_BYTES) {
      this.drop(this.all.values().next().value!);
    }
  }

  select(query: LogQuery) {
    const reset = query.revision !== this.revision;
    const after = reset || !Number.isSafeInteger(query.after) ? 0 : Math.max(0, Math.min(query.after, this.cursor));
    const pointers: Pointer[] = [];
    const counts: [string, number][] = [];
    const limit = Math.min(MAX_HISTORY, Math.max(1, Math.trunc(query.limit) || 1));
    const window = new LiveWindowLimit(query.topic, limit);
    const changed = new Set<string>();
    const consider = (pointer: Pointer) => {
      const name = pointer.topic;
      if (pointer.sequence > after && !changed.has(name)) {
        changed.add(name);
        counts.push([name, this.topics.get(name)!.count]);
      }
      if (window.take(name, pointer.length)) pointers.push(pointer);
    };
    if (reset || query.refresh || this.cursor - after > MAX_OFFSETS) {
      // A change of selection can reuse the existing catalog; only read the requested topic.
      const entries = query.topic !== null && after === this.cursor && !reset
        ? this.topics.get(query.topic)?.entries ?? []
        : Array.from(this.all.values());
      for (let i = entries.length - 1; i >= 0; i--) {
        if (!query.refresh && entries[i].sequence <= after) break;
        consider(entries[i]);
      }
    } else {
      // Normal refreshes cost O(new messages), independent of the total number of offsets.
      for (let i = this.cursor; i > after; i--) {
        const entry = this.all.get(i);
        if (entry) consider(entry);
      }
    }
    const replaceRows = window.full || !!query.refresh;
    return { pointers, page: { counts, revision: this.revision, cursor: this.cursor, reset, replaceRows } };
  }
}

// A broker or a topic can contain separators, empty levels, device names and traversal segments.
// Escape uppercase ASCII too so corresponding lowercase topics stay separate on Windows and macOS.
async function safePart(input: string) {
  if (!input) return '%00';
  let part = input.replace(/[^a-z0-9_-]/gu, value => Array.from(encoder.encode(value),
    byte => '%' + byte.toString(16).padStart(2, '0')).join(''));
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(part)) part = '%' + part.charCodeAt(0).toString(16) + part.slice(1);
  return part.length <= 100 ? part : digest(input);
}

async function digest(input: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return '~' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function brokerDirectory(brokerId: string) {
  return 'b-' + await safePart(brokerId);
}

export async function topicDirectory(brokerId: string, topic: string) {
  let path = await brokerDirectory(brokerId);
  const parts = topic.split('/');
  for (let i = 0; i < parts.length; i++) {
    const part = await safePart(parts[i]);
    if (i >= 24 || path.length + part.length > 360) return path + '/' + await digest(parts.slice(i).join('/'));
    path += '/' + part;
  }
  return path;
}

interface Segment {
  name: string;
  size: number;
  lastWrite: number;
  records: number;
  timeRange?: [number, number];
}
interface BatchLine {
  line: Uint8Array;
  timestamp: number;
  position?: LogRange & { file: string };
}

// A closed segment carries its actual timestamp bounds in the last JSON object.
// This keeps offsets stable, requires no sidecar, and still gives one line per message.
function addTimeRange(row: BatchLine, range: [number, number]) {
  const suffix = encoder.encode(',"segmentTime":' + JSON.stringify(range) + '}\n');
  const prefix = row.line.subarray(0, -2);
  row.line = new Uint8Array(prefix.length + suffix.length);
  row.line.set(prefix);
  row.line.set(suffix, prefix.length);
  return suffix.length - 2;
}

export function segmentTime(tail: Uint8Array) {
  const match = /,"segmentTime":\[(-?\d+),(-?\d+)\]}\n$/.exec(decoder.decode(tail));
  if (!match) return;
  const min = Number(match[1]);
  const max = Number(match[2]);
  return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max ? { min, max } : undefined;
}

function changedFile(error: unknown) {
  return error instanceof Error && (
    error.name === 'NotFoundError' || error.name === 'NoModificationAllowedError' ||
    ('code' in error && error.code === 'ENOENT') || error.message.startsWith('Message log size')
  );
}

const IO_PARALLELISM = 8;
const MAX_WRITERS = 16;

async function inGroups<T>(items: T[], task: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += IO_PARALLELISM) {
    const results = await Promise.allSettled(items.slice(i, i + IO_PARALLELISM).map(task));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
}

export class MessageLog {
  private index = new LiveIndex();
  private tail = Promise.resolve();
  private currentSegments = new Map<string, Segment>();
  private keyLength = 0;
  private writers = new Map<string, LogWriter>();
  private config: StorageSettings;

  private evictSegment(key: string) {
    if (this.currentSegments.delete(key)) this.keyLength -= key.length;
  }

  constructor(private files: LogFiles, settings = DEFAULT_SETTINGS) {
    this.config = validateSettings(settings);
  }

  get settings() { return { ...this.config }; }

  // Reads, rotation, changes of policy and cleanup must never interleave a file write.
  private run<T>(operation: () => Promise<T>) {
    const result = this.tail.then(operation);
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  private async seal(name: string) {
    const writer = this.writers.get(name);
    this.writers.delete(name);
    await writer?.close();
  }

  private async sealAll() {
    const results = await Promise.allSettled(Array.from(this.writers.keys(), name => this.seal(name)));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }

  close() { return this.run(() => this.sealAll()); }

  // Serialize individual ranges with writes and cleanup. A long search releases the queue
  // after every block, leaving the MQTT receiver free to append and rotate segments.
  segments(folder: string) { return this.run(() => this.files.segments(folder)); }
  topicFiles(folder: string) { return this.files.topicFiles(folder); }
  readBlock(name: string, offset: number, length: number) {
    return this.run(async () => (await this.files.read(name, [{ offset, length }]))[0]);
  }

  clear() {
    return this.run(async () => {
      this.index.clear();
      await this.sealAll();
    });
  }

  // Restart and cache eviction must not turn a sparse topic into a pile of tiny files.
  // Count delimiters in bounded chunks, without parsing or retaining historical payloads.
  private async resume(dir: string): Promise<Segment | undefined> {
    const last = await this.files.latest(dir);
    if (!last || (this.config.retentionDays && last.mtimeMs <= Date.now() - this.config.retentionDays * DAY)) return;
    const { name, size, mtimeMs } = last;
    let records = 0;
    if (size > 0) {
      const [end] = await this.files.read(name, [{ offset: size - 1, length: 1 }]);
      if (end[0] !== 10) return; // Leave an interrupted final line untouched.
      for (let offset = 0; offset < size; offset += 256 * 1024) {
        const [block] = await this.files.read(name, [{ offset, length: Math.min(256 * 1024, size - offset) }]);
        for (let at = block.indexOf(10); at >= 0; at = block.indexOf(10, at + 1)) records++;
        if (records >= this.config.minMessages && size >= this.config.maxFileMiB * MIB) return;
      }
    }
    return { name, size, records, lastWrite: mtimeMs };
  }

  private async writeTopic(key: string, brokerId: string, topic: string, rows: BatchLine[]) {
    const maxBytes = this.config.maxFileMiB * MIB;
    const expires = this.config.retentionDays * DAY;
    let file = this.currentSegments.get(key);
    this.evictSegment(key);
    const dir = file ? file.name.slice(0, file.name.lastIndexOf('/')) : await topicDirectory(brokerId, topic);
    if (!file) {
      // Another tab may have removed or reopened a segment between listing and reading.
      try {
        file = await this.resume(dir);
      } catch (error) {
        if (!changedFile(error)) throw error;
      }
    }
    const full = (size: number, count: number) => size >= maxBytes && count >= this.config.minMessages;
    for (let i = 0; i < rows.length;) {
      if (file && (full(file.size, file.records) || (expires && file.lastWrite <= Date.now() - expires))) {
        await this.seal(file.name);
        file = undefined;
      }
      let writer: LogWriter | undefined;
      if (file) {
        try {
          writer = this.writers.get(file.name) ?? await this.files.reopen(file.name, file.size);
        } catch (error) {
          if (!changedFile(error)) throw error;
        }
      }
      if (!writer || !file) {
        file = {
          name: `${dir}/messages-${Date.now()}-${crypto.randomUUID()}.jsonl`, size: 0, records: 0, lastWrite: 0,
          timeRange: [rows[i].timestamp, rows[i].timestamp],
        };
        writer = await this.files.create(file.name);
      }
      this.writers.set(file.name, writer);

      // Both thresholds are soft: finish the record that satisfies the last condition.
      const start = i;
      let size = rows[i++].line.length;
      while (i < rows.length && !full(file.size + size, file.records + i - start)) {
        size += rows[i++].line.length;
      }
      // Resuming a pre-existing segment only counts lines, so its bounds remain unknown.
      if (file.timeRange) {
        for (let j = start; j < i; j++) {
          file.timeRange[0] = Math.min(file.timeRange[0], rows[j].timestamp);
          file.timeRange[1] = Math.max(file.timeRange[1], rows[j].timestamp);
        }
        if (full(file.size + size, file.records + i - start)) size += addTimeRange(rows[i - 1], file.timeRange);
      }
      const data = i === start + 1 ? rows[start].line : new Uint8Array(size);
      if (i > start + 1) {
        let at = 0;
        for (let j = start; j < i; j++) {
          data.set(rows[j].line, at);
          at += rows[j].line.length;
        }
      }
      try {
        await writer.append(data);
      } catch (error) {
        await this.seal(file.name);
        throw error;
      }
      for (let j = start; j < i; j++) {
        const length = rows[j].line.length;
        rows[j].position = { file: file.name, offset: file.size, length };
        file.size += length;
      }
      file.lastWrite = Date.now();
      file.records += i - start;
      if (full(file.size, file.records)) await this.seal(file.name);
    }
    if (file) {
      this.currentSegments.set(key, file);
      this.keyLength += key.length;
    }
  }

  append(batch: ReceivedMessage[]) {
    return this.run(async () => {
      const topics = new Map<string, { brokerId: string; topic: string; rows: BatchLine[] }>();
      const lines = batch.map(message => {
        const { brokerId, topic } = message;
        const key = JSON.stringify([brokerId, topic]);
        const item: BatchLine = { line: encoder.encode(JSON.stringify(message) + '\n'), timestamp: message.timestamp };
        const group = topics.get(key);
        if (group) group.rows.push(item);
        else topics.set(key, { brokerId, topic, rows: [item] });
        return item;
      });
      const groups = [...topics];
      try {
        for (let i = 0; i < groups.length; i += IO_PARALLELISM) {
          const chunk = groups.slice(i, i + IO_PARALLELISM);
          const inUse = new Set(chunk.map(([key]) => this.currentSegments.get(key)?.name));
          for (const name of this.writers.keys()) {
            if (this.writers.size <= MAX_WRITERS - chunk.length) break;
            if (!inUse.has(name)) await this.seal(name);
          }
          await inGroups(chunk, ([key, group]) => this.writeTopic(key, group.brokerId, group.topic, group.rows));
        }
      } finally {
        // File writes run concurrently but snapshots must be in broker delivery order.
        for (const [i, { position }] of lines.entries()) {
          if (position) this.index.add(position.file, position.offset, position.length, batch[i].topic);
        }
        while (this.currentSegments.size > MAX_OFFSETS || this.keyLength > MAX_TOPIC_BYTES) {
          const [key, file] = this.currentSegments.entries().next().value!;
          this.evictSegment(key);
          await this.seal(file.name);
        }
      }
    });
  }

  read(query: LogQuery): Promise<LogPage> {
    return this.run(async () => {
      const { pointers, page } = this.index.select(query);
      const rows = new Array<LogRow>(pointers.length);
      const groups = new Map<string, number[]>();
      for (let i = pointers.length - 1; i >= 0; i--) {
        const name = pointers[i].file;
        const group = groups.get(name);
        if (group) group.push(i);
        else groups.set(name, [i]);
      }
      await inGroups([...groups], async ([name, indices]) => {
        // Adjacent messages in a topic file can share one disk read.
        const ranges: LogRange[] = [];
        const blocks = indices.map(i => {
          const { offset, length } = pointers[i];
          let range = ranges[ranges.length - 1];
          if (!range || range.offset + range.length !== offset) {
            range = { offset, length: 0 };
            ranges.push(range);
          }
          range.length += length;
          return ranges.length - 1;
        });
        const data = await this.files.read(name, ranges);
        indices.forEach((i, j) => {
          const { offset, length, sequence } = pointers[i];
          const block = blocks[j];
          const pos = offset - ranges[block].offset;
          const record = JSON.parse(decoder.decode(data[block].subarray(pos, pos + length)));
          rows[i] = { ...record, id: String(sequence), bytes: length };
        });
      });
      return { ...page, rows };
    });
  }

  configure(value: StorageSettings, save?: (settings: StorageSettings) => Promise<void>) {
    return this.run(async () => {
      const settings = validateSettings(value);
      await save?.(settings);
      this.config = settings;
    });
  }

  cleanup(now = Date.now()) {
    return this.run(async () => {
      if (!this.config.retentionDays) return 0;
      const cutoff = now - this.config.retentionDays * DAY;
      for (const [key, file] of this.currentSegments) {
        if (file.lastWrite > cutoff) continue;
        await this.seal(file.name);
        this.evictSegment(key);
      }
      const deleted = new Set<string>();
      try {
        const expired = (await this.files.list()).filter(({ name, mtimeMs }) =>
          !this.writers.has(name) && isLogName(name) && mtimeMs <= cutoff);
        await inGroups(expired, async ({ name, size }) => {
          if (await this.files.remove(name, cutoff, size) !== false) deleted.add(name);
        });
      } finally {
        for (const [key, file] of this.currentSegments) if (deleted.has(file.name)) this.evictSegment(key);
        this.index.forget(deleted);
      }
      return deleted.size;
    });
  }
}
