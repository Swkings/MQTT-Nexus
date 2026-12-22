#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
node node_modules/typescript/bin/tsc -p electron/tsconfig.json
node_modules/.bin/electron scripts/test-preload.js "$@"
