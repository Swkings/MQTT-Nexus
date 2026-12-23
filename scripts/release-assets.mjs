export const repository = 'Swkings/MQTT-Nexus';
export const architectures = ['amd64', 'arm64'];

export function releaseAssets(version, arch) {
  const linux = `MQTT-Nexus-${version}-linux-${arch}`;
  const mac = `MQTT-Nexus-${version}-darwin-${arch}`;
  return {
    gz: linux + '.gz',
    deb: linux + '.deb',
    rpm: linux + '.rpm',
    appimage: linux + '.AppImage',
    dmg: mac + '.dmg',
    zip: mac + '.zip',
    portable: `MQTT-Nexus-Portable-${version}-${arch}.exe`,
    setup: `MQTT-Nexus-Setup-${version}-${arch}.exe`,
  };
}

// Keep legacy packages, updater metadata and neighbouring versions out of the upload.
export function selectAssets(names, version) {
  const expected = new Set(architectures.flatMap(arch => Object.values(releaseAssets(version, arch))));
  return names.filter(name => expected.has(name)).sort();
}
