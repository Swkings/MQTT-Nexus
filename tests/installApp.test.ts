import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { activate, desktopEntry, installPaths } from '../scripts/install-app.js';

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'mqtt-local-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const paths = installPaths('linux', { XDG_DATA_HOME: base });
  const launcher = paths.launcher!;
  mkdirSync(dirname(paths.app), { recursive: true });
  mkdirSync(dirname(launcher), { recursive: true });
  function install(version: string, failShortcut = false) {
    const built = join(base, version);
    const resources = join(built, paths.resources);
    const shortcut = join(base, version + '.desktop');
    mkdirSync(resources, { recursive: true });
    writeFileSync(join(resources, 'mqtt-nexus-local.id'), 'com.mqtt-nexus.app');
    writeFileSync(join(built, paths.executable), version);
    if (!failShortcut) writeFileSync(shortcut, desktopEntry(paths) + '# ' + version);
    return activate(paths, built, shortcut);
  }
  return { base, app: paths.app, executable: join(paths.app, paths.executable), launcher, install };
}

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
  assert.throws(() => installPaths('linux', { XDG_DATA_HOME: 'relative' }), /absolute/);
  assert.equal(installPaths('darwin', {}, home).app, join(home, 'Applications', 'MQTT Nexus.app'));
  assert.equal(installPaths('win32', { LOCALAPPDATA: home }).app, join(home, 'Programs', 'mqtt-nexus-local'));
});
