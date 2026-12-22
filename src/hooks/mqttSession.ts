import { browserMqtt } from '../lib/messageStorage';
import type { ConnectionOptions, MqttBridge, MqttConnection, MqttEvent } from '../../electron/mqttClient';

let sessionSequence = 0;

export function openMqttSession(
  url: string,
  options: ConnectionOptions,
  notify: (event: MqttEvent) => void,
  bridge?: MqttBridge,
): MqttConnection {
  if (!bridge) {
    if (!/^wss?:\/\//i.test(url)) {
      throw new Error('Use ws:// or wss:// in a browser. TCP connections require the desktop app.');
    }
    bridge = browserMqtt;
  }

  // Events already queued by the previous IPC connection may arrive after a switch.
  const id = `${Date.now()}-${++sessionSequence}`;
  let closed = false;
  const unsubscribe = bridge.onEvent((source, event) => {
    if (!closed && source === id) notify(event);
  });
  void bridge.connect(id, url, options).catch(error => {
    if (!closed) notify({ type: 'error', message: error.message });
  });

  return {
    async execute(command) {
      if (closed) throw new Error('MQTT session is no longer active');
      await bridge.execute(id, command);
    },
    close() {
      if (closed) return;
      closed = true;
      unsubscribe();
      void bridge.disconnect(id).catch(error => console.error('[MQTT] Disconnect failed:', error));
    },
  };
}
