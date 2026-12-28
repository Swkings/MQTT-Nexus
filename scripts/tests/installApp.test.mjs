import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { activate, desktopEntry, installPaths } from '../install-app.mjs';

test('online installers and their download links use the develop branch', () => {
  const guide = readFileSync(new URL('../../docs/ONLINE_INSTALL.md', import.meta.url), 'utf8');
  for (const extension of ['sh', 'ps1', 'bat']) {
    const name = `install-online.${extension}`;
    const script = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    assert.match(script, /^git clone .*--branch develop https:\/\/github\.com\/Swkings\/MQTT-Nexus\.git mqtt-nexus\b/m, name);
    assert.ok(guide.includes(`https://raw.githubusercontent.com/Swkings/MQTT-Nexus/develop/scripts/${name}`), name);
  }
});

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'mqtt-local-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const paths = installPaths('linux', { XDG_DATA_HOME: join(base, 'data') }, join(base, 'home'));
  const command = join(base, 'home', '.local', 'bin', 'mqtt-nexus');
  assert.equal(paths.command, command);
  const launcher = paths.launcher;
  mkdirSync(dirname(paths.app), { recursive: true });
  mkdirSync(dirname(launcher), { recursive: true });
  function install(version, failShortcut = false, payload = version) {
    const built = join(base, version);
    const resources = join(built, paths.resources);
    const shortcut = join(base, version + '.desktop');
    mkdirSync(resources, { recursive: true });
    writeFileSync(join(resources, 'mqtt-nexus-local.id'), 'com.mqtt-nexus.app');
    writeFileSync(join(built, paths.executable), payload, { mode: 0o755 });
    if (!failShortcut) writeFileSync(shortcut, desktopEntry(paths) + '# ' + version);
    return activate(process.platform === 'linux' ? paths : { ...paths, command: undefined }, built, shortcut);
  }
  return { base, app: paths.app, executable: join(paths.app, paths.executable), launcher, command, install };
}

const linuxOnly = { skip: process.platform !== 'linux' };

test('the AppArmor preview grants userns only for the installed executable', linuxOnly, t => {
  const base = mkdtempSync(join(tmpdir(), 'mqtt profile-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../install-apparmor.sh', import.meta.url));
  function preview(data) {
    const app = join(data, 'mqtt-nexus', 'app');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, 'mqtt-nexus'), '', { mode: 0o755 });
    return execFileSync('bash', [script, '--print'], {
      encoding: 'utf8', env: { ...process.env, XDG_DATA_HOME: data }, stdio: 'pipe',
    });
  }
  const policy = preview(base);
  const name = `mqtt-nexus-local-${process.getuid()}`;
  assert.ok(policy.includes(`profile ${name} "${base}/mqtt-nexus/app/mqtt-nexus" flags=(unconfined) {\n  userns,\n}`));
  assert.equal(policy.match(/^profile /gm)?.length, 1);
  for (const unsafe of ['*', '{one,two}', 'a"b', 'a\nb', '@{HOME}']) {
    assert.throws(() => preview(join(base, unsafe)), /Unsupported AppArmor path/);
  }
});

test('the Linux command takes precedence on PATH, follows upgrades and can be repaired', linuxOnly, t => {
  const { base, command, executable, install } = fixture(t);
  const result = join(base, 'result');
  const env = { PATH: `${dirname(command)}:${base}`, HOME: join(base, 'home') };
  const script = version => `#!/bin/sh\necho ${version} > "$1"\n`;
  function run() {
    execFileSync('mqtt-nexus', [result], { env, stdio: 'ignore' });
    return readFileSync(result, 'utf8').trim();
  }
  writeFileSync(join(base, 'mqtt-nexus'), script('system'), { mode: 0o755 });
  assert.equal(run(), 'system');
  for (const version of ['v1', 'v2', 'v3']) {
    if (version === 'v3') rmSync(command);
    install(version, false, script(version));
    assert.equal(readlinkSync(command), executable);
    assert.equal(run(), version);
  }
});

test('updates preserve third-party commands, including dangling links', linuxOnly, t => {
  const { base, command, launcher, executable, install } = fixture(t);
  install('v1');
  rmSync(command);
  writeFileSync(command, 'unrelated');
  assert.throws(() => install('v2'), /Unmanaged command/);
  assert.equal(readFileSync(command, 'utf8'), 'unrelated');
  rmSync(command);
  const other = join(base, 'missing');
  symlinkSync(other, command);
  assert.throws(() => install('v3'), /Unmanaged command/);
  assert.equal(readlinkSync(command), other);
  assert.equal(readFileSync(executable, 'utf8'), 'v1');
  assert.match(readFileSync(launcher, 'utf8'), /# v1$/);
});

test('a failed first launcher install leaves no dangling Linux command', linuxOnly, t => {
  const { app, command, install } = fixture(t);
  assert.throws(() => install('v1', true), { code: 'ENOENT' });
  assert.equal(lstatSync(command, { throwIfNoEntry: false }), undefined);
  assert.equal(existsSync(app), false);
});

test('a local update replaces the entire bundle and shortcut while keeping user files', t => {
  const { app, executable, launcher, install } = fixture(t);
  const data = join(dirname(app), 'history.jsonl');
  writeFileSync(data, 'message');
  assert.equal(install('v1'), false);
  writeFileSync(join(app, 'obsolete'), 'old');
  assert.equal(install('v2'), true);
  assert.equal(existsSync(join(app, 'obsolete')), false);
  assert.equal(readFileSync(executable, 'utf8'), 'v2');
  assert.match(readFileSync(launcher, 'utf8'), /# v2$/);
  assert.equal(readFileSync(data, 'utf8'), 'message');
});

test('a marked legacy installation can be upgraded in place', t => {
  const { app, launcher, executable, install } = fixture(t);
  const resources = join(app, 'resources');
  mkdirSync(resources, { recursive: true });
  writeFileSync(join(resources, 'mqtt-nexus-local.id'), 'com.mqtt-nexus.app');
  writeFileSync(join(resources, 'app.asar'), 'legacy');
  writeFileSync(executable, 'legacy');
  writeFileSync(launcher, '[Desktop Entry]\nStartupWMClass=MQTT-Nexus\nX-MQTT-Nexus-Local=true\n');

  assert.equal(install('native'), true);
  assert.equal(readFileSync(executable, 'utf8'), 'native');
  assert.equal(existsSync(join(resources, 'app.asar')), false);
  assert.match(readFileSync(launcher, 'utf8'), /^StartupWMClass=com\.mqtt-nexus\.app$/m);
});

test('failure to replace the launcher restores the previous application', t => {
  const { executable, launcher, install } = fixture(t);
  install('v1');
  assert.throws(() => install('v2', true), { code: 'ENOENT' });
  assert.equal(readFileSync(executable, 'utf8'), 'v1');
  assert.match(readFileSync(launcher, 'utf8'), /# v1$/);
});

test('an existing, unrelated desktop launcher is preserved', t => {
  const { app, launcher, install } = fixture(t);
  writeFileSync(launcher, 'manual installation');
  assert.throws(() => install('v1'), /Unmanaged launcher/);
  assert.equal(existsSync(app), false);
  assert.equal(readFileSync(launcher, 'utf8'), 'manual installation');
});

test('a missing executable or invalid local installation marker prevents replacement', t => {
  const { app, executable, install } = fixture(t);
  install('v1');
  const marker = join(app, 'resources', 'mqtt-nexus-local.id');
  writeFileSync(marker, 'unrelated');
  assert.throws(() => install('v2'), /managed by/);
  assert.equal(readFileSync(executable, 'utf8'), 'v1');
  writeFileSync(marker, 'com.mqtt-nexus.app');
  rmSync(executable);
  assert.throws(() => install('v3'), /managed by/);
  assert.equal(existsSync(executable), false);
});

test('install refuses unrelated directories and directory links', t => {
  const { base, app, install } = fixture(t);
  mkdirSync(app);
  assert.throws(() => install('v1'), /managed by/);
  rmSync(app, { recursive: true });
  symlinkSync(join(base, 'v1'), app, 'junction');
  assert.throws(() => install('v2'), /managed by/);
});

test('local installs use per-user paths and quote the Linux desktop command', () => {
  const home = join(tmpdir(), 'Mock user 100%');
  const paths = installPaths('linux', {}, home);
  assert.equal(paths.app, join(home, '.local', 'share', 'mqtt-nexus', 'app'));
  assert.match(desktopEntry(paths), /Exec=".*Mock user 100%%.*mqtt-nexus" %U/);
  assert.match(desktopEntry(paths), /^StartupWMClass=com\.mqtt-nexus\.app$/m);
  assert.throws(() => installPaths('linux', { XDG_DATA_HOME: 'relative' }, home), /absolute/);
  assert.equal(installPaths('darwin', {}, home).app, join(home, 'Applications', 'MQTT Nexus.app'));
  assert.equal(installPaths('win32', { LOCALAPPDATA: home }).app, join(home, 'Programs', 'mqtt-nexus-local'));
});
