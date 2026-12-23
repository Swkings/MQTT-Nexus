import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { info, root } from '../metadata.mjs';

const linux = { skip: process.platform !== 'linux' };
const script = fileURLToPath(new URL('../publish-release.mjs', import.meta.url));
const { version } = info;
const tag = 'v' + version;
const head = 'ab'.repeat(20);
const repo = 'Swkings/MQTT-Nexus';
const lookup = ['api', `repos/${repo}/commits/refs%2Ftags%2F${tag}`, '--jq', '.sha'];
const view = ['release', 'view', tag, '--repo', repo];

// Keep Go available for loading the app metadata without exposing the real GitHub CLI.
function isolatedEnv(dir, log) {
  const goRoot = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim();
  const { HOME, GOPATH, GOMODCACHE, GOCACHE, XDG_CACHE_HOME } = process.env;
  return { HOME, GOPATH, GOMODCACHE, GOCACHE, XDG_CACHE_HOME, PATH: dir + ':' + join(goRoot, 'bin'), LOG: log, HEAD: head };
}

test('release metadata comes from version.yaml and npm manages no app version', () => {
  const yaml = readFileSync(join(root, 'version.yaml'), 'utf8');
  assert.equal(version, yaml.match(/^version:[ \t]*['"]?([^\s'"]+)/m)?.[1]);
  const manifest = JSON.parse(readFileSync(join(root, 'frontend/package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(root, 'frontend/package-lock.json'), 'utf8'));
  for (const entry of [manifest, lock, lock.packages['']]) assert.equal(Object.hasOwn(entry, 'version'), false);
});

test('three-platform dispatch pins the current branch and commit and respects dry run', linux, t => {
  const dir = mkdtempSync(join(tmpdir(), 'mqtt dispatch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'calls');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'git'), `#!${process.execPath}
console.log(process.argv[2] === 'rev-parse' ? process.env.HEAD : 'develop');
`, { mode: 0o700 });
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.LOG, JSON.stringify(process.argv.slice(2)));
`, { mode: 0o700 });
  const release = fileURLToPath(new URL('../release.mjs', import.meta.url));
  const args = ['workflow', 'run', 'build-desktop.yml', '--repo', repo, '--ref', 'develop', '-f', 'publish_sha=' + head];
  for (const dryRun of [true, false]) {
    const result = spawnSync(process.execPath, [release, '--all', ...(dryRun ? ['--dry-run'] : [])], {
      encoding: 'utf8', env: isolatedEnv(dir, log),
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`for ${tag} from develop`));
    assert.equal(readFileSync(log, 'utf8'), dryRun ? '' : JSON.stringify(args));
    if (dryRun) assert.ok(result.stdout.includes('gh ' + args.join(' ')));
  }
});

function publish(t, remote, dryRun = false) {
  const dir = mkdtempSync(join(tmpdir(), 'mqtt upload-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, 'calls');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const args = process.argv.slice(2);
const { LOG, REMOTE, HEAD } = process.env;
require('node:fs').appendFileSync(LOG, JSON.stringify(args) + '\\n');
if (REMOTE === 'missing' && (args[0] === 'api' || args[1] === 'view')) {
  console.error(args[0] === 'api' ? 'No commit found for SHA' : 'release not found');
  process.exit(1);
}
if (args[0] === 'api') console.log(REMOTE === 'matching' ? HEAD : 'cd'.repeat(20));
`, { mode: 0o700 });

  const files = [join(dir, `MQTT-Nexus-${version}-linux-amd64.gz`), join(dir, 'SHA256SUMS')];
  for (const file of [...files, join(dir, `MQTT-Nexus-${version}-linux-amd64.deb`)]) writeFileSync(file, 'data');
  const result = spawnSync(process.execPath, [
    script, '--target', head, ...(dryRun ? ['--dry-run'] : []), '--files', ...files,
  ], { encoding: 'utf8', env: { ...isolatedEnv(dir, log), REMOTE: remote } });
  assert.ifError(result.error);
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { result, calls, files };
}

test('release dry run lists selected files without calling gh', linux, t => {
  const { result, calls } = publish(t, 'missing', true);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`release ${tag}:`));
  assert.match(result.stdout, /linux-amd64\.gz/);
  assert.match(result.stdout, /SHA256SUMS/);
  assert.doesNotMatch(result.stdout, /\.deb/);
  assert.deepEqual(calls, []);
});

test('release stops before uploading if the tag points to a different commit', linux, t => {
  const { result, calls } = publish(t, 'conflict');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /different commit/);
  assert.deepEqual(calls, [lookup]);
});

test('a missing tag creates the release at the requested commit with all files in one call', linux, t => {
  const { result, calls, files } = publish(t, 'missing');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, [lookup, view, [
    'release', 'create', tag, ...files, '--target', head, '--title', tag, '--generate-notes', '--repo', repo,
  ]]);
});

test('an existing matching release replaces only the selected packages and checksums', linux, t => {
  const { result, calls, files } = publish(t, 'matching');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, [lookup, view, ['release', 'upload', tag, ...files, '--repo', repo, '--clobber']]);
});
