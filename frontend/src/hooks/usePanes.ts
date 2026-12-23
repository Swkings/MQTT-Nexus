import { useCallback, useEffect, useState } from 'react';
import type { Pane, View } from '../components/Toolbar';
import { paneWidths, type PaneWidths } from '../lib/paneWidths';

export function usePanes(view: View | 'brokers', hasBroker: boolean) {
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const [preferred, setPreferred] = useState<PaneWidths>({});
  const wide = viewport >= 760;
  const split = viewport >= (view === 'publish' ? 1320 : 1040);
  const [brokers, setBrokers] = useState(true);
  const [topics, setTopics] = useState<boolean>();
  const [drawer, setDrawer] = useState<Pane | null>(null);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const showBrokers = wide ? brokers : drawer === 'brokers';
  const showTopics = split ? topics ?? hasBroker : drawer === 'topics';
  const widths = paneWidths(viewport, preferred, wide && showBrokers, split && showTopics && view !== 'brokers');

  useEffect(() => {
    const update = () => setViewport(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  useEffect(() => setDrawer(null), [wide, split, view]);
  useEffect(() => {
    if (!drawer) return;
    const trigger = document.querySelector<HTMLElement>(`button[aria-controls="${drawer}"]`);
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

  function resize(pane: Pane, width?: number) {
    const { min, max } = widths[pane];
    const next = width === undefined ? undefined : Math.min(max, Math.max(min, Math.round(width)));
    setPreferred(current => current[pane] === next ? current : { ...current, [pane]: next });
  }

  return { drawer, toggle, closeDrawer, showBrokers, showTopics, widths, resize };
}
