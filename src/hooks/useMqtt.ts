import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectionOptions, MqttCommand, MqttConnection } from '../../shared/mqttClient';
import { isValidPublishTopic, isValidTopicFilter, matchesTopicFilter } from '../lib/topics';
import { desktop } from '../lib/desktop';
import { openMqttSession } from './mqttSession';
import { useMessageWindow } from './useMessageWindow';
export type { MqttMessage } from './mqttMessages';

type ConnectionState =
  | { status: 'connected'; ready: MqttConnection; errorMsg?: never }
  | { status: 'disconnected' | 'connecting' | 'error'; ready?: never; errorMsg?: string };

export function useMqtt() {
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [{ status, ready, errorMsg = null }, setConnection] = useState<ConnectionState>({ status: 'disconnected' });
  const [subscriptions, setSubscriptions] = useState<string[]>([]);
  const active = useRef<MqttConnection | null>(null);
  const { startReading, storageError, ...history } = useMessageWindow(status === 'connected');

  // A topic can be covered by several acknowledged filters at the same time.
  useEffect(() => {
    if (selectedTopic && !subscriptions.some(filter => matchesTopicFilter(filter, selectedTopic))) {
      setSelectedTopic(null);
    }
  }, [selectedTopic, subscriptions]);

  const close = useCallback(() => {
    active.current?.close();
    active.current = null;
  }, []);
  useEffect(() => close, [close]);

  const disconnect = useCallback(() => {
    close();
    setConnection({ status: 'disconnected' });
    setSubscriptions([]);
  }, [close]);

  const connect = useCallback((url: string, options: ConnectionOptions) => {
    close();
    setSubscriptions([]);
    setConnection({ status: 'connecting' });
    startReading();
    try {
      const session = openMqttSession(url, options, event => {
        switch (event.type) {
          case 'connected':
            setConnection({ status: 'connected', ready: session });
            break;
          case 'error':
            setSubscriptions([]);
            setConnection({ status: 'error', errorMsg: event.message });
            break;
          case 'closed':
            if (!event.reconnecting) close();
            setSubscriptions([]);
            setConnection(prev => {
              if (event.reconnecting) return { status: 'connecting', errorMsg: prev.errorMsg };
              if (prev.status === 'error') return prev;
              if (prev.status === 'connecting') return { status: 'error', errorMsg: 'Broker closed before connecting.' };
              return { status: 'disconnected' };
            });
            break;
        }
      }, desktop?.mqtt);
      active.current = session;
    } catch (error) {
      setConnection({ status: 'error', errorMsg: error instanceof Error ? error.message : 'Connection failed' });
    }
  }, [close, startReading]);

  // Capture the acknowledged session so an awaited subscription can never publish on another broker.
  const execute = useCallback(async (command: MqttCommand) => {
    if (!ready || ready !== active.current) throw new Error('MQTT client is not connected');
    await ready.execute(command);
    if (ready !== active.current) throw new Error('MQTT session is no longer active');
  }, [ready]);

  const subscribe = useCallback(async (topic: string, qos: 0 | 1 | 2 = 0) => {
    if (!isValidTopicFilter(topic)) throw new Error('Invalid MQTT topic filter');
    await execute({ type: 'subscribe', topic, qos });
    setSubscriptions(prev => prev.includes(topic) ? prev : [...prev, topic]);
  }, [execute]);

  const unsubscribe = useCallback(async (topic: string) => {
    await execute({ type: 'unsubscribe', topic });
    setSubscriptions(prev => prev.filter(value => value !== topic));
  }, [execute]);

  const publish = useCallback(async (topic: string, payload: string, qos: 0 | 1 | 2 = 0) => {
    if (!isValidPublishTopic(topic)) throw new Error('Invalid MQTT publish topic');
    await execute({ type: 'publish', topic, payload, qos });
  }, [execute]);

  return {
    ...history,
    status,
    errorMsg: errorMsg || storageError,
    subscriptions,
    connect,
    disconnect,
    subscribe,
    unsubscribe,
    publish,
    selectedTopic,
    setSelectedTopic,
  };
}
