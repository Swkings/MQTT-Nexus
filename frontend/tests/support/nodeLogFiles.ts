import { constants } from 'node:fs';
import {
  chmod, lstat, mkdir, open, opendir, readdir, realpath, rmdir, unlink, type FileHandle,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isLogName, newestFirst, type LogFiles, type LogRange, type LogSegment, type LogWriter } from '../../shared/messageLog.js';

const { O_CREAT, O_EXCL, O_NOFOLLOW = 0, O_NONBLOCK = 0, O_RDONLY, O_RDWR } = constants;
const fileFlags = O_NOFOLLOW | O_NONBLOCK;

function hasCode(error: unknown, ...codes: string[]) {
  return error instanceof Error && 'code' in error && codes.includes(String(error.code));
}

function validPart(part: string) {
  return !!part && !/[\\:\0]|[. ]$/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part);
}

function pathParts(name: string, kind: 'path' | 'broker' = 'path') {
  const parts = name.split('/');
  const validDepth = kind === 'broker' ? parts.length === 1 : parts.length >= 2;
  if (!validDepth || !/^b-.+/.test(parts[0]) || !parts.every(validPart)) {
    throw new Error('Invalid relative message log path.');
  }
  return parts;
}

async function privateDirectory(path: string) {
  try {
    const stat = await lstat(path);
    if (!stat.isDirectory()) throw new Error('Expected a message directory, not a file or symbolic link.');
    if (process.platform !== 'win32' && (stat.mode & 0o777) !== 0o700) await chmod(path, 0o700);
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
    try {
      await mkdir(path, { mode: 0o700 });
    } catch (cause) {
      if (!hasCode(cause, 'EEXIST')) throw cause;
      await privateDirectory(path);
    }
  }
}

async function checkDirectory(path: string) {
  if (await realpath(path) !== path) throw new Error('Unsafe message directory link.');
}

async function fileInfo(file: string) {
  try {
    const stat = await lstat(file);
    return stat.isFile() && stat.nlink === 1 ? stat : undefined;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
}

interface OpenFile {
  handle: FileHandle;
  size: number;
  readers: Set<Promise<Uint8Array[]>>;
}

async function readRanges({ handle, size }: Pick<OpenFile, 'handle' | 'size'>, ranges: LogRange[]) {
  const results: Uint8Array[] = [];
  for (const { offset, length } of ranges) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
      || offset < 0 || length < 0 || length > size - offset) {
      throw new RangeError('Requested message is outside the log file.');
    }
    const bytes = new Uint8Array(length);
    for (let pos = 0; pos < length;) {
      const { bytesRead } = await handle.read(bytes, pos, length - pos, offset + pos);
      if (!bytesRead) throw new Error('Incomplete message log read.');
      pos += bytesRead;
    }
    results.push(bytes);
  }
  return results;
}

export async function openNodeFiles(directory: string): Promise<LogFiles> {
  const path = resolve(directory);
  if (!directory || path === dirname(path)) throw new Error('Expected a dedicated message directory.');
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await privateDirectory(path);
  const root = await realpath(path);
  const writers = new Map<string, OpenFile>();
  const checking = new Map<string, Promise<void>>();

  // Share checks across concurrent topics, never cache a directory after the check completes.
  function ensure(path: string) {
    const check = checking.get(path);
    if (check) return check;
    const pending = privateDirectory(path).finally(() => checking.delete(path));
    checking.set(path, pending);
    return pending;
  }

  async function newFile(name: string) {
    const parts = pathParts(name);
    // Recursive mkdir would follow a pre-existing symlink before we could inspect it.
    let parent = root;
    await ensure(parent);
    for (const part of parts.slice(0, -1)) {
      parent = join(parent, part);
      await ensure(parent);
    }
    return join(parent, parts[parts.length - 1]);
  }

  async function existingFile(name: string) {
    const file = join(root, ...pathParts(name));
    await checkDirectory(dirname(file));
    const entry = await lstat(file);
    if (!entry.isFile() || entry.nlink !== 1) throw new Error('Expected a regular message file without links.');
    return { file, mtimeMs: entry.mtimeMs, size: entry.size };
  }

  async function writer(name: string, expected?: number): Promise<LogWriter> {
    if (writers.has(name)) throw new Error('Message log is already open.');
    const create = expected === undefined;
    const file = create ? await newFile(name) : (await existingFile(name)).file;
    const handle = await open(file, fileFlags | O_RDWR | (create ? O_CREAT | O_EXCL : 0), 0o600);
    try {
      if (!create) {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.nlink !== 1 || stat.size !== expected) {
          throw new Error('Message log size or file type changed.');
        }
        if (process.platform !== 'win32' && (stat.mode & 0o777) !== 0o600) await handle.chmod(0o600);
      }
      if (writers.has(name)) throw new Error('Message log is already open.');
    } catch (error) {
      await handle.close();
      throw error;
    }

    const active: OpenFile = { handle, size: expected ?? 0, readers: new Set() };
    writers.set(name, active);
    return {
      async append(bytes) {
        if (writers.get(name) !== active) throw new Error('Message log is closed.');
        try {
          for (let pos = 0; pos < bytes.length;) {
            const { bytesWritten } = await handle.write(bytes, pos, bytes.length - pos, active.size + pos);
            if (!bytesWritten) throw new Error('Incomplete message log write.');
            pos += bytesWritten;
          }
          active.size += bytes.length;
        } catch (error) {
          await handle.truncate(active.size);
          throw error;
        }
      },
      async close() {
        if (writers.get(name) !== active) return;
        writers.delete(name);
        // Rotation can start between two ranges of a history read.
        if (active.readers.size) await Promise.allSettled(active.readers);
        await handle.close();
      },
    };
  }

  // A for-await break closes every open directory, including suspended parent iterators.
  async function* scan(folder: string, mode: 'segments' | 'topics'): AsyncGenerator<LogSegment> {
    const dir = join(root, folder);
    try {
      await checkDirectory(dir);
      let represented = false;
      for await (const entry of await opendir(dir)) {
        if (!validPart(entry.name)) continue;
        const name = `${folder}/${entry.name}`;
        if (mode === 'topics' && entry.isDirectory()) {
          yield* scan(name, mode);
          continue;
        }
        if (represented || !entry.isFile() || !isLogName(name)) continue;
        const stat = await fileInfo(join(dir, entry.name));
        if (!stat) continue;
        // A partial append must not expose an incomplete JSONL record to a history query.
        const size = Math.min(stat.size, writers.get(name)?.size ?? stat.size);
        if (mode === 'topics' && !size) continue;
        represented = mode === 'topics';
        yield { name, size, mtimeMs: stat.mtimeMs };
      }
    } catch (error) {
      if (!hasCode(error, 'ENOENT', 'ENOTDIR')) throw error;
    }
  }

  return {
    create: name => writer(name),
    reopen: (name, size) => writer(name, size),

    async latest(folder) {
      pathParts(folder);
      let latest: LogSegment | undefined;
      for await (const file of scan(folder, 'segments')) {
        if (!latest || newestFirst(file, latest) < 0) latest = file;
      }
      return latest;
    },

    async segments(folder: string) {
      pathParts(folder);
      const files: LogSegment[] = [];
      for await (const file of scan(folder, 'segments')) files.push(file);
      return files.sort(newestFirst);
    },

    async *topicFiles(brokerFolder: string) {
      pathParts(brokerFolder, 'broker');
      for await (const { name, size } of scan(brokerFolder, 'topics')) yield { name, size };
    },

    async read(name, ranges) {
      const active = writers.get(name);
      if (active) {
        const pending = readRanges(active, ranges);
        active.readers.add(pending);
        try {
          return await pending;
        } finally {
          active.readers.delete(pending);
        }
      }
      const { file } = await existingFile(name);
      const handle = await open(file, fileFlags | O_RDONLY);
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected a regular message file without links.');
        return await readRanges({ handle, size: stat.size }, ranges);
      } finally {
        await handle.close();
      }
    },

    async list() {
      const files: { name: string; mtimeMs: number; size: number }[] = [];
      const pending = [{ name: '', directory: true }];
      while (pending.length) {
        await Promise.all(pending.splice(-16).map(async item => {
          const file = join(root, item.name);
          try {
            if (!item.directory) {
              const stat = await fileInfo(file);
              if (stat) files.push({ name: item.name, mtimeMs: stat.mtimeMs, size: stat.size });
              return;
            }
            if (await realpath(file) !== file) return;
            for (const entry of await readdir(file, { withFileTypes: true })) {
              if (!validPart(entry.name)) continue;
              if (!item.name && (!entry.isDirectory() || !entry.name.startsWith('b-'))) continue;
              if (!entry.isDirectory() && !entry.isFile()) continue;
              const name = item.name ? `${item.name}/${entry.name}` : entry.name;
              pending.push({ name, directory: entry.isDirectory() });
            }
          } catch (error) {
            if (!hasCode(error, 'ENOENT')) throw error;
          }
        }));
      }
      return files;
    },

    async remove(name, cutoff?: number, expectedSize?: number): Promise<void | false> {
      if (writers.has(name)) throw new Error('Cannot remove an open message log.');
      let file: string;
      try {
        const current = await existingFile(name);
        if (cutoff !== undefined && current.mtimeMs > cutoff) return false;
        if (expectedSize !== undefined && current.size !== expectedSize) return false;
        file = current.file;
        await unlink(file);
      } catch (error) {
        if (hasCode(error, 'ENOENT')) return;
        throw error;
      }
      for (let dir = dirname(file); dir !== root; dir = dirname(dir)) {
        try {
          await rmdir(dir);
        } catch (error) {
          if (hasCode(error, 'ENOENT', 'ENOTEMPTY', 'EEXIST')) break;
          throw error;
        }
      }
    },
  };
}
