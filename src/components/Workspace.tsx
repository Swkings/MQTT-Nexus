import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { usePanes } from '../hooks/usePanes';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import type { View } from './Toolbar';
import { HistoryView } from './HistoryView';
import { TopicTree } from './TopicTree';
import { TopicView } from './TopicView';
import { PublishPanel, type PublishTarget } from './PublishPanel';

interface WorkspaceProps {
  brokers: BrokerConfig[];
  session: BrokerSession;
  view: View;
  onView: (view: View) => void;
  panes: ReturnType<typeof usePanes>;
  welcome: ReactNode;
}

export function Workspace({ brokers, session, view, onView, panes, welcome }: WorkspaceProps) {
  const { active, messages, clearMessages, selectedTopic, setSelectedTopic, errorMsg } = session;
  const { showTopics, drawer, closeDrawer } = panes;
  const [target, setTarget] = useState<PublishTarget>({ custom: true, existing: '', draft: '' });
  const publishTopic = target.custom ? target.draft : target.existing;
  const [historySelectionId, setHistorySelectionId] = useState(0);

  const { setViewTopic } = session;
  useLayoutEffect(() => {
    if (view === 'history') setViewTopic(undefined);
    else setViewTopic(view === 'messages' ? selectedTopic : publishTopic || null);
  }, [view, selectedTopic, publishTopic, setViewTopic]);

  // Only explicit selection redirects the composer. Incoming traffic must not change its target.
  const selectTopic = useCallback((topic: string | null) => {
    closeDrawer();
    setSelectedTopic(topic);
    if (view === 'history' && topic !== null) {
      // History can be edited independently, so reselecting the same tree row matters.
      setHistorySelectionId(id => id + 1);
      return;
    }
    if (topic === null) onView('messages');
    else setTarget(previous => ({ ...previous, custom: false, existing: topic }));
  }, [closeDrawer, onView, setSelectedTopic, view]);

  return (
    <>
      <aside
        id="topics"
        aria-label="Topic tree"
        hidden={!showTopics}
        className={cn('nx-side topics', drawer === 'topics' && 'floating')}
      >
        {showTopics && (
          <TopicTree
            messageCounts={session.messageCounts}
            topicNames={session.topicNames}
            selectedTopic={view === 'publish' ? publishTopic || null : selectedTopic}
            onSelectTopic={selectTopic}
            favorites={active?.favoriteTopics ?? []}
            onFavorite={session.favorite}
          />
        )}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col" inert={!!drawer}>
        {errorMsg && (
          <div role="alert" className="flex items-center gap-2 border-b px-4 py-2 text-xs text-(--danger) wrap-anywhere">
            <AlertCircle size={15} className="shrink-0" /> {errorMsg}
          </div>
        )}
        {view === 'history' && (
          <div className="min-h-0 flex-1">
            <HistoryView brokers={brokers} brokerId={active?.id} topic={selectedTopic} selectionId={historySelectionId} />
          </div>
        )}
        {view === 'messages' && (
          <div className="min-h-0 flex-1">
            {active
              ? <TopicView topic={selectedTopic} messages={messages} onClear={clearMessages} onSelectTopic={selectTopic} />
              : welcome}
          </div>
        )}
        <div className="min-h-0 flex-1" hidden={view !== 'publish'}>
          <PublishPanel session={session} visible={view === 'publish'} target={target} onTarget={setTarget} />
        </div>
      </div>
    </>
  );
}
