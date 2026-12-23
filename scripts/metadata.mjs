import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const appName = 'mqtt-nexus';

// Metadata is read on the host even when the requested binary targets another OS.
const env = { ...process.env };
delete env.GOOS;
delete env.GOARCH;
export const info = JSON.parse(execFileSync('go', ['run', './scripts/metadata.go'], {
  cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
}));
