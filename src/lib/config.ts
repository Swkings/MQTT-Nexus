import { createClientId, parseHost, protocols } from './brokerForm';
import { desktop } from './desktop';
import { isValidTopicFilter } from './topics';
import type { ThemeConfig } from './theme';
import type { BrokerConfig, SavedHost, SavedCredential, SavedTopicTemplate } from '../types';

export interface AppConfig {
  brokers: BrokerConfig[];
  savedHosts: SavedHost[];
  savedCredentials: SavedCredential[];
  savedTopicTemplates: SavedTopicTemplate[];
  theme: ThemeConfig;
}

export function brokerUrl(broker: BrokerConfig) {
  const { protocol, host, port, path } = broker;
  return `${protocol}://${host}:${port}${protocol.startsWith('ws') ? path : ''}`;
}

export function defaultBroker(favoriteTopics: string[]): BrokerConfig {
  return {
    id: 'default', name: 'EMQX Public', protocol: 'ws', host: 'broker.emqx.io', port: 8083,
    path: '/mqtt', clientId: createClientId(), subscriptions: [], favoriteTopics,
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function invalid(): never {
  throw new Error('Invalid MQTT Nexus configuration. Check the file format and connection settings.');
}

function string(value: unknown) {
  return typeof value === 'string' ? value : invalid();
}

function optional(value: unknown) {
  return value === undefined ? undefined : string(value);
}

// Only local storage supplies this callback. Imports must validate the entire file before replacement.
type Recovery = () => void;

function list<T extends { id: string }>(
  value: unknown, parse: (item: Record<string, unknown>) => T, recover?: Recovery,
): T[] {
  if (!Array.isArray(value)) return invalid();
  const items: T[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    try {
      if (!record(raw)) invalid();
      const item = parse(raw);
      if (!item.id || ids.has(item.id)) invalid();
      ids.add(item.id);
      items.push(item);
    } catch (error) {
      if (!recover) throw error;
      recover();
    }
  }
  return items;
}

export function topicList(value: unknown, recover?: Recovery): string[] {
  if (!Array.isArray(value)) {
    if (!recover) invalid();
    recover();
    return [];
  }
  const topics = new Set<string>();
  for (const item of value) {
    // Keep old string filters editable. The session skips malformed filters at subscribe time.
    if (typeof item === 'string' && (recover || isValidTopicFilter(item))) topics.add(item);
    else if (recover) recover();
    else invalid();
  }
  return [...topics];
}

function parseBroker(value: Record<string, unknown>, legacyFavorites: string[], recover?: Recovery): BrokerConfig {
  // Prefer explicit fields so a stale 'url' never overrides edits.
  let { protocol, host, port, path, username, password } = value;
  const legacy = !host && typeof value.url === 'string';
  if (legacy) {
    const url = new URL(string(value.url));
    protocol = url.protocol.slice(0, -1);
    host = url.hostname;
    port = Number(url.port) || ({ ws: 80, wss: 443, mqtt: 1883, mqtts: 8883 })[string(protocol)];
    path = (url.pathname || '/') + url.search;
    username ??= decodeURIComponent(url.username) || undefined;
    password ??= decodeURIComponent(url.password) || undefined;
  }
  if (typeof protocol !== 'string' || !Object.hasOwn(protocols, protocol)) return invalid();
  if (recover) {
    if (typeof port === 'string' && /^\d+$/.test(port)) port = Number(port);
    path ??= protocols[protocol as keyof typeof protocols].path;
  }
  const address = parseHost(string(host));
  if (!address || typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return invalid();
  if (typeof path !== 'string' || path.includes('#')) return invalid();
  const broker: BrokerConfig = {
    id: string(value.id), name: string(value.name), protocol, host: address, port,
    path: path.startsWith('/') ? path : '/' + path,
    clientId: optional(value.clientId) || createClientId(),
    username: optional(username), password: optional(password),
    subscriptions: topicList(value.subscriptions === undefined ? [] : value.subscriptions, recover),
    favoriteTopics: topicList(value.favoriteTopics === undefined ? legacyFavorites : value.favoriteTopics, recover),
  };
  if (value.topics !== undefined) broker.topics = topicList(value.topics, recover);
  if (typeof value.showInSidebar === 'boolean') broker.showInSidebar = value.showInSidebar;
  else if (value.showInSidebar !== undefined) {
    if (!recover) invalid();
    recover();
  }
  return broker;
}

export function parseBrokers(value: unknown, legacyFavorites: string[] = [], recover?: Recovery) {
  return list(value, item => parseBroker(item, legacyFavorites, recover), recover);
}

export const parseHosts = (value: unknown, recover?: Recovery) => list(value, item => ({
  id: string(item.id), alias: string(item.alias), host: string(item.host),
}), recover);

export const parseCredentials = (value: unknown, recover?: Recovery): SavedCredential[] => list(value, item => ({
  id: string(item.id), alias: string(item.alias),
  username: optional(item.username), password: optional(item.password),
}), recover);

export const parseTemplates = (value: unknown, recover?: Recovery) => list(value, item => ({
  id: string(item.id), alias: string(item.alias), topics: topicList(item.topics, recover),
}), recover);

export function parseTheme(value: unknown): ThemeConfig {
  if (!record(value) || (value.mode !== 'light' && value.mode !== 'dark')
    || (value.overlay !== 'transparent' && value.overlay !== 'opaque')) return invalid();
  return { mode: value.mode, overlay: value.overlay };
}

export function parseBackup(value: unknown): AppConfig {
  if (!record(value) || value.format !== 'mqtt-nexus-config' || value.version !== 1 || !record(value.data)) {
    return invalid();
  }
  const { brokers, savedHosts, savedCredentials, savedTopicTemplates, theme } = value.data;
  return {
    brokers: parseBrokers(brokers),
    savedHosts: parseHosts(savedHosts),
    savedCredentials: parseCredentials(savedCredentials),
    savedTopicTemplates: parseTemplates(savedTopicTemplates),
    theme: parseTheme(theme),
  };
}

export async function downloadBackup(data: AppConfig) {
  const exportedAt = new Date().toISOString();
  const backup = { format: 'mqtt-nexus-config', version: 1, exportedAt, data };
  const text = JSON.stringify(backup, null, 2);
  if (desktop) return desktop.exportConfig(text);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `mqtt-nexus-config-${exportedAt.slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
