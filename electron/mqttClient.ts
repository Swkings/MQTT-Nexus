import mqtt, { type IClientOptions } from 'mqtt';
import { MessageRecorder } from './messageRecorder.js';
import type { MessageLog } from './messageLog.js';

type QoS = 0 | 1 | 2;
export type ConnectionOptions = Pick<IClientOptions, 'clientId' | 'username' | 'password' | 'clean'> & { brokerId?: string };

export type MqttEvent =
  | { type: 'connected' }
  | { type: 'closed'; reconnecting: boolean }
  | { type: 'error'; message: string };

export type MqttCommand =
  | { type: 'subscribe'; topic: string; qos: QoS }
  | { type: 'unsubscribe'; topic: string }
  | { type: 'publish'; topic: string; payload: string; qos: QoS };

export interface MqttBridge {
  connect(id: string, url: string, options: ConnectionOptions): Promise<void>;
  execute(id: string, command: MqttCommand): Promise<void>;
  disconnect(id: string): Promise<void>;
  onEvent(callback: (id: string, event: MqttEvent) => void): () => void;
}

export interface MqttConnection {
  execute(command: MqttCommand): Promise<void>;
  close(): void;
}

// Both the Electron main process and the browser use the same MQTT.js lifecycle.
export function openMqttClient(
  url: string,
  options: ConnectionOptions,
  notify: (event: MqttEvent) => void,
  autoReconnect: boolean,
  log: MessageLog,
): MqttConnection & { flush(): Promise<void> } {
  const endpoint = new URL(url);
  if (!endpoint.hostname || !['mqtt:', 'mqtts:', 'ws:', 'wss:'].includes(endpoint.protocol)) {
    throw new Error('Invalid MQTT broker URL');
  }
  const { clientId, username, password, clean } = options;
  const client = mqtt.connect(url, {
    clientId, username, password, clean,
    protocolVersion: 4,
    reconnectPeriod: autoReconnect ? 1000 : 0,
    // The app restores saved filters after each CONNACK.
    resubscribe: false,
  });

  let closed = false;
  client.on('connect', () => {
    if (!closed) notify({ type: 'connected' });
  });
  client.on('error', error => {
    if (!closed) notify({ type: 'error', message: error.message });
  });
  client.on('close', () => {
    if (!closed) notify({ type: 'closed', reconnecting: client.reconnecting });
  });
  const recorder = new MessageRecorder(log, options.brokerId || 'default', error => {
    const message = 'Message storage failed. ' + (error instanceof Error ? error.message : String(error));
    if (!closed) {
      closed = true;
      client.options.reconnectPeriod = 0;
      client.end(true);
      notify({ type: 'error', message });
    } else console.error(message);
  });
  client.handleMessage = (packet, done) => {
    if (closed) return done();
    recorder.receive(packet.topic.toString(), packet.payload, packet.qos, done);
  };

  return {
    flush: () => recorder.flush(),
    async execute(command) {
      if (closed || !client.connected) throw new Error('MQTT client is not connected');
      const { topic } = command;
      switch (command.type) {
        case 'subscribe':
          await client.subscribeAsync(topic, { qos: command.qos });
          break;
        case 'unsubscribe':
          await client.unsubscribeAsync(topic);
          break;
        case 'publish':
          await client.publishAsync(topic, command.payload, { qos: command.qos });
          break;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      void recorder.flush();
      // Force MQTT.js to reject pending QoS acknowledgements when abandoning this session.
      client.options.reconnectPeriod = 0;
      client.end(true);
    },
  };
}
