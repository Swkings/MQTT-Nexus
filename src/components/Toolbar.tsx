import { History, MessagesSquare, Moon, Network, PanelLeft, Power, Send, Server, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { cn } from '../lib/utils';
import { WindowHeader } from './WindowHeader';

const tabs = [
  { view: 'messages', label: 'Messages', icon: MessagesSquare },
  { view: 'history', label: 'History', icon: History },
  { view: 'publish', label: 'Publish', icon: Send },
  { view: 'brokers', label: 'Brokers', icon: Server },
] as const;

type Page = typeof tabs[number]['view'];
export type View = Exclude<Page, 'brokers'>;
export type Pane = 'brokers' | 'topics';

interface ToolbarProps {
  session: BrokerSession;
  view: Page;
  onView: (view: Page) => void;
  showBrokers: boolean;
  showTopics: boolean;
  toggle: (pane: Pane) => void;
}

export function Toolbar({ session, view, onView, showBrokers, showTopics, toggle }: ToolbarProps) {
  const { theme, setTheme } = useTheme();
  const { active, status, live, select } = session;
  const nextMode = theme.mode === 'dark' ? 'light' : 'dark';
  const powerLabel = session.connected ? 'Disconnect' : live ? 'Cancel connection' : 'Reconnect';
  const statusLabel = {
    connected: 'Connected', disconnected: 'Disconnected', connecting: 'Connecting…', error: 'Connection failed',
  }[status];

  return (
    <WindowHeader>
      <div className="flex shrink-0 items-center gap-1 border-r px-2 sm:px-3">
        <button
          className="nx-icon aria-expanded:bg-(--bg-tertiary) aria-expanded:text-(--text-primary)"
          aria-expanded={showBrokers}
          aria-controls="brokers"
          title={showBrokers ? 'Collapse brokers' : 'Show brokers'}
          onClick={() => toggle('brokers')}
        >
          <PanelLeft size={17} />
        </button>
        <button
          className="nx-icon aria-expanded:bg-(--bg-tertiary) aria-expanded:text-(--text-primary)"
          disabled={view === 'brokers'}
          aria-expanded={view !== 'brokers' && showTopics}
          aria-controls="topics"
          title={view === 'brokers' ? 'Topic tree unavailable in broker management' : showTopics ? 'Collapse topic tree' : 'Show topic tree'}
          onClick={() => toggle('topics')}
        >
          <Network size={17} />
        </button>
      </div>
      <nav aria-label="Workspace" className="flex h-full items-center gap-1 px-1 sm:px-3">
        {tabs.map(tab => (
          <button
            key={tab.view}
            className="nx-nav"
            title={tab.label}
            aria-label={tab.label}
            aria-pressed={view === tab.view}
            onClick={() => onView(tab.view)}
          >
            <tab.icon size={16} />
            <span className="max-[619px]:sr-only">{tab.label}</span>
          </button>
        ))}
      </nav>
      <div className="ml-auto flex min-w-0 items-center justify-end gap-1 px-1 last:pr-2 sm:gap-2 sm:last:pr-3">
        <div role="status" title={active ? `${active.name} · ${statusLabel}` : statusLabel}
          className="flex min-w-0 items-center gap-2 text-xs font-medium text-(--text-secondary)">
          <span className={cn('size-[7px] shrink-0 rounded-full',
            status === 'connected' ? 'bg-(--success)' : status === 'connecting' ? 'bg-(--warning)' :
            status === 'error' ? 'bg-(--danger)' : 'bg-(--text-tertiary)')} />
          <span className="truncate max-[680px]:sr-only">{statusLabel}</span>
          {active && <span className="hidden max-w-[17vw] truncate border-l pl-2 text-(--text-primary) min-[1040px]:block">{active.name}</span>}
        </div>
        {active && (
          <button className="nx-icon" onClick={() => select(active)} title={powerLabel} aria-label={powerLabel}>
            <Power size={16} />
          </button>
        )}
        <span className="mx-1 hidden h-5 border-l sm:block" />
        <button
          className="nx-icon"
          onClick={() => setTheme({ ...theme, mode: nextMode })}
          title={`Switch to ${nextMode} mode`}
          aria-label={`Switch to ${nextMode} mode`}
        >
          {nextMode === 'light' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </WindowHeader>
  );
}
