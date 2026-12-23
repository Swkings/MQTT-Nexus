import type { BrokerConfig } from '../types';
import { parseHost, protocols } from './brokerForm';
import { brokerUrl, parseBrokers } from './config';
import { isValidTopicFilter } from './topics';

const fields = new Set<string>([
  'id', 'name', 'showInSidebar', 'url', 'protocol', 'host', 'port', 'path',
  'clientId', 'username', 'password', 'topics', 'subscriptions', 'favoriteTopics',
] satisfies (keyof BrokerConfig)[]);

// The strict importer deliberately reports a generic error. Only diagnose fields on failure.
function explainInvalidBroker(value: Record<string, unknown>): string {
  if (value.showInSidebar !== undefined && typeof value.showInSidebar !== 'boolean') {
    return '"showInSidebar" must be true or false.';
  }
  for (const key of ['topics', 'subscriptions', 'favoriteTopics']) {
    const topics = value[key];
    if (topics === undefined) continue;
    if (!Array.isArray(topics)) return `"${key}" must be an array of MQTT topic filters.`;
    const index = topics.findIndex(topic => typeof topic !== 'string' || !isValidTopicFilter(topic));
    if (index !== -1) return `"${key}" item ${index + 1} must be a valid MQTT topic filter.`;
  }
  if (value.url !== undefined) return 'Invalid "url". Use an mqtt, mqtts, ws or wss URL.';
  const { protocol, host, port, path } = value;
  if (typeof protocol !== 'string' || !Object.hasOwn(protocols, protocol)) {
    return '"protocol" must be mqtt, mqtts, ws or wss.';
  }
  if (typeof host !== 'string' || !parseHost(host)) return '"host" must be a hostname or IP address.';
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    return '"port" must be an integer from 1 to 65535.';
  }
  if (typeof path !== 'string' || path.includes('#')) return '"path" must be a string without a URL fragment (#).';
  return 'Invalid broker settings.';
}

export function parseBrokerConfig(text: string): { brokers: BrokerConfig[] } | { error: string } {
  let values: unknown;
  try {
    values = JSON.parse(text);
  } catch (error) {
    // JSON.parse messages can include snippets containing credentials. Only extract the line.
    const line = error instanceof SyntaxError && /\bline (\d+) column \d+\)?$/i.exec(error.message);
    return { error: `Invalid JSON${line ? ` on line ${line[1]}` : ''}. Check quotes, commas and brackets.` };
  }
  if (!Array.isArray(values)) return { error: 'Expected a JSON array of brokers.' };

  const brokers: BrokerConfig[] = [];
  const ids = new Set<string>();
  for (const [index, value] of values.entries()) {
    const fail = (issue: string) => ({ error: `Broker ${index + 1}: ${issue}` });
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Expected a JSON object.');
    const unknown = Object.keys(value).find(key => !fields.has(key));
    if (unknown !== undefined) return fail(`Unknown field ${JSON.stringify(unknown)}.`);
    for (const key of ['id', 'name']) {
      if (typeof value[key] !== 'string' || !value[key].trim()) return fail(`"${key}" must be a non-empty string.`);
    }
    for (const key of ['clientId', 'username', 'password', 'url']) {
      if (value[key] !== undefined && typeof value[key] !== 'string') return fail(`"${key}" must be a string.`);
    }
    if (ids.has(value.id)) return fail('Duplicate "id". Each broker must have a unique id.');
    ids.add(value.id);
    if (value.url !== undefined && ['protocol', 'host', 'port', 'path'].some(key => key in value)) {
      return fail('Use either "url" or separate "protocol", "host", "port" and "path" fields.');
    }
    try {
      brokers.push(parseBrokers([value])[0]);
    } catch {
      return fail(explainInvalidBroker(value));
    }
  }
  return { brokers };
}

export function brokerSessionChanges(active: BrokerConfig, updated: BrokerConfig) {
  const sameEndpoint = brokerUrl(active) === brokerUrl(updated);
  const before = new Set(active.subscriptions);
  const after = updated.subscriptions ?? [];
  // The order in the broker editor can differ from the order of MQTT acknowledgements.
  const subscriptionsChanged = before.size !== after.length || after.some(topic => !before.has(topic));
  const reconnect = !sameEndpoint || subscriptionsChanged || updated.clientId !== active.clientId
    || updated.username !== active.username || updated.password !== active.password;
  return { sameEndpoint, subscriptionsChanged, reconnect };
}

export function requiresSessionReset(active: BrokerConfig | undefined, next: BrokerConfig[]): boolean {
  if (!active) return false;
  const updated = next.find(broker => broker.id === active.id);
  return !updated || brokerSessionChanges(active, updated).reconnect;
}
