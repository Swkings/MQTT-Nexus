import { History, MessagesSquare, Moon, Network, PanelLeft, Power, Send, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { cn } from '../lib/utils';
import { desktop } from '../lib/desktop';

const tabs = [
  { view: 'messages', label: 'Messages', icon: MessagesSquare },
  { view: 'history', label: 'History', icon: History },
  { view: 'publish', label: 'Publish', icon: Send },
] as const;

export type View = typeof tabs[number]['view'];
export type Pane = 'brokers' | 'topics';

interface ToolbarProps {
  session: BrokerSession;
  view: View;
  onView: (view: View) => void;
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
    <header className="flex h-12 shrink-0 items-center border-b bg-(--bg-secondary) px-2 sm:px-3">
      <div className={cn('mr-1 flex gap-0.5 sm:mr-3', desktop?.platform === 'darwin' && 'pl-[72px]')}>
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
          aria-expanded={showTopics}
          aria-controls="topics"
          title={showTopics ? 'Collapse topic tree' : 'Show topic tree'}
          onClick={() => toggle('topics')}
        >
          <Network size={17} />
        </button>
      </div>
      <span className="mr-2 hidden h-5 border-l sm:block" />
      <nav aria-label="Workspace" className="flex h-full items-center">
        {tabs.map(tab => (
          <button
            key={tab.view}
            className="nx-nav"
            title={tab.label}
            aria-pressed={view === tab.view}
            onClick={() => onView(tab.view)}
          >
            <tab.icon size={16} />
            <span className="max-[479px]:sr-only">{tab.label}</span>
          </button>
        ))}
      </nav>
      <div className="ml-auto flex min-w-0 items-center justify-end gap-1 pl-1 sm:gap-2">
        <div role="status" title={active ? `${active.name} · ${statusLabel}` : statusLabel}
          className="flex min-w-0 items-center gap-2 text-xs text-(--text-secondary)">
          <span className={cn('size-[7px] shrink-0 rounded-full',
            status === 'connected' ? 'bg-(--success)' : status === 'connecting' ? 'bg-(--warning)' :
            status === 'error' ? 'bg-(--danger)' : 'bg-(--text-tertiary)')} />
          <span className="hidden truncate min-[560px]:block">{active && session.connected ? active.name : statusLabel}</span>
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
    </header>
  );
}
