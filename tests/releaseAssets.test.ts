import assert from 'node:assert/strict';
import { test } from 'node:test';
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
