#!/usr/bin/env node

// Exercise the built renderer and the actual preload, without touching the user's
// saved brokers or connecting to any MQTT server.
import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
app.setPath('userData', mkdtempSync(join(tmpdir(), 'mqtt-nexus-ui-')));
app.disableHardwareAcceleration();

async function verify() {
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 780,
    webPreferences: {
      preload: join(root, 'dist-electron/preload.js'),
      partition: 'mqtt-nexus-test',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });
  await win.loadFile(join(root, 'dist/index.html'));
  const inspect = callback => win.webContents.executeJavaScript(`(${callback})()`);

  assert.deepEqual(await inspect(() => Object.keys(window.electronAPI.mqtt).sort()),
    ['connect', 'disconnect', 'execute', 'onEvent']);
  assert.deepEqual(await inspect(() => Object.keys(window.electronAPI.storage).sort()),
    ['cancelHistory', 'clear', 'configure', 'history', 'historyTopics', 'openFolder', 'read', 'settings']);
  const colors = await inspect(async () => {
    const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const collect = () => ['body', '#brokers', 'header', 'input[type="search"]'].map(selector =>
      getComputedStyle(document.querySelector(selector)).backgroundColor);
    await paint();
    const dark = collect();
    document.querySelector('[aria-label="Switch to light mode"]').click();
    await paint();
    return { dark, light: collect(), stored: JSON.parse(localStorage.getItem('mqtt_nexus_theme')) };
  });
  assert.deepEqual(colors.stored, { mode: 'light', overlay: 'opaque' });
  for (const [index, dark] of colors.dark.entries()) assert.notEqual(dark, colors.light[index]);

  await win.loadFile(join(root, 'dist/index.html'));
  assert.equal(await inspect(() => document.documentElement.classList.contains('theme-light')), true);
  assert.equal(await inspect(() => document.querySelector('header').textContent.includes('MQTT Nexus')), false);
  console.log('Passed preload, theme colors, reload persistence and compact toolbar checks.');
}

const timeout = setTimeout(() => {
  console.error('Timed out waiting for the built renderer.');
  app.exit(1);
}, 15_000);
verify().then(() => {
  clearTimeout(timeout);
  app.exit(0);
}, error => {
  console.error(error);
  app.exit(1);
});
