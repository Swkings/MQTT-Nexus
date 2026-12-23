/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { BrokerSidebar } from './components/BrokerSidebar';
import { BrokerManager } from './components/BrokerManager';
import { BrokerConfiguration } from './components/BrokerConfiguration';
import { BrokerModal } from './components/BrokerModal';
import { LibraryManager } from './components/LibraryManager';
import { LibraryPicker } from './components/LibraryPicker';
import { formatFilters } from './lib/brokerForm';
import { brokerTopics } from './lib/topics';
import { Workspace } from './components/Workspace';
import { PaneDivider } from './components/PaneDivider';
import { Welcome } from './components/Welcome';
import { Toolbar, type View } from './components/Toolbar';
import { useConfig, type Notice } from './hooks/useConfig';
import { useBrokerSession } from './hooks/useBrokerSession';
import { usePanes } from './hooks/usePanes';
import { ThemeProvider } from './contexts/ThemeContext';
import { useConfirm } from './contexts/ConfirmContext';
import { setSidebarVisibility } from './lib/brokers';
import { cn } from './lib/utils';
import type { BrokerConfig, SavedTopicTemplate } from './types';

type Modal = { kind: 'broker'; broker?: BrokerConfig } | { kind: 'library' | 'configuration' | 'topics' };

export default function App() {
  const [notice, notify] = useState<Notice | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [view, setView] = useState<View>('messages');
  const [managing, setManaging] = useState(false);
  const [activeRowVisible, setActiveRowVisible] = useState(false);
  const confirm = useConfirm();
  const config = useConfig(notify);
  const { brokers, theme, setTheme, setSavedCredentials, setSavedHosts, setSavedTopicTemplates } = config;
  const session = useBrokerSession(brokers, config.setBrokers, notify);
  const panes = usePanes(managing ? 'brokers' : view, !!session.active);
  const { showBrokers, drawer, closeDrawer } = panes;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(null), notice.type === 'error' ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  function showPage(page: View | 'brokers') {
    closeDrawer();
    setManaging(page === 'brokers');
    if (page !== 'brokers') setView(page);
  }

  function selectBroker(broker: BrokerConfig) {
    showPage(managing || (view === 'history' && broker.id !== session.active?.id) ? 'messages' : view);
    notify(null);
    session.select(broker);
  }

  function addBroker() {
    setModal({ kind: 'broker' });
  }

  function editBroker(broker: BrokerConfig) {
    setModal({ kind: 'broker', broker });
  }

  function saveTemplate(template: SavedTopicTemplate) {
    setSavedTopicTemplates(prev => [...prev, template]);
  }

  function deleteTemplate(id: string) {
    setSavedTopicTemplates(prev => prev.filter(template => template.id !== id));
  }

  async function deleteBroker(broker: BrokerConfig) {
    if (await confirm('Delete broker', `Delete “${broker.name}” and its saved subscriptions?`, 'Delete')) {
      session.deleteBroker(broker.id);
    }
  }

  async function configureBrokers() {
    if (brokers.some(broker => broker.password) && !await confirm(
      'Show saved passwords?', 'The JSON editor displays broker passwords in plain text.', 'Open editor',
    )) return;
    setModal({ kind: 'configuration' });
  }

  return (
    <ThemeProvider theme={theme} setTheme={setTheme}>
      <div className="flex h-dvh min-w-0 flex-col overflow-hidden">
        <Toolbar session={session} view={managing ? 'brokers' : view} onView={showPage}
          activeInSidebar={showBrokers && drawer !== 'topics' && activeRowVisible} {...panes} />
        <main className="relative flex min-h-0 flex-1">
          {drawer && (
            <button
              aria-label="Close sidebar"
              className="absolute inset-0 z-20 bg-black/40"
              onClick={closeDrawer}
            />
          )}
          <aside
            id="brokers"
            aria-label="Brokers"
            hidden={!showBrokers}
            inert={drawer === 'topics'}
            style={{ width: panes.widths.brokers.width }}
            className={cn('nx-side', drawer === 'brokers' && 'floating')}
          >
            <BrokerSidebar
              brokers={brokers}
              session={session}
              onActiveVisible={setActiveRowVisible}
              notify={notify}
              onSelect={selectBroker}
              onAdd={addBroker}
              onManage={() => showPage('brokers')}
              onEdit={editBroker}
              onDelete={deleteBroker}
              onTopics={() => setModal({ kind: 'topics' })}
              onOpenLibrary={() => setModal({ kind: 'library' })}
              onExportConfig={config.exportConfig}
              onImportConfig={file => config.importConfig(file, () => {
                session.reset();
                showPage('messages');
              })}
            />
            {showBrokers && <PaneDivider pane="brokers" panes={panes} />}
          </aside>
          {managing && (
            <BrokerManager
              brokers={brokers}
              active={session.live ? session.active : undefined}
              inert={!!drawer}
              onVisibility={(ids, visible) => config.setBrokers(prev => setSidebarVisibility(prev, ids, visible))}
              onConfigure={configureBrokers}
              onAdd={addBroker}
              onEdit={editBroker}
              onDelete={deleteBroker}
              onOpen={broker => {
                if (session.live && session.active?.id === broker.id) showPage('messages');
                else selectBroker(broker);
              }}
              onDone={() => showPage(view)}
            />
          )}
          {/* Keep the current workspace, including unsent drafts, while managing brokers. */}
          <div className={managing ? 'hidden' : 'contents'}>
            <Workspace
              key={session.workspaceKey}
              brokers={brokers}
              session={session}
              view={view}
              visible={!managing}
              panes={panes}
              welcome={<Welcome brokers={brokers} onSelect={selectBroker} onAdd={addBroker} onEdit={editBroker} />}
            />
          </div>
        </main>
        {notice && (
          <div role="status" className="fixed inset-x-3 bottom-[68px] z-40 sm:bottom-4 mx-auto flex w-fit max-w-[min(480px,92vw)] items-center gap-2 rounded-lg border bg-(--bg-secondary) py-2 pl-4 pr-2 text-[13px] shadow-lg">
            {notice.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-(--danger)" /> : <CheckCircle2 size={16} className="shrink-0 text-(--success)" />}
            <span className="wrap-anywhere">{notice.message}</span>
            <button className="nx-icon" aria-label="Dismiss" onClick={() => notify(null)}><X size={15} /></button>
          </div>
        )}
      </div>
      {modal?.kind === 'configuration' && (
        <BrokerConfiguration
          brokers={brokers}
          active={session.active}
          onClose={() => setModal(null)}
          onSave={async (next, reset) => {
            if (!await config.replaceBrokers(next)) return;
            if (reset) session.reset();
            setModal(null);
            notify({ type: 'success', message: 'Broker configuration saved.' });
          }}
        />
      )}
      {modal?.kind === 'topics' && session.active && (
        <LibraryPicker
          kind="topics"
          topicListId="subscription-controls"
          items={config.savedTopicTemplates}
          draft={{ topics: formatFilters(brokerTopics(session.active)) }}
          onSelect={item => {
            if ('topics' in item) session.addTopics(item.topics);
          }}
          onSave={item => { if ('topics' in item) saveTemplate(item); }}
          onDelete={deleteTemplate}
          onClose={() => setModal(null)}
        >
          <p className="px-4 py-2 text-xs leading-5 text-(--text-secondary)">
            Add topics to <strong className="wrap-anywhere text-(--text-primary)">{session.active.name}</strong>.
            {' '}Check them in Subscriptions to start receiving messages.
          </p>
        </LibraryPicker>
      )}
      <BrokerModal
        isOpen={modal?.kind === 'broker'}
        initialData={modal?.kind === 'broker' ? modal.broker : null}
        onClose={() => setModal(null)}
        onSave={session.saveBroker}
        savedHosts={config.savedHosts}
        onSaveHost={host => setSavedHosts(prev => [...prev, host])}
        onDeleteHost={id => setSavedHosts(prev => prev.filter(h => h.id !== id))}
        savedCredentials={config.savedCredentials}
        onSaveCredential={cred => setSavedCredentials(prev => [...prev, cred])}
        onDeleteCredential={id => setSavedCredentials(prev => prev.filter(c => c.id !== id))}
        savedTopicTemplates={config.savedTopicTemplates}
        onSaveTopicTemplate={saveTemplate}
        onDeleteTopicTemplate={deleteTemplate}
      />
      <LibraryManager
        isOpen={modal?.kind === 'library'}
        onClose={() => setModal(null)}
        hosts={config.savedHosts}
        setHosts={setSavedHosts}
        credentials={config.savedCredentials}
        setCredentials={setSavedCredentials}
        topicTemplates={config.savedTopicTemplates}
        setTopicTemplates={setSavedTopicTemplates}
      />
    </ThemeProvider>
  );
}
