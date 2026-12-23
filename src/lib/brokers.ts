import type { BrokerConfig } from '../types';
import { brokerUrl } from './config';

export function isSidebarBroker(broker: BrokerConfig): boolean {
  return broker.showInSidebar !== false;
}

export function matchesBroker(broker: BrokerConfig, search: string): boolean {
  const term = search.trim().toLowerCase();
  return !term || broker.name.toLowerCase().includes(term) || brokerUrl(broker).toLowerCase().includes(term);
}

export function setSidebarVisibility(
  brokers: BrokerConfig[], ids: ReadonlySet<string>, visible: boolean,
): BrokerConfig[] {
  let changed = false;
  const updated = brokers.map(broker => {
    if (!ids.has(broker.id) || isSidebarBroker(broker) === visible) return broker;
    changed = true;
    return { ...broker, showInSidebar: visible };
  });
  return changed ? updated : brokers;
}
