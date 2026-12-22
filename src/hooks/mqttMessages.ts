import { LiveWindowLimit, type LogPage, type LogRow } from '../../electron/messageLog';

export interface MqttMessage {
  id: string;
  topic: string;
  payload: string;
  qos: number;
  timestamp: number;
  encoding?: 'base64';
  previousPayload?: string;
}

export interface MessageWindow {
  rows: LogRow[];
  messages: MqttMessage[];
  messageCounts: Record<string, number>;
  topicNames: string[];
}

export function emptyWindow(): MessageWindow {
  return { rows: [], messages: [], messageCounts: Object.create(null), topicNames: [] };
}

// Keep only what the active panel can display. Never keep a chain of evicted payloads for diffs.
export function mergePage(previous: MessageWindow, page: LogPage, limit: number, topic: string | null) {
  const current = page.reset ? emptyWindow() : previous;
  let { messageCounts, topicNames } = current;
  if (page.counts.length) {
    messageCounts = Object.assign(Object.create(null), current.messageCounts);
    let changed = false;
    for (const [key, count] of page.counts) {
      if (messageCounts[key] === undefined) changed = true;
      messageCounts[key] = count;
    }
    if (changed) {
      const sameTopics = page.reset && previous.topicNames.length === page.counts.length
        && previous.topicNames.every(name => messageCounts[name] !== undefined);
      topicNames = sameTopics ? previous.topicNames : Object.keys(messageCounts);
    }
  }
  if (!page.rows.length && !page.replaceRows) return { ...current, messageCounts, topicNames };

  const rows: LogRow[] = [];
  const window = new LiveWindowLimit(topic, limit);
  for (const row of page.replaceRows ? page.rows : page.rows.concat(current.rows)) {
    if (window.take(row.topic, row.bytes)) rows.push(row);
    if (window.full) break;
  }
  const prior = new Map<string, string>();
  const messages = new Array<MqttMessage>(rows.length);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const previousPayload = prior.get(row.topic);
    messages[i] = previousPayload === undefined ? row : { ...row, previousPayload };
    prior.set(row.topic, row.payload);
  }
  return { rows, messages, messageCounts, topicNames };
}
