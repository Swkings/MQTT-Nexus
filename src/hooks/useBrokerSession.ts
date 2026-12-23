import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { brokerUrl } from '../lib/config';
import { isValidPublishTopic, matchesTopicFilter, requiresManualSubscription, subscriptionPlan, templatePlan } from '../lib/topics';
import type { BrokerConfig } from '../types';
import type { Notify } from './useConfig';
import { useMqtt } from './useMqtt';

function toggleItem(values: string[] = [], item: string, include: boolean) {
  if (!include) return values.filter(value => value !== item);
  return values.includes(item) ? values : [...values, item];
}

export function useBrokerSession(
  brokers: BrokerConfig[],
  setBrokers: Dispatch<SetStateAction<BrokerConfig[]>>,
  notify: Notify,
) {
  const mqtt = useMqtt();
  const { status, subscribe, unsubscribe, subscriptions, publish } = mqtt;
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = brokers.find(broker => broker.id === activeId);
  const connected = status === 'connected';
  const live = connected || status === 'connecting';
  const [pending, setPending] = useState<string[]>([]);
  const session = useRef(0);
  const [workspaceKey, setWorkspaceKey] = useState(0);

  function clearWorkspace() {
    setWorkspaceKey(key => key + 1);
    mqtt.clearMessages();
    mqtt.setSelectedTopic(null);
  }

  function reset() {
    mqtt.disconnect();
    clearWorkspace();
    setActiveId(null);
  }

  function connect(broker: BrokerConfig) {
    if (active && (active.id !== broker.id || brokerUrl(active) !== brokerUrl(broker))) {
      mqtt.disconnect();
      clearWorkspace();
    } else if (!active) mqtt.clearMessages();
    setActiveId(broker.id);
    const { clientId, username, password } = broker;
    mqtt.connect(brokerUrl(broker), { brokerId: broker.id, clientId, username, password, clean: true });
  }

  function select(broker: BrokerConfig) {
    if (broker.id === activeId && live) mqtt.disconnect();
    else connect(broker);
  }

  function saveBroker(data: BrokerConfig | Omit<BrokerConfig, 'id'>) {
    if ('id' in data) {
      setBrokers(prev => prev.map(broker => broker.id === data.id ? { ...broker, ...data } : broker));
      if (active && active.id === data.id) {
        const before = active.subscriptions ?? [];
        const after = data.subscriptions ?? [];
        const sameEndpoint = brokerUrl(active) === brokerUrl(data);
        const changed = before.length !== after.length || before.some((filter, i) => filter !== after[i]);
        if (sameEndpoint && (changed || subscriptions.some(requiresManualSubscription))) {
          // Only reset the live view. Keep disk history and the publish draft.
          session.current++;
          mqtt.disconnect();
          mqtt.clearMessages();
          mqtt.setSelectedTopic(null);
        }
        if (live) connect(data);
        else if (!sameEndpoint) reset();
      }
    } else {
      const id = Math.random().toString(36).slice(2, 11);
      setBrokers(prev => [...prev, { ...data, id, favoriteTopics: [] }]);
    }
  }

  function deleteBroker(id: string) {
    if (activeId === id) reset();
    setBrokers(prev => prev.filter(broker => broker.id !== id));
  }

  function updateTopic(field: 'favoriteTopics' | 'subscriptions', topic: string, include: boolean) {
    setBrokers(prev => prev.map(broker => broker.id === activeId
      ? { ...broker, [field]: toggleItem(broker[field], topic, include) }
      : broker));
  }

  async function changeSubscription(topic: string, enable: boolean, qos: 0 | 1 | 2 = 2) {
    const generation = session.current;
    setPending(prev => toggleItem(prev, topic, true));
    try {
      if (enable) await subscribe(topic, qos);
      else await unsubscribe(topic);
      if (generation === session.current && (enable || !requiresManualSubscription(topic))) {
        updateTopic('subscriptions', topic, enable);
      }
    } finally {
      if (generation === session.current) setPending(prev => toggleItem(prev, topic, false));
    }
  }

  function toggleSubscription(topic: string) {
    const generation = session.current;
    const enable = !subscriptions.includes(topic);
    return changeSubscription(topic, enable).then(() => true, error => {
      if (generation === session.current) {
        notify({ type: 'error', message: `Could not ${enable ? 'subscribe to' : 'unsubscribe from'} ${topic}. ${error.message}` });
      }
      return false;
    });
  }

  const subscribeSaved = useCallback((topics: string[]) => {
    const generation = session.current;
    setPending(topics);
    for (const topic of topics) {
      void subscribe(topic, 2).catch(error => {
        if (generation === session.current) notify({ type: 'error', message: `Could not subscribe to ${topic}. ${error.message}` });
      }).finally(() => {
        if (generation === session.current) setPending(prev => toggleItem(prev, topic, false));
      });
    }
  }, [subscribe, notify]);

  function applyTemplate(filters: string[], mode: 'add' | 'replace', enabled: string[]) {
    if (!active || pending.length) return;
    const plan = templatePlan(filters, active.subscriptions ?? [], subscriptions, mode, enabled);
    if (!plan.valid) return;
    if (mode === 'replace') {
      saveBroker({ ...active, subscriptions: plan.next });
    } else {
      if (plan.added.length) {
        setBrokers(prev => prev.map(broker => broker.id === active.id
          ? { ...broker, subscriptions: plan.next } : broker));
      }
      if (connected && plan.subscribe.length) subscribeSaved(plan.subscribe);
    }
    const manual = plan.manual.filter(topic => mode === 'replace' || (!enabled.includes(topic) && !subscriptions.includes(topic)));
    const count = plan.subscribe.length;
    const message = !live ? 'Filters saved for the next connection.'
      : mode === 'replace' ? 'Filters replaced. Reconnecting…'
      : count ? `Subscribing to ${count} filter${count === 1 ? '' : 's'}…` : 'Filters saved.';
    notify({ type: 'success', message: manual.length ? `${message} Enable ${manual.join(', ')} manually.` : message });
  }

  // Restore once per acknowledged connection, never in response to edits to the saved list.
  const restored = useRef<typeof subscribe | null>(null);
  useEffect(() => {
    if (!connected) {
      restored.current = null;
      session.current++;
      setPending([]);
      return;
    }
    if (!active || restored.current === subscribe) return;
    restored.current = subscribe;
    const { automatic, invalid } = subscriptionPlan(active.subscriptions);
    if (invalid.length) {
      notify({ type: 'error', message: 'Skipped invalid subscriptions. Edit the broker to fix its topic filters.' });
    }
    subscribeSaved(automatic);
  }, [active, connected, notify, subscribe, subscribeSaved]);

  function favorite(topic: string) {
    const add = !active?.favoriteTopics?.includes(topic);
    updateTopic('favoriteTopics', topic, add);
    if (add && connected && !requiresManualSubscription(topic) && !subscriptions.includes(topic) && !pending.includes(topic)) {
      void toggleSubscription(topic);
    }
  }

  async function publishMessage(topic: string, message: string, qos: 0 | 1 | 2) {
    if (!isValidPublishTopic(topic)) throw new Error('Invalid MQTT publish topic');
    if (!subscriptions.some(filter => matchesTopicFilter(filter, topic))) {
      await changeSubscription(topic, true, qos);
    }
    await publish(topic, message, qos);
  }

  return {
    ...mqtt, active, live, connected, select, reset, saveBroker, deleteBroker, favorite,
    pending, toggleSubscription, applyTemplate, workspaceKey, publishMessage,
  };
}

export type BrokerSession = ReturnType<typeof useBrokerSession>;
