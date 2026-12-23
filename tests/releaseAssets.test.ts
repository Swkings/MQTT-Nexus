import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { collectPackages, releaseTargets, workflowTargets } from '../scripts/release';
import { selectAssets } from '../scripts/release-assets.js';

test('upload selects only matching native packages for the exact release version', () => {
  const selected = [
    'MQTT-Nexus-1.3.0-linux-amd64.gz',
    'MQTT-Nexus-1.3.0-linux-arm64.gz',
    'MQTT-Nexus-1.3.0-linux-amd64.deb',
    'MQTT-Nexus-1.3.0-linux-arm64.rpm',
    'MQTT-Nexus-1.3.0-linux-amd64.AppImage',
    'MQTT-Nexus-1.3.0-darwin-arm64.dmg',
    'MQTT-Nexus-1.3.0-darwin-arm64.zip',
    'MQTT-Nexus-Portable-1.3.0-amd64.exe',
    'MQTT-Nexus-Setup-1.3.0-arm64.exe',
  ];
  const ignored = [
    'MQTT-Nexus-1.3.0-linux-amd64.tar.gz',
    'MQTT-Nexus-1.3.0-linux-386.gz',
    'MQTT-Nexus-1.3.0.AppImage',
    'MQTT-Nexus-1.3.0-linux-amd64.deb.blockmap',
    'MQTT-Nexus-1.3.0-beta-linux-amd64.deb',
    'MQTT-Nexus-11.3.0-darwin-arm64.zip',
    'MQTT-Nexus-Portable-1.3.0.exe',
    'latest.yml',
  ];
  assert.deepEqual(selectAssets([...selected, ...ignored], '1.3.0'), selected.sort());
});

function staging(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'mqtt release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const linux = ['AppImage', 'deb', 'gz', 'rpm'].map(ext => `MQTT-Nexus-2.0.1-linux-amd64.${ext}`);
const windows = ['Portable', 'Setup'].map(kind => `MQTT-Nexus-${kind}-2.0.1-amd64.exe`);
const darwin = ['dmg', 'zip'].map(ext => `MQTT-Nexus-2.0.1-darwin-arm64.${ext}`);

test('local release selects only the current host targets and their updates', t => {
  for (const [targets, packages] of [
    [releaseTargets('linux', 'amd64'), [...linux, ...windows]],
    [releaseTargets('linux', 'amd64', false), [...linux.slice(1), ...windows]],
    [releaseTargets('win32', 'amd64'), windows],
    [releaseTargets('darwin', 'arm64'), darwin],
    [workflowTargets, [...linux, ...windows, ...darwin]],
  ] as const) {
    const dir = staging(t);
    for (const name of [...linux, ...windows, ...darwin, 'MQTT-Nexus-1.2.0-linux-amd64.gz']) {
      writeFileSync(join(dir, name), name);
    }
    const files = collectPackages(dir, '2.0.1', targets);
    assert.deepEqual(files, [...packages].sort().concat('SHA256SUMS'));
    const expected = [...packages].sort().map(name =>
      createHash('sha256').update(name).digest('hex') + '  ' + name + '\n');
    assert.equal(readFileSync(join(dir, 'SHA256SUMS'), 'utf8'), expected.join(''));
  }
});

test('release stops before writing checksums when a platform is missing or incomplete', t => {
  const dir = staging(t);
  for (const name of [...linux, ...windows]) writeFileSync(join(dir, name), 'data');
  assert.throws(() => collectPackages(dir, '2.0.1', workflowTargets), /darwin-arm64/);
  writeFileSync(join(dir, windows[1]), '');
  assert.throws(() => collectPackages(dir, '2.0.1', releaseTargets('linux', 'amd64')), /empty.*Setup/);
  assert.equal(existsSync(join(dir, 'SHA256SUMS')), false);
});
