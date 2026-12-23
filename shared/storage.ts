import { HistoryReader } from './history.js';
import { MessageLog, type LogFiles, type StorageBridge, type StorageSettings } from './messageLog.js';

export interface SharedSettings {
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  load(): Promise<StorageSettings>;
  notify(): void;
  subscribe(refresh: () => void): () => void;
}

export function createStorage(
  files: LogFiles,
  location: string,
  settings: StorageSettings,
  save: (settings: StorageSettings) => Promise<void>,
  flush: () => void,
  shared?: SharedSettings,
) {
  const log = new MessageLog(files, settings);
  const history = new HistoryReader(log);
  let closed = false;
  const exclusive = <T>(task: () => Promise<T>) => shared ? shared.exclusive(task) : task();

  async function refresh() {
    if (shared && !closed) await log.configure(await shared.load());
  }

  // A suspended tab can miss notifications. Hold the policy lock from reloading
  // the saved settings until deletion finishes. A failed reload skips cleanup.
  async function cleanup() {
    if (shared) await refresh();
    if (!closed) await log.cleanup();
  }
  const unsubscribe = shared?.subscribe(() => {
    void exclusive(refresh).catch(error => console.error('[Storage] Settings refresh failed:', error));
  });
  const scheduledCleanup = () => exclusive(cleanup).catch(error => console.error('[Storage] Cleanup failed:', error));
  void scheduledCleanup();
  const timer = setInterval(scheduledCleanup, 60 * 60 * 1000);
  const api: StorageBridge = {
    settings: () => exclusive(async () => {
      if (shared) await refresh();
      return { ...log.settings, location };
    }),
    configure: value => exclusive(async () => {
      if (closed) throw new Error('Message storage is closed.');
      flush();
      await log.configure(value, save);
      if (!closed) shared?.notify();
      await cleanup();
    }),
    read: query => log.read(query),
    history(query) {
      if (!query.cursor) flush();
      return history.page(query);
    },
    historyTopics: (brokerId, search) => history.topics(brokerId, search),
    async cancelHistory() { history.cancelSearch(); },
    clear() {
      flush();
      return log.clear();
    },
  };
  return {
    log, api,
    close() {
      closed = true;
      unsubscribe?.();
      history.cancel();
      clearInterval(timer);
      return log.close();
    },
  };
}
