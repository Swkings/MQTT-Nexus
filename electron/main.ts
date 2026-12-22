import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type WebContents } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { openDesktopStorage } from './desktopStorage.js';
import type { HistoryQuery } from './history.js';
import type { LogQuery, StorageSettings } from './messageLog.js';
import { openMqttClient, type ConnectionOptions, type MqttCommand } from './mqttClient.js';
import fs from 'fs';
import { inspect } from 'node:util';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;
const releasesUrl = 'https://github.com/Swkings/MQTT-Nexus/releases/latest';
const latestReleaseApiUrl = 'https://api.github.com/repos/Swkings/MQTT-Nexus/releases/latest';

const originalConsoleError = console.error.bind(console);

function appendMainLog(level: string, values: unknown[]) {
  const message = values.map((value) => {
    if (value instanceof Error) {
      return value.stack ?? `${value.name}: ${value.message}`;
    }
    return typeof value === 'string' ? value : inspect(value, { depth: 5 });
  }).join(' ');

  try {
    const logDirectory = path.join(app.getPath('home'), '.mqtt-nexus');
    fs.mkdirSync(logDirectory, { recursive: true });
    fs.appendFileSync(
      path.join(logDirectory, 'main.log'),
      `${new Date().toISOString()} [${level}] ${message}\n`,
      'utf8',
    );
  } catch (error) {
    originalConsoleError('[Main] Unable to write log file:', error);
  }
}

console.error = (...args: Parameters<typeof console.error>) => {
  originalConsoleError(...args);
  appendMainLog('ERROR', args);
};

process.on('uncaughtException', (error, origin) => {
  appendMainLog('FATAL', [origin, error]);
  app.quit();
});

process.on('unhandledRejection', (reason) => {
  appendMainLog('ERROR', ['Unhandled promise rejection:', reason]);
});

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
}

// ES 模块中需要手动获取 __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 开发模式下从 Vite 开发服务器加载，生产模式下加载构建后的文件
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
const localInstall = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'mqtt-nexus-local.id'));

// Each userData profile has a single owner of the JSONL append offsets and retention timer.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

let mqttSession: { id: string; owner: WebContents; connection: ReturnType<typeof openMqttClient> } | null = null;

const storage = openDesktopStorage(app.getPath('userData'), () => { void mqttSession?.connection.flush(); });
void storage.catch(error => console.error('[Storage]', error));

function stopMqttClient() {
  mqttSession?.connection.close();
  mqttSession = null;
}

type UpdateCheckResponse = {
  status: 'available' | 'current' | 'manual' | 'unavailable' | 'error';
  version?: string;
  message?: string;
};

function compareVersions(leftVersion: string, rightVersion: string): number {
  const parseVersion = (version: string) => {
    const parts = version.replace(/^v/i, '').split(/[+-]/, 1)[0].split('.');
    if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) {
      throw new Error(`Invalid release version: ${version}`);
    }
    return parts.map(Number);
  };

  const left = parseVersion(leftVersion);
  const right = parseVersion(rightVersion);
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] > right[index] ? 1 : -1;
    }
  }
  return 0;
}

async function checkLatestGithubRelease(): Promise<UpdateCheckResponse> {
  const response = await fetch(latestReleaseApiUrl, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'MQTT-Nexus',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status} while checking for updates.`);
  }

  const release = await response.json() as { tag_name?: unknown };
  if (typeof release.tag_name !== 'string') {
    throw new Error('GitHub latest release did not include a version tag.');
  }

  const latestVersion = release.tag_name.replace(/^v/i, '');
  const currentVersion = app.getVersion();
  return compareVersions(latestVersion, currentVersion) > 0
    ? { status: 'manual', version: latestVersion }
    : { status: 'current', version: currentVersion };
}

let updateCheckPromise: Promise<UpdateCheckResponse> | null = null;

function checkForUpdates(): Promise<UpdateCheckResponse> {
  if (updateCheckPromise) {
    return updateCheckPromise;
  }

  const checkPromise = (async (): Promise<UpdateCheckResponse> => {
    if (localInstall) {
      return { status: 'unavailable', message: 'Update this local build with task update:app in the project directory.' };
    }
    if (!app.isPackaged) {
      return { status: 'unavailable', message: 'Update checks are available in packaged desktop builds.' };
    }

    if (process.platform === 'linux' && !process.env.APPIMAGE) {
      try {
        return await checkLatestGithubRelease();
      } catch (error) {
        console.error('[Updater] Could not check the latest GitHub release:', error);
        return {
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    }

    try {
      const result = await autoUpdater.checkForUpdates();
      if (result?.isUpdateAvailable) {
        return { status: 'available', version: result.updateInfo.version };
      }
      return { status: 'current', version: app.getVersion() };
    } catch (error) {
      console.error('[Updater] Could not check for updates:', error);
      return {
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  })().finally(() => {
    updateCheckPromise = null;
  });

  updateCheckPromise = checkPromise;
  return checkPromise;
}

function configureAutoUpdates() {
  if (!app.isPackaged || localInstall) {
    return;
  }

  if (process.platform === 'linux' && !process.env.APPIMAGE) {
    console.info('[Updater] Linux automatic updates require the AppImage package.');
    return;
  }

  autoUpdater.on('error', (error) => {
    console.error('[Updater] Update check or installation failed:', error);
  });

  autoUpdater.on('update-available', (info) => {
    console.info(`[Updater] Version ${info.version} is available.`);
  });

  autoUpdater.on('update-not-available', () => {
    console.info('[Updater] The app is up to date.');
  });

  autoUpdater.on('update-downloaded', async (info) => {
    try {
      const { response } = await dialog.showMessageBox({
        type: 'info',
        title: 'Update ready',
        message: `MQTT Nexus ${info.version} has been downloaded.`,
        detail: 'Restart the app to install the update.',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });

      if (response === 0) {
        stopMqttClient();
        autoUpdater.quitAndInstall();
      }
    } catch (error) {
      console.error('[Updater] Could not prompt to install the update:', error);
    }
  });

  void checkForUpdates();
}

ipcMain.handle('app:check-for-updates', async () => {
  const result = await checkForUpdates();
  if (result.status === 'manual') {
    try {
      await shell.openExternal(releasesUrl);
      return { ...result, message: `Version ${result.version} is available. The download page has been opened for manual installation.` };
    } catch (error) {
      console.error('[Updater] Could not open the download page:', error);
      return { status: 'error', message: 'Could not open the GitHub Releases download page.' };
    }
  }
  return result;
});

async function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.js');
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 768,
    frame: true,
    titleBarStyle: 'hiddenInset', // macOS: 窄边框样式
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    icon: path.join(__dirname, '../public/icon.png'),
    backgroundColor: '#0f172a',
  });

  Menu.setApplicationMenu(null);

  // A reload destroys the renderer without running React's effect cleanup.
  win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument && mqttSession?.owner === win.webContents) {
      stopMqttClient();
      void storage.then(({ log }) => log.clear()).catch(error => console.error('[Storage]', error));
    }
  });

  // 设置内容安全策略 (CSP)
  win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'",
          isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: https:",
          "font-src 'self' data:",
          "connect-src 'self' ws: wss: mqtt: mqtts: http: https:",
          "worker-src 'self' blob:",
        ].join('; ')
      }
    });
  });

  // 加载页面：开发时使用 Vite 本地服务器，生产时加载构建输出
  if (isDev) {
    const devUrl = `http://localhost:${process.env.VITE_APP_DEFAULT_PORT || 3000}`;
    console.log('[Main] Loading from Vite dev server:', devUrl);
    await win.loadURL(devUrl);
  } else {
    await win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  win.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (isDev) {
      console.log('[Renderer]', message);
    }
    if (level === 'error') {
      appendMainLog('ERROR', [`[Renderer] ${message}`, `${sourceId}:${lineNumber}`]);
    }
  });

  // 添加 F12 快捷键开关开发者工具
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') {
      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools();
      } else {
        win.webContents.openDevTools();
      }
      event.preventDefault();
    }
  });

  win.on('closed', () => {
    app.quit();
  });
}

ipcMain.handle('storage:settings', async () => (await storage).api.settings());
ipcMain.handle('storage:configure', async (_, value: StorageSettings) => (await storage).api.configure(value));
ipcMain.handle('storage:read', async (_, query: LogQuery) => (await storage).api.read(query));
ipcMain.handle('storage:history', async (_, query: HistoryQuery) => (await storage).api.history(query));
ipcMain.handle('storage:topics', async (_, brokerId: string, search: string) =>
  (await storage).api.historyTopics(brokerId, search));
ipcMain.handle('storage:cancel-history', async () => (await storage).api.cancelHistory());
ipcMain.handle('storage:clear', async () => (await storage).api.clear());
ipcMain.handle('storage:open', async () => {
  const { location } = await (await storage).api.settings();
  const error = await shell.openPath(location);
  if (error) throw new Error(error);
});

ipcMain.handle('mqtt:connect', async (event, id: string, url: string, options: ConnectionOptions) => {
  const { log } = await storage;
  stopMqttClient();
  const owner = event.sender;
  const connection = openMqttClient(url, options, message => {
    if (message.type === 'error') console.error('[MQTT]', message.message);
    if (!owner.isDestroyed()) owner.send('mqtt:event', id, message);
  }, true, log);
  mqttSession = { id, owner, connection };
});

ipcMain.handle('mqtt:execute', async (event, id: string, command: MqttCommand): Promise<string | null> => {
  if (mqttSession?.id !== id || mqttSession?.owner !== event.sender) return 'MQTT session is no longer active';
  try {
    await mqttSession.connection.execute(command);
    return null;
  } catch (error) {
    // A broker refusal is an operation result. Keep the IPC stack out of the user-facing error.
    return error instanceof Error ? error.message : 'MQTT operation failed';
  }
});

ipcMain.handle('mqtt:disconnect', async (event, id: string) => {
  const { log } = await storage;
  if (mqttSession?.id !== id || mqttSession?.owner !== event.sender) return;
  stopMqttClient();
  await log.close();
});

app.whenReady().then(() => {
  createWindow();
  configureAutoUpdates();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

let drained = false;
let quitting = false;
app.on('before-quit', event => {
  if (drained) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  stopMqttClient();
  void storage.then(store => store.close()).catch(error => console.error('[Storage]', error)).finally(() => {
    drained = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    stopMqttClient();
    app.quit();
  }
});
