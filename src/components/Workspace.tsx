import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import type { BrokerSession } from '../hooks/useBrokerSession';
import type { usePanes } from '../hooks/usePanes';
import { cn } from '../lib/utils';
import type { BrokerConfig } from '../types';
import type { View } from './Toolbar';
import { HistoryView, type HistoryTarget } from './HistoryView';
import { TopicTree } from './TopicTree';
import { PaneDivider } from './PaneDivider';
import { TopicView } from './TopicView';
import { PublishPanel, type PublishTarget } from './PublishPanel';

interface WorkspaceProps {
  brokers: BrokerConfig[];
  session: BrokerSession;
  view: View;
  visible: boolean;
  panes: ReturnType<typeof usePanes>;
  welcome: ReactNode;
}

export function Workspace({ brokers, session, view, visible, panes, welcome }: WorkspaceProps) {
  const { active, messages, clearMessages, selectedTopic, setSelectedTopic, errorMsg } = session;
  const { showTopics, drawer, closeDrawer } = panes;
  // The narrow-screen drawer unmounts on selection. Keep its filter with the broker.
  const [topicSearch, setTopicSearch] = useState('');
  const [history, setHistory] = useState<HistoryTarget>();
  const historyTarget = history && brokers.some(broker => broker.id === history.brokerId)
    ? history : { brokerId: active?.id ?? brokers[0]?.id ?? '', topic: selectedTopic ?? '' };
  const [target, setTarget] = useState<PublishTarget>({ custom: true, existing: '', draft: '' });
  const publishTopic = target.custom ? target.draft : target.existing;
  const treeTopic = view === 'history'
    ? (historyTarget.brokerId === active?.id ? historyTarget.topic : null)
    : view === 'publish' ? publishTopic : selectedTopic;

  const { setViewTopic } = session;
  useLayoutEffect(() => {
    setViewTopic(view === 'history' ? null : view === 'messages' ? selectedTopic : publishTopic || null);
  }, [view, selectedTopic, publishTopic, setViewTopic]);

  // Only explicit selection redirects the composer. Incoming traffic must not change its target.
  const selectTopic = useCallback((topic: string) => {
    closeDrawer();
    setSelectedTopic(topic);
    if (active) setHistory({ brokerId: active.id, topic });
    if (view !== 'history') setTarget(previous => ({ ...previous, custom: false, existing: topic }));
  }, [active, closeDrawer, setSelectedTopic, view]);

  return (
    <>
      <aside
        id="topics"
        aria-label="Topic tree"
        hidden={!showTopics}
        style={{ width: panes.widths.topics.width }}
        className={cn('nx-side topics', drawer === 'topics' && 'floating')}
      >
        {showTopics && (
          <TopicTree
            subscriptions={session.subscriptions}
            search={topicSearch}
            onSearch={setTopicSearch}
            messageCounts={session.messageCounts}
            topicNames={session.topicNames}
            selectedTopic={treeTopic || null}
            onSelectTopic={selectTopic}
            favorites={active?.favoriteTopics ?? []}
            onFavorite={session.favorite}
          />
        )}
        {showTopics && <PaneDivider pane="topics" panes={panes} />}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col" inert={!!drawer}>
        {errorMsg && (
          <div role="alert" className="flex items-center gap-2 border-b px-4 py-2 text-xs text-(--danger) wrap-anywhere">
            <AlertCircle size={15} className="shrink-0" /> {errorMsg}
          </div>
        )}
        {view === 'history' && (
          <div className="min-h-0 flex-1">
            <HistoryView
              brokers={brokers}
              target={historyTarget}
              onTarget={setHistory}
              liveTopics={active?.id === historyTarget.brokerId ? session.topicNames : undefined}
              visible={visible}
            />
          </div>
        )}
        {view === 'messages' && (
          <div className="min-h-0 flex-1">
            {active
              ? <TopicView topic={selectedTopic} messages={messages} onClear={clearMessages}
                  onShowTopics={showTopics ? undefined : () => panes.toggle('topics')} />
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
