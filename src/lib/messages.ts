import { diffArrays } from 'diff';
import type { MqttMessage } from '../hooks/useMqtt';

export function parsePayload(raw: string) {
  try {
    const value: unknown = JSON.parse(raw);
    return { kind: 'JSON', raw, value } as const;
  } catch {
    const text = raw.trim();
    const kind = /^(?:<!doctype\s+html|<html\b)/i.test(text)
      ? 'HTML'
      : text.startsWith('<') && text.endsWith('>') ? 'XML' : 'Text';
    return { kind, raw, value: undefined } as const;
  }
}

export type Payload = ReturnType<typeof parsePayload>;

export interface Field {
  path: string;
  keys: string[];
  value: unknown;
}

export interface PayloadLine {
  text: string;
  field?: Field;
}

function childPath(prefix: string, key: string, array: boolean) {
  if (array) return `${prefix}[${key}]`;
  if (!key || /[.\[\]"\\\s]/.test(key)) return `${prefix}[${JSON.stringify(key)}]`;
  return prefix ? `${prefix}.${key}` : key;
}

export function readField(value: unknown, keys: string[]): unknown {
  for (const key of keys) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

// Build the text and field metadata together so copy, filter and chart always
// refer to the same source value, even for arrays and keys containing dots.
export function formatPayload(payload: Payload, selection: Field[] = [], canonical = false): PayloadLine[] {
  if (payload.kind !== 'JSON') return payload.raw.split('\n').map(text => ({ text }));

  const lines: PayloadLine[] = [];
  const selected = new Map(selection.map(field => [field.path, field.keys]));
  const root = selected.size
    ? Object.fromEntries(Array.from(selected, ([path, keys]) => [path, readField(payload.value, keys)])
        .filter(([, value]) => value !== undefined))
    : payload.value;

  function visit(value: unknown, depth: number, comma: string, field?: Field, label = '') {
    const indent = '  '.repeat(depth);
    const prefix = indent + label;
    const array = Array.isArray(value);
    const entries = value && typeof value === 'object' ? Object.entries(value) : [];
    if (canonical && !array) entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    if (!entries.length || depth >= 100) {
      lines.push({ text: prefix + JSON.stringify(value) + comma, field });
      return;
    }

    lines.push({ text: prefix + (array ? '[' : '{'), field });
    entries.forEach(([key, child], index) => {
      const original = depth === 0 ? selected.get(key) : undefined;
      const keys = original ?? [...(field?.keys ?? []), key];
      const path = original ? key : childPath(field?.path ?? '', key, array);
      visit(child, depth + 1, index < entries.length - 1 ? ',' : '', { path, keys, value: child },
        array ? '' : JSON.stringify(key) + ': ');
    });
    lines.push({ text: indent + (array ? ']' : '}') + comma });
  }

  try {
    visit(root, 0, '');
    return lines;
  } catch {
    // A deeply nested payload can exceed the engine's JSON.stringify stack.
    return payload.raw.split('\n').map(text => ({ text }));
  }
}

export interface ComparisonRow {
  previous?: PayloadLine;
  latest?: PayloadLine;
  changed: boolean;
}

export function comparePayloads(previous: PayloadLine[], latest: PayloadLine[]): ComparisonRow[] {
  const changes = diffArrays(previous, latest, {
    comparator: (a, b) => a.text === b.text ||
      (!!a.field && !!b.field && a.text.replace(/,$/, '') === b.text.replace(/,$/, '')),
    timeout: 24,
  });
  const rows: ComparisonRow[] = [];
  let left = 0;
  let right = 0;
  // Pair removed lines with their replacements to keep split panes aligned.
  if (!changes) {
    return Array.from({ length: Math.max(previous.length, latest.length) }, (_, i) => ({
      previous: previous[i], latest: latest[i], changed: previous[i]?.text !== latest[i]?.text,
    }));
  }

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const removed = change.added ? 0 : change.count;
    let added = change.removed ? 0 : change.count;
    if (change.removed && changes[i + 1]?.added) {
      i++;
      added = changes[i].count;
    }
    for (let j = 0; j < Math.max(removed, added); j++) {
      rows.push({
        previous: j < removed ? previous[left++] : undefined,
        latest: j < added ? latest[right++] : undefined,
        changed: change.removed || change.added,
      });
    }
  }
  return rows;
}

export function formatTime(timestamp: number) {
  const date = new Date(timestamp);
  const pad = (v: number) => String(v).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return `${day} ${time}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

export function filterMessages(messages: MqttMessage[], search: string, oldestFirst: boolean) {
  const term = search.trim().toLowerCase();
  const matches = term ? messages.filter(message =>
    message.topic.toLowerCase().includes(term) ||
    message.payload.toLowerCase().includes(term) ||
    formatTime(message.timestamp).includes(term) ||
    String(message.timestamp).includes(term)
  ) : [...messages];
  const direction = oldestFirst ? 1 : -1;
  return matches.sort((a, b) => (a.timestamp - b.timestamp) * direction);
}
