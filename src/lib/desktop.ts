import type { StorageBridge } from '../../shared/messageLog';
import type { MqttBridge, MqttEvent } from '../../shared/mqttClient';

interface InitialState {
  platform: string;
  preferences: Record<string, string>;
}

export interface Update {
  status: 'current' | 'available' | 'unavailable' | 'installed';
  current: string;
  version?: string;
  size?: number;
  message?: string;
}

export interface UpdateProgress {
  phase: 'downloading' | 'verifying' | 'installing';
  received: number;
  total: number;
}

interface DesktopEvents {
  'mqtt:event': { id: string; event: MqttEvent };
  'update:progress': UpdateProgress;
  'common:WindowMaximise': void;
  'common:WindowUnMaximise': void;
}

// Wails serves the runtime matching the Go binary at /wails/runtime.js.
interface WailsRuntime {
  Call: { ByName<T>(method: string, ...args: unknown[]): Promise<T> };
  Window: {
    Minimise(): Promise<void>;
    ToggleMaximise(): Promise<void>;
    IsMaximised(): Promise<boolean>;
    Close(): Promise<void>;
  };
  Events: {
    On<K extends keyof DesktopEvents>(name: K, listener: (event: { data: DesktopEvents[K] }) => void): () => void;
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
    get window() { return runtime.Window; },
    onMaximiseChange(listener: (maximised: boolean) => void) {
      const offMaximise = runtime.Events.On('common:WindowMaximise', () => listener(true));
      const offRestore = runtime.Events.On('common:WindowUnMaximise', () => listener(false));
      return () => { offMaximise(); offRestore(); };
    },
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
    async installUpdate(version: string, progress: (data: UpdateProgress) => void) {
      const off = runtime.Events.On('update:progress', ({ data }) => progress(data));
      try {
        await call<void>('InstallUpdate', version);
      } finally {
        off();
      }
    },
    exportConfig: (backup: string) => call<boolean>('ExportConfig', backup),
    copyText: (text: string) => call<void>('CopyText', text),
  };
}

const runtimePath = '/wails/runtime.js';
const native = typeof window !== 'undefined' &&
  (window.location.protocol === 'wails:' || window.location.hostname === 'wails.localhost');

export const desktop = native ? createDesktop(() => import(/* @vite-ignore */ runtimePath)) : undefined;
