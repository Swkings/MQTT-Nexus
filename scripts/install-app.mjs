#!/usr/bin/env node
// Install the working tree for the current user without reusing release artifacts.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appID, appName, buildApp, info, marker, product } from './build-app.mjs';

const script = fileURLToPath(import.meta.url);

export function installPaths(platform = process.platform, env = process.env, home = homedir()) {
  switch (platform) {
    case 'linux': {
      const data = env.XDG_DATA_HOME || join(home, '.local', 'share');
      if (!isAbsolute(data) || /[\r\n]/.test(data)) throw new Error('Expected an absolute XDG_DATA_HOME.');
      return {
        app: join(data, appName, 'app'),
        launcher: join(data, 'applications', appName + '.desktop'),
        command: join(home, '.local', 'bin', appName),
        executable: appName,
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
        app: join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', appName + '-local'),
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
Name=${product}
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

function isLocalApp(app, paths) {
  const id = join(app, paths.resources, marker);
  const entry = lstatSync(id, { throwIfNoEntry: false });
  if (entry) return entry.isFile() && readFileSync(id, 'utf8') === appID;
  // Updating a signed Mac bundle preserves the local marker outside its sealed resources.
  if (process.platform !== 'darwin') return false;
  const result = spawnSync('/usr/bin/xattr', ['-p', 'com.mqtt-nexus.local', app], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim() === appID;
}

function verifyApp(app, paths) {
  if (!lstatSync(app).isDirectory() || !isLocalApp(app, paths)
      || !lstatSync(join(app, paths.executable), { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Expected an installation managed by task install at ${app}.`);
  }
}

function installCommand({ command, app, executable }) {
  const target = join(app, executable);
  const bin = dirname(command);
  const existing = lstatSync(command, { throwIfNoEntry: false });
  if (existing) {
    // The path stays the same when the whole app directory is replaced.
    if (existing.isSymbolicLink() && resolve(bin, readlinkSync(command)) === target) return false;
    throw new Error(`Unmanaged command at ${command}. Move it before installing.`);
  }
  mkdirSync(bin, { recursive: true });
  symlinkSync(target, command);
  return true;
}

function reportCommand(command) {
  console.log(`Command: ${command}`);
  const restriction = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
  if (existsSync(restriction) && readFileSync(restriction, 'utf8').trim() === '1'
      && !existsSync(`/etc/apparmor.d/mqtt-nexus-local-${process.getuid()}`)) {
    console.warn('If WebKit fails with "bwrap: setting up uid map: Permission denied", run bash scripts/install-apparmor.sh as your desktop user.');
  }
  const check = spawnSync('/bin/sh', [
    '-c', 'test "$(command -v "$1")" -ef "$2"', 'sh', appName, command,
  ], { stdio: 'ignore' });
  if (check.status !== 0) {
    console.warn('Your PATH does not select this installation. Run the following line and add it to your shell profile.');
    console.warn('export PATH="$HOME/.local/bin:$PATH"');
  } else {
    console.log('If your shell cached an older command, run "hash -r" or open a new terminal.');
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
    let createdCommand = false;
    try {
      if (paths.command) createdCommand = installCommand(paths);
      if (shortcut) renameSync(shortcut, paths.launcher);
    } catch (error) {
      renameSync(paths.app, built);
      if (createdCommand) unlinkSync(paths.command);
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
    console.log(`${updating ? 'Updated' : 'Installed'} ${product} ${info.version} at ${paths.app}`);
    if (paths.launcher) console.log(`Launcher: ${paths.launcher}`);
    if (paths.command) reportCommand(paths.command);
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
