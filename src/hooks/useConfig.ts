import { useEffect, useRef, useState } from 'react';
import {
  defaultBroker, downloadBackup, parseBackup, parseBrokers, parseCredentials,
  parseHosts, parseTemplates, parseTheme, topicList,
} from '../lib/config';
import { isValidTopicFilter } from '../lib/topics';

export type Notice = { type: 'error' | 'success'; message: string };
export type Notify = (notice: Notice) => void;

function useSetting<T>(
  key: string, parse: (raw: unknown, recover: () => void) => T, fallback: () => T, notify: Notify,
) {
  const [initial] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      let incomplete = false;
      const value = raw === null ? fallback() : parse(JSON.parse(raw), () => { incomplete = true; });
      return { value, incomplete, missing: raw === null };
    } catch {
      return { value: fallback(), incomplete: true, missing: false };
    }
  });
  const [value, setValue] = useState(initial.value);
  const previous = useRef<T>(undefined);
  const protectOriginal = useRef(initial.incomplete);

  useEffect(() => {
    if (value === previous.current) return;
    const first = previous.current === undefined;
    previous.current = value;
    if (first && !initial.missing) {
      if (initial.incomplete) {
        notify({ type: 'error', message: `Some entries in ${key} could not be loaded. The original data is still saved.` });
      }
      return;
    }
    try {
      if (protectOriginal.current && !window.confirm(
        `Some entries in ${key} could not be loaded. Saving will discard those entries. Replace the original data?`,
      )) {
        notify({ type: 'error', message: `Changes to ${key} apply to this session only. The original data is still saved.` });
        return;
      }
      localStorage.setItem(key, JSON.stringify(value));
      protectOriginal.current = false;
    } catch {
      notify({ type: 'error', message: `Could not save ${key} to local storage.` });
    }
  }, [key, value, initial, notify]);
  return [value, setValue] as const;
}

function legacyFavorites() {
  try {
    // This legacy key remains untouched, even if it contains unsupported entries.
    return topicList(JSON.parse(localStorage.getItem('mqtt_favorite_topics') ?? '[]'), () => {});
  } catch {
    return [];
  }
}

export function useConfig(notify: Notify) {
  const [brokers, setBrokers] = useSetting(
    'mqtt_brokers', (raw, recover) => parseBrokers(raw, legacyFavorites(), recover),
    () => [defaultBroker(legacyFavorites())], notify,
  );
  const [savedHosts, setSavedHosts] = useSetting('mqtt_saved_hosts', parseHosts, () => [], notify);
  const [savedCredentials, setSavedCredentials] = useSetting('mqtt_saved_credentials', parseCredentials, () => [], notify);
  const [savedTopicTemplates, setSavedTopicTemplates] = useSetting('mqtt_saved_topic_templates', parseTemplates, () => [], notify);
  const [theme, setTheme] = useSetting('mqtt_nexus_theme', parseTheme, () => ({ mode: 'dark', overlay: 'opaque' } as const), notify);

  function exportConfig() {
    downloadBackup({ brokers, savedHosts, savedCredentials, savedTopicTemplates, theme });
    const invalid = (topics: string[] = []) => !topics.every(isValidTopicFilter);
    const needsRepair = brokers.some(broker => invalid(broker.subscriptions) || invalid(broker.favoriteTopics))
      || savedTopicTemplates.some(template => invalid(template.topics));
    notify(needsRepair
      ? { type: 'error', message: 'Exported with credentials. Fix invalid topic filters before importing this file.' }
      : { type: 'success', message: 'Configuration exported. The file includes saved credentials.' });
  }

  async function importConfig(file: File, onReplace: () => void) {
    try {
      const data = parseBackup(JSON.parse(await file.text()));
      if (!window.confirm('Replace all settings and saved credentials with this file? The current connection will close.')) return;
      onReplace();
      setBrokers(data.brokers);
      setSavedHosts(data.savedHosts);
      setSavedCredentials(data.savedCredentials);
      setSavedTopicTemplates(data.savedTopicTemplates);
      setTheme(data.theme);
      notify({ type: 'success', message: 'Configuration imported.' });
    } catch {
      notify({ type: 'error', message: 'Invalid configuration. Check the file format and connection settings.' });
    }
  }

  return {
    brokers, setBrokers, savedHosts, setSavedHosts, savedCredentials, setSavedCredentials,
    savedTopicTemplates, setSavedTopicTemplates, theme, setTheme, exportConfig, importConfig,
  };
}
