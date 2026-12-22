import { useCallback, useEffect, useState } from 'react';
import type { Pane, View } from '../components/Toolbar';

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

export function usePanes(view: View, hasBroker: boolean) {
  const wide = useMedia('(min-width: 760px)');
  const split = useMedia(view === 'publish' ? '(min-width: 1320px)' : '(min-width: 1040px)');
  const [brokers, setBrokers] = useState(true);
  const [topics, setTopics] = useState<boolean>();
  const [drawer, setDrawer] = useState<Pane | null>(null);
  const closeDrawer = useCallback(() => setDrawer(null), []);

  useEffect(() => setDrawer(null), [wide, split, view]);
  useEffect(() => {
    if (!drawer) return;
    const trigger = document.querySelector<HTMLElement>(`[aria-controls="${drawer}"]`);
    document.querySelector<HTMLElement>(`#${drawer} input[type="search"]`)?.focus();
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setDrawer(null);
        trigger?.focus();
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [drawer]);

  function toggle(pane: Pane) {
    if (pane === 'brokers' && wide) {
      setBrokers(!brokers);
      setDrawer(null);
    } else if (pane === 'topics' && split) {
      setTopics(!(topics ?? hasBroker));
      setDrawer(null);
    } else {
      setDrawer(drawer === pane ? null : pane);
    }
  }

  return {
    drawer, toggle, closeDrawer,
    showBrokers: wide ? brokers : drawer === 'brokers',
    showTopics: split ? topics ?? hasBroker : drawer === 'topics',
  };
}
