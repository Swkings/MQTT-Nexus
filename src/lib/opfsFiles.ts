/// <reference lib="webworker" />
/// <reference lib="webworker.asynciterable" />

import {
  DEFAULT_SETTINGS,
  isLogName,
  newestFirst,
  validateSettings,
  type LogFiles,
  type LogRange,
  type LogSegment,
  type LogWriter,
  type StorageSettings,
} from '../../electron/messageLog';
import type { SharedSettings } from '../../electron/storage';

const folder = 'mqtt-nexus-messages';
const settingsFile = 'settings.json';
const maxCachedDirectories = 256;

function missing(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

function busy(error: unknown) {
  return error instanceof DOMException && error.name === 'NoModificationAllowedError';
}

function unavailable(error: unknown) {
  return missing(error) || busy(error) || (error instanceof DOMException
    && (error.name === 'NotAllowedError' || error.name === 'NotReadableError'));
}

// A metadata snapshot alone cannot tell whether another worker is still writing.
async function inspectClosed(handle: FileSystemFileHandle) {
  const access = await handle.createSyncAccessHandle();
  try {
    const file = await handle.getFile();
    return { size: access.getSize(), mtimeMs: file.lastModified };
  } finally {
    access.close();
  }
}

function transfer(
  file: FileSystemSyncAccessHandle,
  operation: 'read' | 'write',
  bytes: Uint8Array,
  offset: number,
) {
  let done = 0;
  while (done < bytes.length) {
    const count = file[operation](bytes.subarray(done), { at: offset + done });
    if (!Number.isInteger(count) || count <= 0 || count > bytes.length - done) {
      throw new Error(`Incomplete message log ${operation}.`);
    }
    done += count;
  }
}

function checkRange({ offset, length }: LogRange, size: number) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
    || offset < 0 || length < 0 || length > size - offset) {
    throw new RangeError('Requested message is outside the log file.');
  }
}

function readRanges(file: FileSystemSyncAccessHandle, ranges: LogRange[]) {
  const size = file.getSize();
  return ranges.map(range => {
    checkRange(range, size);
    const { offset, length } = range;
    const bytes = new Uint8Array(length);
    transfer(file, 'read', bytes, offset);
    return bytes;
  });
}

// An evicted writer may now belong to another tab. Its previously indexed bytes are immutable.
async function readSnapshot(handle: FileSystemFileHandle, ranges: LogRange[]) {
  const file = await handle.getFile();
  return Promise.all(ranges.map(async range => {
    checkRange(range, file.size);
    const data = await file.slice(range.offset, range.offset + range.length).arrayBuffer();
    if (data.byteLength !== range.length) throw new Error('Incomplete message log read.');
    return new Uint8Array(data);
  }));
}

async function storageDirectory() {
  if (!globalThis.navigator?.storage?.getDirectory || !navigator.locks?.request
    || typeof FileSystemFileHandle === 'undefined' || !FileSystemFileHandle.prototype.createSyncAccessHandle) {
    throw new Error('Message logging requires OPFS and Web Locks in a dedicated worker. Use HTTPS or localhost in a supported browser.');
  }

  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(folder, { create: true });
}

export async function loadBrowserSettings(): Promise<StorageSettings> {
  const root = await storageDirectory();
  return navigator.locks.request(`${folder}/${settingsFile}`, async () => {
    let handle: FileSystemFileHandle;
    try {
      handle = await root.getFileHandle(settingsFile);
    } catch (error) {
      if (missing(error)) return { ...DEFAULT_SETTINGS };
      throw error;
    }
    try {
      const file = await handle.getFile();
      return validateSettings(JSON.parse(await file.text()));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('Invalid message storage settings file.');
      throw error;
    }
  });
}

export async function saveBrowserSettings(settings: StorageSettings): Promise<void> {
  const data = JSON.stringify(validateSettings(settings));
  const root = await storageDirectory();
  await navigator.locks.request(`${folder}/${settingsFile}`, async () => {
    const handle = await root.getFileHandle(settingsFile, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(data);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  });
}

export function browserSharedSettings(): SharedSettings {
  // The outer lock also spans log cleanup. File I/O inside it uses the settings.json lock.
  const key = `${folder}:maintenance`;
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(key);
  return {
    exclusive: task => navigator.locks.request(key, task),
    load: loadBrowserSettings,
    notify: () => channel?.postMessage(null),
    subscribe(refresh) {
      if (channel) channel.onmessage = refresh;
      return () => channel?.close();
    },
  };
}

function validPart(part: string) {
  return !!part && part !== '.' && part !== '..' && !/[\\:\0]/.test(part);
}

function pathParts(name: string, kind: 'path' | 'broker' = 'path') {
  const parts = name.split('/');
  const validDepth = kind === 'broker' ? parts.length === 1 : parts.length >= 2;
  if (!validDepth || !/^b-.+/.test(parts[0]) || !parts.every(validPart)) {
    throw new Error('Invalid relative message log path.');
  }
  return parts;
}

// Different topics may open in parallel. Cleanup needs exclusive access to the broker's directory tree.
async function locked<T>(
  name: string,
  mode: 'open' | 'remove',
  run: (parts: string[], leaf: string) => Promise<T>,
): Promise<T> {
  const parts = pathParts(name);
  const tree = `${folder}/${parts[0]}`;
  const action = () => run(parts.slice(0, -1), parts.at(-1)!);
  if (mode === 'remove') return navigator.locks.request(tree, action);
  // OPFS has no exclusive-create flag. Serialize same-file checks and opens across tabs.
  return navigator.locks.request(tree, { mode: 'shared' }, () =>
    navigator.locks.request(`${folder}:file/${name}`, action));
}

export async function openBrowserFiles(): Promise<LogFiles> {
  const root = await storageDirectory();
  const writers = new Map<string, FileSystemSyncAccessHandle>();
  const directories = new Map<string, Promise<FileSystemDirectoryHandle>>();

  async function directory(parts: string[], create = false) {
    const chain = [root];
    let dir = root;
    let path = '';
    for (const part of parts) {
      path += part + '/';
      let next = directories.get(path);
      if (!next) {
        next = dir.getDirectoryHandle(part, { create });
        if (directories.size >= maxCachedDirectories) directories.delete(directories.keys().next().value!);
        directories.set(path, next);
      }
      try {
        dir = await next;
      } catch (error) {
        if (directories.get(path) === next) directories.delete(path);
        throw error;
      }
      chain.push(dir);
    }
    return { dir, chain };
  }

  async function resolve(parts: string[], leaf: string, create = false) {
    const lookup = async () => {
      const { dir, chain } = await directory(parts, create);
      if (create) {
        try {
          await dir.getFileHandle(leaf);
          throw new Error(`Message log already exists: ${leaf}`);
        } catch (error) {
          if (!missing(error)) throw error;
        }
      }
      return { chain, dir, handle: await dir.getFileHandle(leaf, { create }) };
    };

    try {
      return await lookup();
    } catch (error) {
      // Another tab may have removed a cached directory after its last file expired.
      if (!missing(error) || !parts.length) throw error;
      directories.clear();
      return lookup();
    }
  }

  function openWriter(name: string, size?: number): Promise<LogWriter> {
    return locked(name, 'open', async (parts, leaf): Promise<LogWriter> => {
      if (writers.has(name)) throw new Error('Message log is already open.');
      const { handle } = await resolve(parts, leaf, size === undefined);
      const file = await handle.createSyncAccessHandle();
      let end = size ?? 0;
      if (file.getSize() !== end) {
        file.close();
        throw new Error(`Message log size changed: ${name}`);
      }
      writers.set(name, file);
      return {
        async append(bytes) {
          if (writers.get(name) !== file) throw new Error('Message log is closed.');
          try {
            transfer(file, 'write', bytes, end);
            end += bytes.length;
          } catch (error) {
            file.truncate(end);
            throw error;
          }
        },
        async close() {
          if (writers.get(name) !== file) return;
          writers.delete(name);
          try {
            file.flush();
          } finally {
            file.close();
          }
        },
      };
    });
  }

  type SegmentInfo = LogSegment & { handle: FileSystemFileHandle };

  async function* scan(
    dir: FileSystemDirectoryHandle,
    path: string,
    mode: 'segments' | 'topics',
  ): AsyncGenerator<SegmentInfo> {
    let represented = false;
    try {
      for await (const entry of dir.values()) {
        if (!validPart(entry.name)) continue;
        const name = `${path}/${entry.name}`;
        if (mode === 'topics' && entry.kind === 'directory') {
          yield* scan(entry as FileSystemDirectoryHandle, name, mode);
          continue;
        }
        if (represented || entry.kind !== 'file' || !isLogName(name)) continue;
        const handle = entry as FileSystemFileHandle;
        try {
          const file = await handle.getFile();
          const size = writers.get(name)?.getSize() ?? file.size;
          if (mode === 'topics' && !size) continue;
          represented = mode === 'topics';
          yield { name, size, mtimeMs: file.lastModified, handle };
        } catch (error) {
          if (!unavailable(error)) throw error;
        }
      }
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }

  async function* logs(path: string, mode: 'segments' | 'topics') {
    const parts = pathParts(path, mode === 'topics' ? 'broker' : 'path');
    try {
      const { dir } = await directory(parts);
      yield* scan(dir, path, mode);
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }

  async function candidates(path: string) {
    const files: SegmentInfo[] = [];
    for await (const file of logs(path, 'segments')) files.push(file);
    return files.sort(newestFirst);
  }

  return {
    create: name => openWriter(name),
    reopen: (name, size) => openWriter(name, size),

    async latest(path) {
      for (const { name, handle } of await candidates(path)) {
        if (writers.has(name)) continue;
        try {
          const metadata = await locked(name, 'open', () => inspectClosed(handle));
          return { name, ...metadata };
        } catch (error) {
          if (!unavailable(error)) throw error;
        }
      }
      return undefined;
    },

    async segments(path: string) {
      return (await candidates(path)).map(({ name, size, mtimeMs }) => ({ name, size, mtimeMs }));
    },

    async *topicFiles(brokerFolder: string) {
      for await (const { name, size } of logs(brokerFolder, 'topics')) yield { name, size };
    },

    async read(name, ranges) {
      // The active file already has an exclusive handle. Explicit offsets keep reads independent of appends.
      const active = writers.get(name);
      if (active) return readRanges(active, ranges);
      return locked(name, 'open', async (parts, leaf) => {
        if (!ranges.length) return [];
        const writer = writers.get(name);
        if (writer) return readRanges(writer, ranges);
        const { handle } = await resolve(parts, leaf);
        let file: FileSystemSyncAccessHandle;
        try {
          file = await handle.createSyncAccessHandle();
        } catch (error) {
          if (busy(error)) return readSnapshot(handle, ranges);
          throw error;
        }
        try {
          return readRanges(file, ranges);
        } finally {
          file.close();
        }
      });
    },

    async list() {
      const files: { name: string; mtimeMs: number; size: number }[] = [];
      async function walk(dir: FileSystemDirectoryHandle, prefix: string) {
        for await (const entry of dir.values()) {
          const name = prefix + entry.name;
          if (!prefix && (entry.kind !== 'directory' || !entry.name.startsWith('b-'))) continue;
          try {
            if (entry.kind === 'directory') {
              await walk(entry as FileSystemDirectoryHandle, name + '/');
            } else {
              const file = await (entry as FileSystemFileHandle).getFile();
              files.push({ name, mtimeMs: file.lastModified, size: file.size });
            }
          } catch (error) {
            if (!missing(error)) throw error;
          }
        }
      }
      await walk(root, '');
      return files;
    },

    remove(name: string, cutoff?: number, expectedSize?: number) {
      return locked(name, 'remove', async (parts, leaf): Promise<void | false> => {
        const cleanup = cutoff !== undefined || expectedSize !== undefined;
        if (writers.has(name)) {
          if (cleanup) return false;
          throw new Error('Cannot remove an open message log.');
        }
        try {
          const { chain, dir, handle } = await resolve(parts, leaf);
          // Some private browsing contexts keep lastModified unchanged after a sync append.
          if (cleanup) {
            const current = await inspectClosed(handle);
            if (cutoff !== undefined && current.mtimeMs > cutoff) return false;
            if (expectedSize !== undefined && current.size !== expectedSize) return false;
          }
          await dir.removeEntry(leaf);
          for (let i = parts.length - 1; i >= 0; i--) {
            try {
              await chain[i].removeEntry(parts[i]);
              directories.delete(parts.slice(0, i + 1).join('/') + '/');
            } catch {
              // Never remove a non-empty directory or invalidate a successful file removal.
              break;
            }
          }
        } catch (error) {
          if (cleanup && busy(error)) return false;
          if (!missing(error)) throw error;
        }
      });
    },
  };
}
