import type { StorageBridge } from '../../electron/messageLog';
import type { MqttBridge } from '../../electron/mqttClient';

export interface ElectronAPI {
  platform: string;
  versions: {
    node: string;
    chrome: string;
    electron: string;
  };
  updates: {
    check: () => Promise<{
      status: 'available' | 'current' | 'manual' | 'unavailable' | 'error';
      version?: string;
      message?: string;
    }>;
  };
  mqtt: MqttBridge;
  storage: StorageBridge;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
