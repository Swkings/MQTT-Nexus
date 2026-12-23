import type { StorageBridge } from '../../shared/messageLog';
import type { MqttBridge, MqttEvent } from '../../shared/mqttClient';

interface InitialState {
  platform: string;
  preferences: Record<string, string>;
}

interface Update {
  status: 'current' | 'manual' | 'unavailable';
  version?: string;
  message?: string;
}

// Wails serves the runtime matching the Go binary at /wails/runtime.js.
interface WailsRuntime {
  Call: { ByName<T>(method: string, ...args: unknown[]): Promise<T> };
  Events: {
    On(name: 'mqtt:event', listener: (event: { data: { id: string; event: MqttEvent } }) => void): () => void;
  };
}

export function createDesktop(loadRuntime: () => Promise<WailsRuntime>) {
  let runtime: WailsRuntime;
  let state: InitialState;
  function call<T>(method: string, ...args: unknown[]) {
    return runtime.Call.ByName<T>(`github.com/Swkings/MQTT-Nexus/internal/desktop.Service.${method}`, ...args);
  }

  // Wails dispatches requests concurrently. Preserve React's disconnect → clear → connect
  // order without waiting for in-flight broker acknowledgements or long history scans.
  let pending = Promise.resolve();
  let saving = Promise.resolve();
  function transition(method: string, ...args: unknown[]) {
    const result = pending.then(() => call<void>(method, ...args));
    pending = result.catch(() => {});
    return result;
  }

  const mqtt: MqttBridge = {
    connect: (id, url, options) => transition('Connect', id, url, options),
    disconnect: id => transition('Disconnect', id),
    execute: (id, command) => call('Execute', id, command),
    onEvent: listener => runtime.Events.On('mqtt:event', ({ data }) => listener(data.id, data.event)),
  };
  const storage: StorageBridge = {
    settings: () => call('Settings'),
    configure: settings => transition('Configure', settings),
    clear: () => transition('Clear'),
    async read(query) {
      await pending;
      return call('Read', query);
    },
    history: query => call('History', query),
    historyTopics: (brokerId, search) => call('HistoryTopics', brokerId, search),
    cancelHistory: () => call('CancelHistory'),
    openFolder: () => call('OpenFolder'),
  };

  return {
    mqtt, storage,
    async initialize() {
      runtime = await loadRuntime();
      state = await call<InitialState>('Initialize');
    },
    get platform() { return state.platform; },
    getPreference: (key: string) => state.preferences[key] ?? null,
    setPreferences(changes: Record<string, string>) {
      const result = saving.then(async () => {
        await call<void>('SetPreferences', changes);
        Object.assign(state.preferences, changes);
      });
      saving = result.catch(() => {});
      return result;
    },
    checkForUpdates: () => call<Update>('CheckForUpdates'),
    exportConfig: (backup: string) => call<boolean>('ExportConfig', backup),
    copyText: (text: string) => call<void>('CopyText', text),
  };
}

const runtimePath = '/wails/runtime.js';
const native = typeof window !== 'undefined' &&
  (window.location.protocol === 'wails:' || window.location.hostname === 'wails.localhost');

export const desktop = native ? createDesktop(() => import(/* @vite-ignore */ runtimePath)) : undefined;
