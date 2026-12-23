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
import { appName, info, root } from './metadata.mjs';
import { architectures, releaseAssets } from './release-assets.mjs';

const script = fileURLToPath(import.meta.url);
const assets = join(root, 'build');
const iconPNG = join(assets, 'appicon.png');
const iconICO = join(assets, 'windows', 'icon.ico');
const host = process.platform === 'win32' ? 'windows' : process.platform;
export { appName, info, root };
export const product = info.productName;
export const appID = info.productIdentifier;
export const marker = 'mqtt-nexus-local.id';

function run(program, args, options = {}) {
  execFileSync(program, args, { cwd: root, stdio: 'inherit', ...options });
}

export function buildFrontend() {
  // Binding generation must load the host's Go packages during a cross-build.
  const env = { ...process.env };
  delete env.GOOS;
  delete env.GOARCH;
  delete env.CGO_ENABLED;
  run('wails3', ['task', 'common:build:frontend'], { env });
}

function writeXML(template, destination) {
  const xml = readFileSync(join(assets, template), 'utf8').replace(/\$\{(\w+)\}/g, (_, key) => {
    const value = info[key];
    if (typeof value !== 'string') throw new Error(`Unknown metadata field ${key} in ${template}`);
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  });
  writeFileSync(destination, xml);
}

function windowsResources(dir, arch) {
  const manifest = join(dir, 'wails.exe.manifest');
  writeXML('windows/wails.exe.manifest', manifest);
  const versionInfo = join(dir, 'info.json');
  writeFileSync(versionInfo, JSON.stringify({
    fixed: { file_version: info.version, product_version: info.version },
    info: { '0000': {
      ProductName: product, CompanyName: info.companyName, FileDescription: info.description,
      ProductVersion: info.version, FileVersion: info.version,
    } },
  }));
  const resource = join(dir, 'resources.syso');
  run('wails3', ['generate', 'syso', '-arch', arch, '-out', resource, '-info', versionInfo,
    '-icon', iconICO, '-manifest', manifest]);
  // Go links .syso files from the main package directory. Never replace a pre-existing file.
  const target = join(root, `mqtt_nexus_windows_${arch}.syso`);
  copyFileSync(resource, target, constants.COPYFILE_EXCL);
  return target;
}

function macBundle(app) {
  const contents = join(app, 'Contents');
  copyFileSync(join(assets, 'darwin', 'icons.icns'), join(contents, 'Resources', 'icon.icns'));
  writeXML('darwin/Info.plist', join(contents, 'Info.plist'));
  run('codesign', ['--force', '--sign', '-', app]);
}

function packageLinux(dir, output, binary, arch, appimage) {
  const names = releaseAssets(info.version, arch);
  const icon = join(dir, appName + '.png');
  const desktop = join(dir, appName + '.desktop');
  copyFileSync(iconPNG, icon);
  copyFileSync(join(assets, 'linux', 'desktop'), desktop);
  copyFileSync(binary, join(dir, appName));
  // Local and portable installs replace just the executable, leaving launchers and resources intact.
  writeFileSync(join(dir, names.gz), gzipSync(readFileSync(binary)));
  renameSync(join(dir, names.gz), join(output, names.gz));
  for (const format of ['deb', 'rpm']) {
    run('wails3', ['tool', 'package', '-name', appName, '-format', format,
      '-config', join(assets, 'linux', 'nfpm', 'nfpm.yaml'), '-out', dir], {
      cwd: dir, env: { ...process.env, GOARCH: arch, APP_VERSION: info.version },
    });
    renameSync(join(dir, appName + '.' + format), join(output, names[format]));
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
    renameSync(join(dir, `${appName}-${suffix}.AppImage`), join(output, names.appimage));
  }
}

function packageWindows(dir, installer, binary) {
  const flag = process.platform === 'win32' ? '/D' : '-D';
  const args = [flag + 'OUTPUT=' + installer, flag + 'BINARY=' + binary,
    flag + 'VERSION=' + info.version, join(assets, 'windows', 'nsis', 'project.nsi')];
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
export function buildApp(output, { local = false, package: bundle = false, appimage = false, dev = false } = {}) {
  const target = local ? host : process.env.GOOS || host;
  const arch = (!local && process.env.GOARCH) || (process.arch === 'x64' ? 'amd64' : process.arch);
  if (!dev) buildFrontend();
  return buildNative(output, { target, arch, local, bundle, appimage, dev });
}

// Multi-platform releases share the exact same embedded React bundle.
export function buildNative(output, { target, arch, local = false, bundle = true, appimage = false, dev = false }) {
  const windows = target === 'windows';
  const mac = target === 'darwin';
  if (!architectures.includes(arch) || !['windows', 'darwin', 'linux'].includes(target)) {
    throw new Error(`Unsupported desktop target ${target}/${arch}`);
  }
  if (!windows && target !== host) throw new Error(`Build ${target} on a ${target} host.`);
  if (dev && (bundle || local)) throw new Error('Development builds cannot be installed or packaged.');
  if (appimage && (!bundle || target !== 'linux')) throw new Error('Use --appimage with --package on Linux.');
  const names = releaseAssets(info.version, arch);
  const app = mac ? join(output, product + '.app') : output;
  const exe = local ? product + '.exe' : bundle ? names.portable : appName + '.exe';
  const binary = mac ? join(app, 'Contents', 'MacOS', product) : join(app, windows ? exe : appName);
  const resources = mac ? join(app, 'Contents', 'Resources') : join(app, 'resources');
  mkdirSync(dirname(binary), { recursive: true });
  if (mac || local) mkdirSync(resources, { recursive: true });
  if (local) {
    writeFileSync(join(resources, marker), appID, { flag: 'wx' });
    if (windows) copyFileSync(iconICO, join(resources, 'icon.ico'));
    if (target === 'linux') copyFileSync(iconPNG, join(resources, 'icon.png'));
  }

  const dir = mkdtempSync(join(output, '.package-'));
  let syso;
  try {
    if (windows) syso = windowsResources(dir, arch);
    const env = { ...process.env, GOOS: target, GOARCH: arch, CGO_ENABLED: windows ? '0' : '1' };
    if (mac) env.MACOSX_DEPLOYMENT_TARGET = '12.0';
    const flags = dev ? [] : ['-tags', 'production', '-trimpath', '-ldflags', windows ? '-s -w -H windowsgui' : '-s -w'];
    run('go', ['build', '-buildvcs=false', ...flags, '-o', binary, '.'], { env });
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
    options: { package: { type: 'boolean' }, appimage: { type: 'boolean' }, dev: { type: 'boolean' } },
  });
  buildApp(join(root, values.package ? 'release' : 'bin'), values);
}
