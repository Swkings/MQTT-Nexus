// Vite resolves the generated bindings' /wails/runtime.js import here. Load the
// actual runtime from the native asset server only when the desktop app starts.
import type { MqttEvent } from '../../shared/mqttClient';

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

// The bridge only needs the Promise API of Wails' CancellablePromise subclass.
export type CancellablePromise<T> = Promise<T>;

interface Runtime {
  Call: { ByID<T>(id: number, ...args: unknown[]): CancellablePromise<T> };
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

const runtimePath = '/wails/runtime.js';
export const { Call, Window, Events }: Runtime = await import(/* @vite-ignore */ runtimePath);
