import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ConfirmProvider } from './contexts/ConfirmContext';
import { desktop } from './lib/desktop';
import './index.css';

const root = createRoot(document.getElementById('root')!);

async function start() {
  await desktop?.initialize();
  root.render(
    <StrictMode>
      <ConfirmProvider><App /></ConfirmProvider>
    </StrictMode>,
  );
}

void start().catch(error => {
  root.render(<p role="alert" className="p-6">Could not start MQTT Nexus. {String(error)}</p>);
});
