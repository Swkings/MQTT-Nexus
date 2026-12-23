import { MQTTClientPrefix } from '../etc/config';
import { brokerTopics, isValidTopicFilter } from './topics';
import type { BrokerConfig, SavedCredential, SavedHost, SavedTopicTemplate } from '../types';

export const protocols = {
  mqtt: { label: 'mqtt:// (TCP)', port: '1883', path: '/' },
  mqtts: { label: 'mqtts:// (TLS)', port: '8883', path: '/' },
  ws: { label: 'ws:// (WebSocket)', port: '8083', path: '/mqtt' },
  wss: { label: 'wss:// (Secure WebSocket)', port: '8084', path: '/mqtt' },
};

export type Protocol = keyof typeof protocols;
export type LibraryKind = 'hosts' | 'credentials' | 'topics';
export type LibraryItem = SavedHost | SavedCredential | SavedTopicTemplate;

export interface LibraryDraft {
  id?: string;
  alias: string;
  host?: string;
  username?: string;
  password?: string;
  topics?: string;
}

export const createClientId = () => MQTTClientPrefix + Math.random().toString(16).slice(2, 10);

export function brokerDraft(broker: BrokerConfig | null | undefined, desktop: boolean) {
  const protocol = (broker?.protocol || (desktop ? 'mqtt' : 'ws')) as Protocol;
  const defaults = protocols[protocol];
  const subscriptions = new Set(broker?.subscriptions);
  return {
    name: broker?.name ?? '',
    protocol,
    host: broker?.host ?? 'broker.emqx.io',
    port: broker?.port?.toString() ?? defaults.port,
    path: broker?.path ?? defaults.path,
    clientId: broker?.clientId || createClientId(),
    username: broker?.username ?? '',
    password: broker?.password ?? '',
    topics: formatFilters(brokerTopics(broker)),
    inactiveTopics: (broker?.topics ?? []).filter(topic => !subscriptions.has(topic)),
  };
}

export type BrokerDraft = ReturnType<typeof brokerDraft>;

export function addBrokerTopics(draft: BrokerDraft, filters: string[]) {
  const current = new Set(parseFilters(draft.topics));
  const inactiveTopics = new Set(draft.inactiveTopics);
  for (const topic of filters) {
    if (!current.has(topic)) inactiveTopics.add(topic);
    current.add(topic);
  }
  return { topics: formatFilters([...current]), inactiveTopics: [...inactiveTopics] };
}

export function changeProtocol(draft: BrokerDraft, protocol: Protocol): BrokerDraft {
  const current = protocols[draft.protocol];
  const next = protocols[protocol];
  return {
    ...draft,
    protocol,
    port: draft.port === current.port ? next.port : draft.port,
    path: draft.path === current.path ? next.path : draft.path,
  };
}

const hostError = 'Enter a hostname or IP address without a protocol, port or path.';
const filterError = 'Use + for a whole topic level and # only as the final level.';

export function parseHost(value: string) {
  const host = value.trim();
  if (!host || /[\s\\/@?#]/.test(host)) return null;
  // Brackets keep IPv6 addresses distinct from the separate port in a broker URL.
  const address = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  try {
    new URL(`ws://${address}:1`);
    return address;
  } catch {
    return null;
  }
}

export function formatFilters(filters: string[]) {
  return filters.map(filter => filter.replace(/[\\,]/g, '\\$&')).join('\n');
}

export function parseFilters(value: string) {
  // Preserve commas in existing topics while accepting legacy comma-separated lists.
  const filters = new Set<string>();
  let topic = '';
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '\\' && (value[index + 1] === '\\' || value[index + 1] === ',')) {
      topic += value[++index];
    } else if (char === ',' || char === '\n' || char === '\r') {
      // MQTT treats every space as part of the filter. Skip only empty separators.
      if (topic) filters.add(topic);
      topic = '';
    } else {
      topic += char;
    }
  }
  if (topic) filters.add(topic);
  return [...filters];
}

type Result<T> = { value: T } | { field: string; error: string };

export function parseBroker(draft: BrokerDraft): Result<Omit<BrokerConfig, 'id'>> {
  const name = draft.name.trim();
  if (!name) return { field: 'name', error: 'Enter a connection name.' };
  const host = parseHost(draft.host);
  if (!host) return { field: 'host', error: hostError };
  const port = Number(draft.port);
  if (!/^\d+$/.test(draft.port) || port < 1 || port > 65535) {
    return { field: 'port', error: 'Enter a port from 1 to 65535.' };
  }
  const path = draft.protocol.startsWith('ws') ? draft.path.trim() : '/';
  if (path.includes('#')) return { field: 'path', error: 'Remove the URL fragment from the path.' };
  const topics = parseFilters(draft.topics);
  if (!topics.every(isValidTopicFilter)) return { field: 'topics', error: filterError };
  const inactive = new Set(draft.inactiveTopics);

  return {
    value: {
      name,
      protocol: draft.protocol,
      host,
      port,
      path: path.startsWith('/') ? path : '/' + path,
      clientId: draft.clientId.trim() || createClientId(),
      username: draft.username || undefined,
      password: draft.password || undefined,
      topics,
      subscriptions: topics.filter(topic => !inactive.has(topic)),
      url: undefined, // An edited legacy URL must not override the new endpoint.
    },
  };
}

export function parseLibraryItem(
  kind: LibraryKind,
  draft: LibraryDraft,
  items: LibraryItem[],
): Result<LibraryItem> {
  const topics = kind === 'topics' ? parseFilters(draft.topics ?? '') : [];
  if (kind === 'topics' && !topics.length) return { field: 'topics', error: 'Enter at least one topic filter.' };
  const alias = draft.alias.trim() || topics[0];
  if (!alias) return { field: 'alias', error: 'Enter a name for this library item.' };
  if (items.some(item => item.id !== draft.id && item.alias.toLowerCase() === alias.toLowerCase())) {
    return { field: 'alias', error: 'This name is already in use. Choose a different name.' };
  }

  const id = draft.id ?? Math.random().toString(36).slice(2, 11);
  if (kind === 'hosts') {
    const host = parseHost(draft.host ?? '');
    if (!host) return { field: 'host', error: hostError };
    return { value: { id, alias, host } };
  }
  if (kind === 'credentials') {
    const username = draft.username?.trim() ?? '';
    const password = draft.password ?? '';
    if (!username && !password) return { field: 'username', error: 'Enter a username or password.' };
    return { value: { id, alias, username, password } };
  }

  if (!topics.every(isValidTopicFilter)) return { field: 'topics', error: filterError };
  return { value: { id, alias, topics } };
}
