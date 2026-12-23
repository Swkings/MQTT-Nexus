#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildFrontend, buildNative, info, root } from './build-app.mjs';
import { releaseAssets, repository } from './release-assets.mjs';

const script = fileURLToPath(import.meta.url);
const output = join(root, 'release');

export function releaseTargets(host, arch, appimage = true) {
  const platforms = host === 'linux' ? ['linux', 'windows'] : [host === 'win32' ? 'windows' : host];
  return platforms.map(target => ({ target, arch, appimage: target === 'linux' && appimage }));
}

// Match the native runners in build-desktop.yml.
export const workflowTargets = [
  ...releaseTargets('linux', 'amd64'),
  ...releaseTargets('darwin', 'arm64'),
];

export function collectPackages(dir, version, targets) {
  const files = targets.flatMap(({ target, arch, appimage }) => {
    const names = releaseAssets(version, arch);
    if (target === 'linux') return [names.deb, names.rpm, names.gz, ...(appimage ? [names.appimage] : [])];
    if (target === 'windows') return [names.portable, names.setup];
    if (target === 'darwin') return [names.dmg, names.zip];
    throw new Error(`Unsupported platform: ${target}`);
  }).sort();
  const sums = files.map(name => {
    const file = join(dir, name);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || !stat.size) throw new Error(`Missing or empty release package: ${name}`);
    return createHash('sha256').update(readFileSync(file)).digest('hex') + '  ' + name;
  });
  writeFileSync(join(dir, 'SHA256SUMS'), sums.join('\n') + '\n', { flag: 'wx' });
  return [...files, 'SHA256SUMS'];
}

function buildPackages(appimage) {
  const arch = process.env.GOARCH || (process.arch === 'x64' ? 'amd64' : process.arch);
  const targets = releaseTargets(process.platform, arch, appimage);
  mkdirSync(output, { recursive: true });
  const stage = mkdtempSync(join(output, '.release-'));
  try {
    buildFrontend();
    for (const target of targets) buildNative(stage, target);
    const names = collectPackages(stage, info.version, targets);
    const dest = join(output, 'v' + info.version);
    mkdirSync(dest, { recursive: true });
    for (const name of names) renameSync(join(stage, name), join(dest, name));
    console.log('Release packages:', dest);
    return names.map(name => join(dest, name));
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function main() {
  const { values } = parseArgs({ options: {
    all: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    'no-appimage': { type: 'boolean' },
    artifacts: { type: 'string' },
  } });
  const dryRun = values['dry-run'];
  if (values.artifacts === '') throw new Error('--artifacts requires a directory.');
  if (values.all && values.artifacts) throw new Error('Choose either --all or --artifacts.');
  if ((values.all || values.artifacts) && values['no-appimage']) {
    throw new Error('--no-appimage is only supported for local builds.');
  }
  const sha = git('rev-parse', 'HEAD');
  if (values.all) {
    const ref = git('branch', '--show-current') || git('describe', '--tags', '--exact-match');
    const args = ['workflow', 'run', 'build-desktop.yml', '--repo', repository,
      '--ref', ref, '-f', 'publish_sha=' + sha];
    console.log(`Build Linux, Windows and macOS for v${info.version} from ${ref} (${sha}).`);
    if (dryRun) return console.log('Dry run: gh', ...args);
    execFileSync('gh', args, { stdio: 'inherit' });
    console.log(`Follow the release at https://github.com/${repository}/actions/workflows/build-desktop.yml`);
    return;
  }
  const dir = values.artifacts && resolve(values.artifacts);
  const files = dir
    ? collectPackages(dir, info.version, workflowTargets).map(name => join(dir, name))
    : buildPackages(!values['no-appimage']);
  execFileSync(process.execPath, [join(root, 'scripts/publish-release.mjs'),
    '--target', sha, ...(dryRun ? ['--dry-run'] : []), '--files', ...files], { stdio: 'inherit' });
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  try {
    main();
  } catch (error) {
    console.error('Release failed:', error.message);
    process.exitCode = 1;
  }
}
