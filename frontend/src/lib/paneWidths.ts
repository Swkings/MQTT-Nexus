import type { Pane } from '../components/Toolbar';

export type PaneWidths = Partial<Record<Pane, number>>;

const minWorkspace = 384;
const minBrokers = 256;
const minTopics = 180;

function limits(min: number, max: number, preferred: number) {
  return { min: Math.min(min, max), max, width: Math.min(max, Math.max(min, Math.round(preferred))) };
}

// Keep requested sizes separate from the space currently available. A smaller
// window or a temporary drawer should not overwrite the user's desktop layout.
export function paneWidths(viewport: number, preferred: PaneWidths, dockBrokers: boolean, dockTopics: boolean) {
  const available = viewport - minWorkspace;
  const drawerMax = Math.floor(viewport * 0.92);
  const brokers = limits(minBrokers, dockBrokers ? available - (dockTopics ? minTopics : 0) : drawerMax,
    preferred.brokers ?? (dockBrokers ? Math.min(320, Math.max(272, viewport * 0.21)) : 324));
  const topics = limits(minTopics, dockTopics ? available - (dockBrokers ? brokers.width : 0) : drawerMax,
    preferred.topics ?? (dockTopics ? Math.min(320, Math.max(220, viewport * 0.18)) : 324));
  if (dockBrokers && dockTopics) brokers.max = available - topics.width;
  return { brokers, topics };
}
