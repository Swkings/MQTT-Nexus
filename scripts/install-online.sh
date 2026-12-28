#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  -h|--help) echo "Usage: scripts/install-online.sh [--web | --skip-build]"; exit 0 ;;
  ''|--web|--skip-build) ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac
if (( $# > 1 )); then echo 'Expected at most one option.' >&2; exit 2; fi

git clone --depth 1 --branch develop https://github.com/Swkings/MQTT-Nexus.git mqtt-nexus
bash mqtt-nexus/scripts/install.sh "$@"
