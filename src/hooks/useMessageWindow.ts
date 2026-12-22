import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_HISTORY } from '../../electron/messageLog';
import { messageStorage } from '../lib/messageStorage';
import { emptyWindow, mergePage } from './mqttMessages';

export function useMessageWindow(connected: boolean) {
  const [topic, setViewTopic] = useState<string | null | undefined>(null);
  const [limit, setLimit] = useState(20);
  const [history, setHistory] = useState(emptyWindow);
  const [error, setError] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const request = useRef(0);
  const cursor = useRef({ after: 0, revision: -1 });

  const clearMessages = useCallback(() => {
    request.current++;
    cursor.current = { after: 0, revision: -1 };
    setHistory(emptyWindow());
    void messageStorage.clear().catch(reason => setError(String(reason)));
    setGeneration(value => value + 1);
  }, []);

  const startReading = useCallback(() => {
    setGeneration(value => value + 1);
  }, []);

  useEffect(() => {
    if (!generation) return;
    // While browsing disk history MQTT continues recording, but live payloads stay in storage.
    if (topic === undefined) {
      setHistory(prev => ({ ...prev, messages: [], rows: [] }));
      return;
    }
    const selected = topic;
    const id = ++request.current;
    let timer: ReturnType<typeof setTimeout>;
    let refresh = true;
    setHistory(prev => ({ ...prev, messages: [], rows: [] }));

    // At most one read at a time. A quiet connection returns just a cursor, never the full history.
    async function read() {
      try {
        const page = await messageStorage.read({ topic: selected, limit, ...cursor.current, refresh });
        if (id !== request.current) return;
        refresh = false;
        cursor.current = { after: page.cursor, revision: page.revision };
        if (page.reset || page.counts.length || page.rows.length) {
          setHistory(prev => mergePage(prev, page, limit, selected));
        }
        setError(undefined);
      } catch (reason) {
        if (id !== request.current) return;
        setError('Could not read message history. ' + String(reason));
      }
      // Disconnected sessions only need to observe occasional retention changes.
      const interval = connected ? (document.hidden ? 1000 : 250) : 30_000;
      timer = setTimeout(read, interval);
    }
    void read();
    return () => {
      request.current++;
      clearTimeout(timer);
    };
  }, [generation, topic, limit, connected]);

  return {
    messages: history.messages,
    messageCounts: history.messageCounts,
    topicNames: history.topicNames,
    messageLimit: limit,
    setMessageLimit: (value: number) => {
      if (Number.isFinite(value)) setLimit(Math.min(MAX_HISTORY, Math.max(1, Math.trunc(value))));
    },
    startReading, clearMessages, setViewTopic, storageError: error,
  };
}
