#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import {
  constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { architectures, releaseAssets } from './release-assets.js';

const script = fileURLToPath(import.meta.url);
export const root = resolve(dirname(script), '..');
const assets = join(root, 'scripts', 'packaging');
const icons = join(root, 'public', 'icons');
export const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
export const product = 'MQTT Nexus';
export const appID = 'com.mqtt-nexus.app';
export const marker = 'mqtt-nexus-local.id';

function run(program, args, options = {}) {
  execFileSync(program, args, { cwd: root, stdio: 'inherit', ...options });
}

export function buildFrontend() {
  const shell = process.platform === 'win32';
  if (!existsSync(join(root, 'node_modules'))) run('npm', ['ci'], { shell });
  run('npm', ['run', 'build'], { shell });
}

function windowsResources(dir, arch) {
  const info = join(dir, 'info.json');
  writeFileSync(info, JSON.stringify({
    fixed: { file_version: pkg.version, product_version: pkg.version },
    info: { '0000': { ProductName: product, ProductVersion: pkg.version, FileDescription: pkg.description } },
  }));
  const resource = join(dir, 'resources.syso');
  run('wails3', ['generate', 'syso', '-arch', arch, '-out', resource, '-info', info,
    '-icon', join(icons, 'icon.ico'), '-manifest', join(assets, 'windows.manifest')]);
  // Go links .syso files from the main package directory. Never replace a pre-existing file.
  const target = join(root, `mqtt_nexus_windows_${arch}.syso`);
  copyFileSync(resource, target, constants.COPYFILE_EXCL);
  return target;
}

function macBundle(app) {
  const contents = join(app, 'Contents');
  copyFileSync(join(icons, 'icon.icns'), join(contents, 'Resources', 'icon.icns'));
  writeFileSync(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleName</key><string>${product}</string>
  <key>CFBundleExecutable</key><string>${product}</string>
  <key>CFBundleIdentifier</key><string>${appID}</string>
  <key>CFBundleShortVersionString</key><string>${pkg.version}</string>
  <key>CFBundleVersion</key><string>${pkg.version}</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`);
  run('codesign', ['--force', '--sign', '-', app]);
}

function packageLinux(dir, output, binary, arch, appimage) {
  const names = releaseAssets(pkg.version, arch);
  const icon = join(dir, 'mqtt-nexus.png');
  const desktop = join(dir, 'mqtt-nexus.desktop');
  copyFileSync(join(root, 'public', 'icon.png'), icon);
  copyFileSync(join(assets, 'mqtt-nexus.desktop'), desktop);
  copyFileSync(binary, join(dir, pkg.name));
  // Local and portable installs replace just the executable, leaving launchers and resources intact.
  writeFileSync(join(dir, names.gz), gzipSync(readFileSync(binary)));
  renameSync(join(dir, names.gz), join(output, names.gz));
  for (const format of ['deb', 'rpm']) {
    run('wails3', ['tool', 'package', '-name', pkg.name, '-format', format,
      '-config', join(assets, 'nfpm.yaml'), '-out', dir], {
      cwd: dir, env: { ...process.env, GOARCH: arch, APP_VERSION: pkg.version },
    });
    renameSync(join(dir, pkg.name + '.' + format), join(output, names[format]));
  }
  if (appimage) {
    const build = join(dir, 'build');
    const suffix = arch === 'arm64' ? 'aarch64' : 'x86_64';
    if (process.env.LINUXDEPLOY_APPIMAGE) {
      mkdirSync(build, { recursive: true });
      copyFileSync(process.env.LINUXDEPLOY_APPIMAGE, join(build, `linuxdeploy-${suffix}.AppImage`));
    }
    run('wails3', ['generate', 'appimage', '-binary', binary, '-icon', icon,
      '-desktopfile', desktop, '-builddir', build, '-outputdir', dir]);
    renameSync(join(dir, `${pkg.name}-${suffix}.AppImage`), join(output, names.appimage));
  }
}

function packageWindows(dir, installer, binary) {
  const flag = process.platform === 'win32' ? '/D' : '-D';
  const args = [flag + 'OUTPUT=' + installer, flag + 'BINARY=' + binary,
    flag + 'VERSION=' + pkg.version, join(assets, 'windows.nsi')];
  try {
    run('makensis', args);
  } catch (error) {
    if (error.code !== 'ENOENT' || process.platform !== 'linux' || !existsSync('/usr/bin/apt-get')) throw error;
    // Cross-build on Debian/Ubuntu without installing system packages or running maintainer scripts.
    console.log('Downloading NSIS into the temporary build directory...');
    run('/usr/bin/apt-get', ['download', 'nsis', 'nsis-common'], { cwd: dir });
    for (const file of readdirSync(dir).filter(name => name.endsWith('.deb'))) {
      run('/usr/bin/dpkg-deb', ['--extract', join(dir, file), dir]);
    }
    run(join(dir, 'usr/bin/makensis'), args, {
      env: { ...process.env, NSISDIR: join(dir, 'usr/share/nsis') },
    });
  }
}

// Local installs build directly in an isolated staging directory. Never select the newest
// file from release/ since it might contain packages from an earlier build.
export function buildApp(output, { local = false, package: bundle = false, appimage = false } = {}) {
  const host = process.platform === 'win32' ? 'windows' : process.platform;
  const target = local ? host : process.env.GOOS || host;
  const arch = (!local && process.env.GOARCH) || (process.arch === 'x64' ? 'amd64' : process.arch);
  buildFrontend();
  return buildNative(output, { target, arch, local, bundle, appimage });
}

// Multi-platform releases share the exact same embedded React bundle.
export function buildNative(output, { target, arch, local = false, bundle = true, appimage = false }) {
  const host = process.platform === 'win32' ? 'windows' : process.platform;
  const windows = target === 'windows';
  const mac = target === 'darwin';
  if (!architectures.includes(arch) || !['windows', 'darwin', 'linux'].includes(target)) {
    throw new Error(`Unsupported desktop target ${target}/${arch}`);
  }
  if (!windows && target !== host) throw new Error(`Build ${target} on a ${target} host.`);
  if (appimage && (!bundle || target !== 'linux')) throw new Error('Use --appimage with --package on Linux.');
  const names = releaseAssets(pkg.version, arch);
  const app = mac ? join(output, product + '.app') : output;
  const binary = mac ? join(app, 'Contents', 'MacOS', product) : windows
    ? join(app, local ? product + '.exe' : names.portable)
    : join(app, pkg.name);
  const resources = mac ? join(app, 'Contents', 'Resources') : join(app, 'resources');
  mkdirSync(dirname(binary), { recursive: true });
  if (mac || local) mkdirSync(resources, { recursive: true });
  if (local) {
    writeFileSync(join(resources, marker), appID, { flag: 'wx' });
    if (windows) copyFileSync(join(icons, 'icon.ico'), join(resources, 'icon.ico'));
    if (target === 'linux') copyFileSync(join(root, 'public', 'icon.png'), join(resources, 'icon.png'));
  }

  const dir = mkdtempSync(join(output, '.package-'));
  let syso;
  try {
    if (windows) syso = windowsResources(dir, arch);
    const flags = `-s -w -X main.version=${pkg.version}`;
    const env = { ...process.env, GOOS: target, GOARCH: arch, CGO_ENABLED: windows ? '0' : '1' };
    if (mac) env.MACOSX_DEPLOYMENT_TARGET = '12.0';
    run('go', ['build', '-tags', 'production', '-trimpath', '-buildvcs=false',
      '-ldflags', windows ? flags + ' -H windowsgui' : flags, '-o', binary, '.'], { env });
    if (mac) macBundle(app);
    console.log('Built', mac ? app : binary);
    if (!bundle) return app;
    if (mac) {
      run('ditto', ['-c', '-k', '--keepParent', app, join(output, names.zip)]);
      run('wails3', ['tool', 'package', '-format', 'dmg', '-name', product, '-out', output]);
      renameSync(join(output, product + '.dmg'), join(output, names.dmg));
    } else if (windows) packageWindows(dir, join(output, names.setup), binary);
    else packageLinux(dir, output, binary, arch, appimage);
    console.log('Packages written to', output);
    return app;
  } finally {
    if (syso) rmSync(syso, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  const { values } = parseArgs({
    options: { package: { type: 'boolean' }, appimage: { type: 'boolean' } },
  });
  buildApp(join(root, 'release'), values);
}
