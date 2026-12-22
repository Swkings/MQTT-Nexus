import type { HistoryQuery } from '../../electron/history';
import type { LogQuery, StorageBridge, StorageSettings } from '../../electron/messageLog';
import type { MqttBridge, MqttCommand, MqttEvent, ConnectionOptions } from '../../electron/mqttClient';

export type WorkerCommand =
  | { action: 'settings' | 'clear' | 'cancelHistory' }
  | { action: 'history'; query: HistoryQuery }
  | { action: 'historyTopics'; brokerId: string; search: string }
  | { action: 'configure'; settings: StorageSettings }
  | { action: 'read'; query: LogQuery }
  | { action: 'connect'; id: string; url: string; options: ConnectionOptions }
  | { action: 'execute'; id: string; command: MqttCommand }
  | { action: 'disconnect'; id: string };

const desktop = typeof window === 'undefined' ? undefined : window.electronAPI;
const listeners = new Set<Parameters<MqttBridge['onEvent']>[0]>();
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>();
let worker: Worker | undefined;
let sequence = 0;

function startWorker() {
  const instance = new Worker(new URL('./mqtt.worker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = ({ data }) => {
    if (data.event) {
      for (const listener of listeners) listener(data.id, data.event as MqttEvent);
      return;
    }
    const pending = waiting.get(data.request);
    waiting.delete(data.request);
    if (data.error) pending?.reject(new Error(data.error));
    else pending?.resolve(data.result);
  };
  instance.onerror = event => {
    const error = new Error(event.message || 'Could not start the MQTT storage worker.');
    for (const pending of waiting.values()) pending.reject(error);
    waiting.clear();
    instance.terminate();
    worker = undefined;
    if (currentId) for (const listener of listeners) listener(currentId, { type: 'error', message: error.message });
  };
  return instance;
}

function call<T>(command: WorkerCommand): Promise<T> {
  return new Promise((resolve, reject) => {
    worker ??= startWorker();
    const request = ++sequence;
    worker.postMessage({ request, command });
    waiting.set(request, { resolve: value => resolve(value as T), reject });
  });
}

let currentId: string | undefined;
export const browserMqtt: MqttBridge = {
  connect(id, url, options) {
    currentId = id;
    return call({ action: 'connect', id, url, options });
  },
  execute: (id, command) => call({ action: 'execute', id, command }),
  disconnect(id) {
    if (currentId === id) currentId = undefined;
    return call({ action: 'disconnect', id });
  },
  onEvent(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

export const messageStorage: StorageBridge = desktop?.storage ?? {
  settings: () => call({ action: 'settings' }),
  configure: settings => call({ action: 'configure', settings }),
  read: query => call({ action: 'read', query }),
  history: query => call({ action: 'history', query }),
  historyTopics: (brokerId, search) => call({ action: 'historyTopics', brokerId, search }),
  cancelHistory: () => call({ action: 'cancelHistory' }),
  clear: () => call({ action: 'clear' }),
};

if (typeof window !== 'undefined' && !desktop) {
  // Start the scheduled cleanup even when no broker is selected.
  worker = startWorker();
  window.addEventListener('pagehide', () => {
    if (currentId) void browserMqtt.disconnect(currentId);
  });
}
