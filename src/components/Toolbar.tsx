import { History, MessagesSquare, Moon, Network, PanelLeft, Send, Server, Sun } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import type { BrokerSession } from '../hooks/useBrokerSession';
import { BrokerConnection } from './BrokerConnection';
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
  activeInSidebar?: boolean;
  toggle: (pane: Pane) => void;
}

export function Toolbar({ session, view, onView, showBrokers, showTopics, activeInSidebar, toggle }: ToolbarProps) {
  const { theme, setTheme } = useTheme();
  const nextMode = theme.mode === 'dark' ? 'light' : 'dark';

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
      {!activeInSidebar && <BrokerConnection session={session} compact />}
      <div className="ml-auto flex shrink-0 items-center px-1 last:pr-2 sm:last:pr-3">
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
