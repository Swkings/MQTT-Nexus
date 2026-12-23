#!/usr/bin/env node
// Install the working tree for the current user without reusing release artifacts.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appID, buildApp, marker, pkg, product } from './build-app.js';

const script = fileURLToPath(import.meta.url);

export function installPaths(platform = process.platform, env = process.env, home = homedir()) {
  switch (platform) {
    case 'linux': {
      const data = env.XDG_DATA_HOME || join(home, '.local', 'share');
      if (!isAbsolute(data) || /[\r\n]/.test(data)) throw new Error('Expected an absolute XDG_DATA_HOME.');
      return {
        app: join(data, pkg.name, 'app'),
        launcher: join(data, 'applications', pkg.name + '.desktop'),
        executable: pkg.name,
        resources: 'resources',
      };
    }
    case 'darwin':
      return {
        app: join(home, 'Applications', product + '.app'),
        executable: join('Contents', 'MacOS', product),
        resources: join('Contents', 'Resources'),
      };
    case 'win32':
      return {
        app: join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', pkg.name + '-local'),
        launcher: join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Microsoft', 'Windows',
          'Start Menu', 'Programs', product + ' (Local).lnk'),
        executable: product + '.exe',
        resources: 'resources',
      };
    default:
      throw new Error(`Unsupported desktop platform: ${platform}`);
  }
}

export function desktopEntry(paths) {
  const executable = join(paths.app, paths.executable)
    .replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%');
  const icon = join(paths.app, paths.resources, 'icon.png').replaceAll('\\', '\\\\');
  return `[Desktop Entry]
Type=Application
Name=MQTT Nexus
Exec="${executable}" %U
Icon=${icon}
Terminal=false
Categories=Development;
StartupWMClass=${appID}
X-MQTT-Nexus-Local=true
`;
}

function createLauncher(paths, file) {
  if (process.platform === 'linux') {
    writeFileSync(file, desktopEntry(paths), { flag: 'wx', mode: 0o755 });
    return;
  }
  const command = `
    $ErrorActionPreference = 'Stop'
    $shell = New-Object -ComObject WScript.Shell
    if ((Test-Path -LiteralPath $env:NEXUS_PREVIOUS) -and
        ($shell.CreateShortcut($env:NEXUS_PREVIOUS).TargetPath -ne $env:NEXUS_EXE)) {
      throw "Unmanaged launcher at $env:NEXUS_PREVIOUS"
    }
    $shortcut = $shell.CreateShortcut($env:NEXUS_SHORTCUT)
    $shortcut.TargetPath = $env:NEXUS_EXE
    $shortcut.IconLocation = $env:NEXUS_ICON
    $shortcut.Save()
  `;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: {
      ...process.env,
      NEXUS_SHORTCUT: file,
      NEXUS_PREVIOUS: paths.launcher,
      NEXUS_EXE: join(paths.app, paths.executable),
      NEXUS_ICON: join(paths.app, paths.resources, 'icon.ico'),
    },
  });
}

function verifyApp(app, paths) {
  const id = join(app, paths.resources, marker);
  const isFile = file => lstatSync(file, { throwIfNoEntry: false })?.isFile();
  if (!lstatSync(app).isDirectory() || !isFile(id) || readFileSync(id, 'utf8') !== appID
      || !isFile(join(app, paths.executable))) {
    throw new Error(`Expected an installation managed by task install:app at ${app}.`);
  }
}

export function activate(paths, built, shortcut) {
  verifyApp(built, paths);
  const launcher = shortcut && lstatSync(paths.launcher, { throwIfNoEntry: false });
  if (launcher && (!launcher.isFile() || (extname(paths.launcher) === '.desktop'
      && !/^X-MQTT-Nexus-Local=true$/m.test(readFileSync(paths.launcher, 'utf8'))))) {
    throw new Error(`Unmanaged launcher at ${paths.launcher}. Move it before installing.`);
  }
  const updating = !!lstatSync(paths.app, { throwIfNoEntry: false });
  const backup = paths.app + '.previous-' + randomUUID();
  if (updating) {
    verifyApp(paths.app, paths);
    renameSync(paths.app, backup);
  }
  try {
    renameSync(built, paths.app);
    try {
      if (shortcut) renameSync(shortcut, paths.launcher);
    } catch (error) {
      renameSync(paths.app, built);
      throw error;
    }
  } catch (error) {
    if (updating) renameSync(backup, paths.app);
    throw error;
  }
  if (updating) rmSync(backup, { recursive: true });
  return updating;
}

function install() {
  const paths = installPaths();
  mkdirSync(dirname(paths.app), { recursive: true });
  const stage = mkdtempSync(join(dirname(paths.app), '.mqtt-nexus-build-'));
  let shortcut;
  try {
    const built = buildApp(join(stage, 'app'), { local: true });
    if (paths.launcher) {
      const folder = dirname(paths.launcher);
      mkdirSync(folder, { recursive: true });
      shortcut = join(folder, '.mqtt-nexus-' + randomUUID() + extname(paths.launcher));
      createLauncher(paths, shortcut);
    }
    const updating = activate(paths, built, shortcut);
    console.log(`${updating ? 'Updated' : 'Installed'} MQTT Nexus ${pkg.version} at ${paths.app}`);
    if (paths.launcher) console.log(`Launcher: ${paths.launcher}`);
  } finally {
    if (shortcut) rmSync(shortcut, { force: true });
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  try {
    install();
  } catch (error) {
    console.error('Local installation failed:', error.message);
    process.exitCode = 1;
  }
}
