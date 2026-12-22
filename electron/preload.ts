import { contextBridge, ipcRenderer } from 'electron';
import type { StorageBridge } from './messageLog.js';
import type { MqttBridge } from './mqttClient.js';

const mqtt: MqttBridge = {
  connect: (id, url, options) => ipcRenderer.invoke('mqtt:connect', id, url, options),
  async execute(id, command) {
    const failure: string | null = await ipcRenderer.invoke('mqtt:execute', id, command);
    if (failure !== null) throw new Error(failure);
  },
  disconnect: id => ipcRenderer.invoke('mqtt:disconnect', id),
  onEvent(callback) {
    const listener = (_event: Electron.IpcRendererEvent, ...args: Parameters<typeof callback>) => callback(...args);
    ipcRenderer.on('mqtt:event', listener);
    return () => { ipcRenderer.removeListener('mqtt:event', listener); };
  },
};

const storage: StorageBridge = {
  settings: () => ipcRenderer.invoke('storage:settings'),
  configure: value => ipcRenderer.invoke('storage:configure', value),
  read: query => ipcRenderer.invoke('storage:read', query),
  history: query => ipcRenderer.invoke('storage:history', query),
  historyTopics: (brokerId, search) => ipcRenderer.invoke('storage:topics', brokerId, search),
  cancelHistory: () => ipcRenderer.invoke('storage:cancel-history'),
  clear: () => ipcRenderer.invoke('storage:clear'),
  openFolder: () => ipcRenderer.invoke('storage:open'),
};

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron,
  },
  updates: {
    check: () => ipcRenderer.invoke('app:check-for-updates'),
  },
  mqtt,
  storage,
});
