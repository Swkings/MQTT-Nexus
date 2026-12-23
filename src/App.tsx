/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { BrokerSidebar } from './components/BrokerSidebar';
import { BrokerModal } from './components/BrokerModal';
import { LibraryManager } from './components/LibraryManager';
import { Workspace } from './components/Workspace';
import { Welcome } from './components/Welcome';
import { Toolbar, type View } from './components/Toolbar';
import { useConfig, type Notice } from './hooks/useConfig';
import { useBrokerSession } from './hooks/useBrokerSession';
import { usePanes } from './hooks/usePanes';
import { ThemeProvider } from './contexts/ThemeContext';
import { cn } from './lib/utils';
import type { BrokerConfig } from './types';

type Modal = { kind: 'broker'; broker?: BrokerConfig; templates?: boolean } | { kind: 'library' };

export default function App() {
  const [notice, notify] = useState<Notice | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [view, setView] = useState<View>('messages');
  const config = useConfig(notify);
  const { brokers, theme, setTheme, setSavedCredentials, setSavedHosts, setSavedTopicTemplates } = config;
  const session = useBrokerSession(brokers, config.setBrokers, notify);
  const panes = usePanes(view, !!session.active);
  const { showBrokers, drawer, closeDrawer } = panes;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(null), notice.type === 'error' ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  function selectBroker(broker: BrokerConfig) {
    closeDrawer();
    notify(null);
    session.select(broker);
  }

  function addBroker() {
    setModal({ kind: 'broker' });
  }

  return (
    <ThemeProvider theme={theme} setTheme={setTheme}>
      <div className="flex h-dvh min-w-0 flex-col overflow-hidden">
        <Toolbar session={session} view={view} onView={setView} {...panes} />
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
            className={cn('nx-side', drawer === 'brokers' && 'floating')}
          >
            <BrokerSidebar
              brokers={brokers}
              session={session}
              notify={notify}
              onSelect={selectBroker}
              onAdd={addBroker}
              onEdit={broker => setModal({ kind: 'broker', broker })}
              onTemplates={() => setModal({ kind: 'broker', broker: session.active, templates: true })}
              onOpenLibrary={() => setModal({ kind: 'library' })}
              onExportConfig={config.exportConfig}
              onImportConfig={file => config.importConfig(file, () => {
                session.reset();
                setView('messages');
                closeDrawer();
              })}
            />
          </aside>
          <Workspace
            key={session.workspaceKey}
            brokers={brokers}
            session={session}
            view={view}
            onView={setView}
            panes={panes}
            welcome={
              <Welcome
                brokers={brokers}
                onSelect={selectBroker}
                onAdd={addBroker}
                onEdit={broker => setModal({ kind: 'broker', broker })}
              />
            }
          />
        </main>
        {notice && (
          <div role="status" className="fixed inset-x-3 bottom-[68px] z-40 sm:bottom-4 mx-auto flex w-fit max-w-[min(480px,92vw)] items-center gap-2 rounded-lg border bg-(--bg-secondary) py-2 pl-4 pr-2 text-[13px] shadow-lg">
            {notice.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-(--danger)" /> : <CheckCircle2 size={16} className="shrink-0 text-(--success)" />}
            <span className="wrap-anywhere">{notice.message}</span>
            <button className="nx-icon" aria-label="Dismiss" onClick={() => notify(null)}><X size={15} /></button>
          </div>
        )}
      </div>
      <BrokerModal
        isOpen={modal?.kind === 'broker'}
        initialData={modal?.kind === 'broker' ? modal.broker : null}
        openTemplates={modal?.kind === 'broker' && modal.templates}
        onClose={() => setModal(null)}
        onSave={session.saveBroker}
        savedHosts={config.savedHosts}
        onSaveHost={host => setSavedHosts(prev => [...prev, host])}
        onDeleteHost={id => setSavedHosts(prev => prev.filter(h => h.id !== id))}
        savedCredentials={config.savedCredentials}
        onSaveCredential={cred => setSavedCredentials(prev => [...prev, cred])}
        onDeleteCredential={id => setSavedCredentials(prev => prev.filter(c => c.id !== id))}
        savedTopicTemplates={config.savedTopicTemplates}
        onSaveTopicTemplate={template => setSavedTopicTemplates(prev => [...prev, template])}
        onDeleteTopicTemplate={id => setSavedTopicTemplates(prev => prev.filter(template => template.id !== id))}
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
