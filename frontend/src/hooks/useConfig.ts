import { useCallback, useEffect, useRef, useState } from 'react';
import { useConfirm } from '../contexts/ConfirmContext';
import {
  defaultBroker, downloadBackup, parseBackup, parseBrokers, parseCredentials,
  parseHosts, parseTemplates, parseTheme, topicList,
} from '../lib/config';
import { isValidTopicFilter } from '../lib/topics';
import { desktop } from '../lib/desktop';

export type Notice = { type: 'error' | 'success'; message: string };
export type Notify = (notice: Notice) => void;

function loadSetting(key: string) {
  return desktop ? desktop.getPreference(key) : localStorage.getItem(key);
}

async function saveSettings(changes: Record<string, unknown>) {
  const values = Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, JSON.stringify(value)]));
  if (desktop) return desktop.setPreferences(values);
  for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
}

function useSetting<T>(
  key: string, parse: (raw: unknown, recover: () => void) => T, fallback: () => T, notify: Notify,
) {
  const confirm = useConfirm();
  const [initial] = useState(() => {
    try {
      const raw = loadSetting(key);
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

  const persist = useCallback(async (next: T) => {
    if (protectOriginal.current && !await confirm(
      'Replace original data?', `Some entries in ${key} could not be loaded. Saving will discard those entries.`, 'Replace',
    )) return false;
    await saveSettings({ [key]: next });
    protectOriginal.current = false;
    return true;
  }, [key, confirm]);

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
    void persist(value).then(saved => {
      if (!saved) {
        notify({ type: 'error', message: `Changes to ${key} apply to this session only. The original data is still saved.` });
      }
    }).catch(() => {
      notify({ type: 'error', message: `Could not save ${key} to local storage.` });
    });
  }, [key, value, initial, notify, persist]);

  // The import was confirmed and saved as a batch. Skip the per-setting effect.
  function applySaved(next: T) {
    previous.current = next;
    protectOriginal.current = false;
    setValue(next);
  }

  // A configuration editor must keep its draft open if the write fails.
  async function replace(next: T) {
    if (!await persist(next)) return false;
    applySaved(next);
    return true;
  }
  return [value, setValue, applySaved, replace] as const;
}

function legacyFavorites() {
  try {
    // This legacy key remains untouched, even if it contains unsupported entries.
    return topicList(JSON.parse(loadSetting('mqtt_favorite_topics') ?? '[]'), () => {});
  } catch {
    return [];
  }
}

export function useConfig(notify: Notify) {
  const confirm = useConfirm();
  const [brokers, setBrokers, importBrokers, replaceBrokers] = useSetting(
    'mqtt_brokers', (raw, recover) => parseBrokers(raw, legacyFavorites(), recover),
    () => [defaultBroker(legacyFavorites())], notify,
  );
  const [savedHosts, setSavedHosts, importHosts] = useSetting('mqtt_saved_hosts', parseHosts, () => [], notify);
  const [savedCredentials, setSavedCredentials, importCredentials] = useSetting(
    'mqtt_saved_credentials', parseCredentials, () => [], notify,
  );
  const [savedTopicTemplates, setSavedTopicTemplates, importTemplates] = useSetting(
    'mqtt_saved_topic_templates', parseTemplates, () => [], notify,
  );
  const [theme, setTheme, importTheme] = useSetting(
    'mqtt_nexus_theme', parseTheme, () => ({ mode: 'dark', overlay: 'opaque' } as const), notify,
  );

  async function exportConfig() {
    try {
      if (!await downloadBackup({ brokers, savedHosts, savedCredentials, savedTopicTemplates, theme })) return;
    } catch (error) {
      notify({ type: 'error', message: `Could not export configuration. ${String(error)}` });
      return;
    }
    const invalid = (topics: string[] = []) => !topics.every(isValidTopicFilter);
    const needsRepair = brokers.some(broker =>
      invalid(broker.topics) || invalid(broker.subscriptions) || invalid(broker.favoriteTopics)
    ) || savedTopicTemplates.some(template => invalid(template.topics));
    notify(needsRepair
      ? { type: 'error', message: 'Exported with credentials. Fix invalid topic filters before importing this file.' }
      : { type: 'success', message: 'Configuration exported. The file includes saved credentials.' });
  }

  async function importConfig(file: File, onReplace: () => void) {
    let data;
    try {
      data = parseBackup(JSON.parse(await file.text()));
    } catch {
      notify({ type: 'error', message: 'Invalid configuration. Check the file format and connection settings.' });
      return;
    }
    if (!await confirm(
      'Import configuration', 'Replace all settings and saved credentials with this file? The current connection will close.', 'Replace',
    )) return;
    try {
      await saveSettings({
        mqtt_brokers: data.brokers,
        mqtt_saved_hosts: data.savedHosts,
        mqtt_saved_credentials: data.savedCredentials,
        mqtt_saved_topic_templates: data.savedTopicTemplates,
        mqtt_nexus_theme: data.theme,
      });
    } catch {
      notify({ type: 'error', message: 'Could not save the imported configuration to local storage.' });
      return;
    }
    onReplace();
    importBrokers(data.brokers);
    importHosts(data.savedHosts);
    importCredentials(data.savedCredentials);
    importTemplates(data.savedTopicTemplates);
    importTheme(data.theme);
    notify({ type: 'success', message: 'Configuration imported.' });
  }

  return {
    brokers, setBrokers, replaceBrokers, savedHosts, setSavedHosts, savedCredentials, setSavedCredentials,
    savedTopicTemplates, setSavedTopicTemplates, theme, setTheme, exportConfig, importConfig,
  };
}
