import type { Service } from '../../bindings/github.com/Swkings/MQTT-Nexus/internal/desktop';
import type { LogPage, LogRow, StorageBridge } from '../../shared/messageLog';
import type { MqttBridge } from '../../shared/mqttClient';
import type { UpdateProgress } from './wails';

export type { UpdateProgress } from './wails';
export type Update = Awaited<ReturnType<typeof Service.CheckForUpdates>> & {
  status: 'current' | 'available' | 'unavailable' | 'installed';
};

type DesktopRuntime = Pick<typeof import('./wails'), 'Window' | 'Events'> & { Service: typeof Service };

export function createDesktop(loadRuntime: () => Promise<DesktopRuntime>) {
  let runtime: DesktopRuntime;
  let platform: string;
  let preferences: Partial<Record<string, string>>;

  // Wails dispatches requests concurrently. Preserve React's disconnect → clear → connect
  // order without waiting for in-flight broker acknowledgements or long history scans.
  let pending = Promise.resolve();
  let saving = Promise.resolve();
  function transition(action: () => Promise<void>) {
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  }

  const mqtt: MqttBridge = {
    connect: (id, url, options) => transition(() => runtime.Service.Connect(id, url, {
      brokerId: options.brokerId ?? '',
      clientId: options.clientId ?? '',
      username: options.username ?? '',
      password: options.password?.toString() ?? '',
      clean: options.clean ?? false,
    })),
    disconnect: id => transition(() => runtime.Service.Disconnect(id)),
    execute: (id, command) => runtime.Service.Execute(id, { payload: '', qos: 0, ...command }),
    onEvent: listener => runtime.Events.On('mqtt:event', ({ data }) => listener(data.id, data.event)),
  };
  const storage: StorageBridge = {
    settings: () => runtime.Service.Settings(),
    configure: settings => transition(() => runtime.Service.Configure(settings)),
    clear: () => transition(() => runtime.Service.Clear()),
    async read(query) {
      await pending;
      const page = await runtime.Service.Read(query);
      // The Go store writes [topic, count] pairs and only uses the base64 encoding tag.
      return { ...page, rows: (page.rows ?? []) as LogRow[], counts: (page.counts ?? []) as LogPage['counts'] };
    },
    async history(query) {
      const page = await runtime.Service.History(query);
      return {
        ...page, rows: (page.rows ?? []) as LogRow[], snapshot: page.snapshot ?? '',
        start: page.start ?? undefined, next: page.next ?? undefined,
      };
    },
    historyTopics: async (brokerId, search) => await runtime.Service.HistoryTopics(brokerId, search) ?? [],
    cancelHistory: () => runtime.Service.CancelHistory(),
    openFolder: () => runtime.Service.OpenFolder(),
  };

  return {
    mqtt, storage,
    async initialize() {
      runtime = await loadRuntime();
      const state = await runtime.Service.Initialize();
      platform = state.platform;
      preferences = state.preferences ?? {};
    },
    get platform() { return platform; },
    get window() { return runtime.Window; },
    onMaximiseChange(listener: (maximised: boolean) => void) {
      const offMaximise = runtime.Events.On('common:WindowMaximise', () => listener(true));
      const offRestore = runtime.Events.On('common:WindowUnMaximise', () => listener(false));
      return () => { offMaximise(); offRestore(); };
    },
    getPreference: (key: string) => preferences[key] ?? null,
    setPreferences(changes: Record<string, string>) {
      const result = saving.then(async () => {
        await runtime.Service.SetPreferences(changes);
        Object.assign(preferences, changes);
      });
      saving = result.catch(() => {});
      return result;
    },
    checkForUpdates: () => runtime.Service.CheckForUpdates() as Promise<Update>,
    async installUpdate(version: string, progress: (data: UpdateProgress) => void) {
      const off = runtime.Events.On('update:progress', ({ data }) => progress(data));
      try {
        await runtime.Service.InstallUpdate(version);
      } finally {
        off();
      }
    },
    exportConfig: (backup: string) => runtime.Service.ExportConfig(backup),
    copyText: (text: string) => runtime.Service.CopyText(text),
  };
}

const native = typeof window !== 'undefined' &&
  (window.location.protocol === 'wails:' || window.location.hostname === 'wails.localhost');

export const desktop = native ? createDesktop(async () => {
  const [{ Service }, { Window, Events }] = await Promise.all([
    import('../../bindings/github.com/Swkings/MQTT-Nexus/internal/desktop'),
    import('./wails'),
  ]);
  return { Service, Window, Events };
}) : undefined;
