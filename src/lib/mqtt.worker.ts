import { openMqttClient } from '../../electron/mqttClient';
import { createStorage } from '../../electron/storage';
import { browserSharedSettings, loadBrowserSettings, openBrowserFiles, saveBrowserSettings } from './opfsFiles';
import type { WorkerCommand } from './messageStorage';

let session: { id: string; connection: ReturnType<typeof openMqttClient> } | undefined;
const ready = openBrowserFiles().then(async files => createStorage(
  files, 'OPFS / mqtt-nexus-messages', await loadBrowserSettings(), saveBrowserSettings,
  () => { void session?.connection.flush(); },
  browserSharedSettings(),
));
void ready.catch(error => console.error('[Storage]', error));

async function run(command: WorkerCommand) {
  const { api, log } = await ready;
  switch (command.action) {
    case 'settings': return api.settings();
    case 'configure': return api.configure(command.settings);
    case 'read': return api.read(command.query);
    case 'history': return api.history(command.query);
    case 'historyTopics': return api.historyTopics(command.brokerId, command.search);
    case 'cancelHistory': return api.cancelHistory();
    case 'clear': return api.clear();
    case 'connect': {
      session?.connection.close();
      const { id, url, options } = command;
      const connection = openMqttClient(url, options, event => postMessage({ id, event }), false, log);
      session = { id, connection };
      return;
    }
    case 'execute':
      if (session?.id !== command.id) throw new Error('MQTT session is no longer active');
      return session.connection.execute(command.command);
    case 'disconnect':
      if (session?.id !== command.id) return;
      session.connection.close();
      session = undefined;
      await log.close();
      return;
  }
}

self.onmessage = ({ data }: MessageEvent<{ request: number; command: WorkerCommand }>) => {
  const { request, command } = data;
  void run(command).then(
    result => postMessage({ request, result }),
    reason => postMessage({ request, error: reason instanceof Error ? reason.message : String(reason) }),
  );
};
