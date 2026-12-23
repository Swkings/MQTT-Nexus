import { validTopicString, isValidPublishTopic } from '../../shared/topic';
import type { BrokerConfig, SavedTopicTemplate } from '../types';

export { isValidPublishTopic };

export function isValidTopicFilter(filter: string) {
  return validTopicString(filter) && filter.split('/').every((part, index, parts) =>
    part === '+' || (part === '#' && index === parts.length - 1) || !/[+#]/.test(part)
  );
}

// Root wildcards remain editable and selectable, but never activate on CONNACK or a star.
export function requiresManualSubscription(filter: string) {
  return filter === '#' || filter === '/#';
}

export function subscriptionPlan(saved: string[] = []) {
  const automatic: string[] = [];
  const manual: string[] = [];
  const invalid: string[] = [];
  for (const filter of new Set(saved)) {
    if (!isValidTopicFilter(filter)) invalid.push(filter);
    else if (requiresManualSubscription(filter)) manual.push(filter);
    else automatic.push(filter);
  }
  return { automatic, manual, invalid };
}

// Older brokers only have subscriptions. A picked topic can stay visible while unchecked.
export function brokerTopics(broker?: Pick<BrokerConfig, 'topics' | 'subscriptions'> | null) {
  return [...new Set([...(broker?.topics ?? []), ...(broker?.subscriptions ?? [])])];
}

// The old quick-save form asked only for a name, silently keeping the broker's root
// wildcard. Offer a path entered there separately, without rewriting the saved filters.
export function hasTopicPathAlias({ alias, topics }: SavedTopicTemplate) {
  return topics.length > 0 && topics.every(requiresManualSubscription)
    && alias.includes('/') && !requiresManualSubscription(alias) && isValidTopicFilter(alias);
}

export function matchesTopicFilter(filter: string, topic: string) {
  return matchesLevels(filter.split('/'), topic.split('/'));
}

function matchesLevels(levels: string[], parts: string[]) {
  if (parts[0].startsWith('$') && (levels[0] === '#' || levels[0] === '+')) return false;

  for (const [index, level] of levels.entries()) {
    if (level === '#') return index === levels.length - 1;
    if (index === parts.length || (level !== '+' && level !== parts[index])) return false;
  }
  return levels.length === parts.length;
}

// Exact subscriptions are selectable before their first message. Wildcards only
// uncover concrete names in the live index, which also retains unsubscribed rows.
export function subscribedTopics(source: string[] | Record<string, number>, subscriptions: string[]) {
  const names = new Set<string>();
  const wildcards: string[][] = [];
  for (const filter of subscriptions) {
    if (!isValidTopicFilter(filter)) continue;
    if (/[+#]/.test(filter)) wildcards.push(filter.split('/'));
    else names.add(filter);
  }
  if (!wildcards.length) return names;

  for (const topic of Array.isArray(source) ? source : Object.keys(source)) {
    if (names.has(topic) || !isValidPublishTopic(topic)) continue;
    const parts = topic.split('/');
    if (wildcards.some(levels => matchesLevels(levels, parts))) names.add(topic);
  }
  return names;
}

export interface TopicNode {
  name: string;
  path: string;
  children: Map<string, TopicNode>;
  messages?: number;
  topics: number;
}

// A topic can be both a message destination and a parent (e.g. a and a/b).
// Accept a name index for live views, or a count snapshot for a standalone tree.
export function buildTopicTree(source: string[] | Record<string, number>, query = '') {
  const roots = new Map<string, TopicNode>();
  const branches = new Set<string>();
  const search = query.trim().toLowerCase();
  const names = Array.isArray(source) ? source : Object.keys(source);
  for (const topic of names) {
    if (search && !topic.toLowerCase().includes(search)) continue;
    const levels = topic.split('/');
    // Keep an unusually deep suffix selectable without unbounded nesting in the renderer.
    if (levels.length > 64) levels.push(levels.splice(63).join('/'));
    let siblings = roots;
    let path = '';
    for (const [index, name] of levels.entries()) {
      path = index ? `${path}/${name}` : name;
      let node = siblings.get(name);
      if (!node) {
        node = { name, path, children: new Map(), topics: 0 };
        siblings.set(name, node);
      }
      node.topics++;
      if (index < levels.length - 1) branches.add(path);
      else if (!Array.isArray(source)) node.messages = source[topic];
      siblings = node.children;
    }
  }

  // Sort each sibling group once. Preorder ranges let a collapse skip an
  // entire subtree without rebuilding the hierarchy or sorting it again.
  const rows: TopicRow[] = [];
  function visit(nodes: Map<string, TopicNode>, depth: number) {
    const sorted = Array.from(nodes.values()).sort((a, b) => a.name.localeCompare(b.name));
    for (const node of sorted) {
      const row = { name: node.name, path: node.path, topics: node.topics, depth, end: 0 };
      rows.push(row);
      if (node.children.size) visit(node.children, depth + 1);
      row.end = rows.length;
    }
  }
  visit(roots, 0);
  return { roots, branches, rows, total: names.length };
}

export interface TopicRow {
  name: string;
  path: string;
  topics: number;
  depth: number;
  end: number;
}

function filterTopicRows(rows: TopicRow[], term: string) {
  const visible: TopicRow[] = [];
  const ancestors: TopicRow[] = [];
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    if (!row.path.toLowerCase().includes(term)) {
      if (row.end > i + 1) ancestors[row.depth] = { ...row, topics: 0 };
      i++;
      continue;
    }
    // A matching path implies every descendant also matches. Only emit the
    // ancestors of matching subtrees, and count the topics they contain.
    for (let depth = 0; depth < row.depth; depth++) {
      const parent = ancestors[depth];
      if (!parent.topics) visible.push(parent);
      parent.topics += row.topics;
    }
    while (i < row.end) visible.push(rows[i++]);
  }
  return visible;
}

export function visibleTopicRows(rows: TopicRow[], collapsed: Set<string>, query = '') {
  const term = query.trim().toLowerCase();
  if (term) return filterTopicRows(rows, term);
  if (!collapsed.size) return rows;
  const visible: TopicRow[] = [];
  for (let i = 0; i < rows.length;) {
    const row = rows[i];
    visible.push(row);
    i = collapsed.has(row.path) ? row.end : i + 1;
  }
  return visible;
}

export const TOPIC_ROW_HEIGHT = 36;

// Include a few rows outside the viewport for wheel scrolling and Tab navigation.
export function topicWindow(total: number, scrollTop: number, height: number) {
  const top = Math.max(0, Math.min(scrollTop, total * TOPIC_ROW_HEIGHT - height));
  return {
    start: Math.max(0, Math.floor(top / TOPIC_ROW_HEIGHT) - 5),
    end: Math.min(total, Math.ceil((top + height) / TOPIC_ROW_HEIGHT) + 5),
  };
}

export function scrollToTopic(index: number, scrollTop: number, height: number) {
  const top = index * TOPIC_ROW_HEIGHT;
  return Math.min(top, Math.max(scrollTop, top + TOPIC_ROW_HEIGHT - height));
}

export function publishTopics(names: string[], favorites: string[], subscriptions: string[]) {
  const options = new Set(names);
  for (const topic of favorites) options.add(topic);
  for (const topic of subscriptions) options.add(topic);
  return Array.from(options).filter(isValidPublishTopic).sort();
}
