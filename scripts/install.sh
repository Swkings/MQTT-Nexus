#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

mode=desktop
case "${1:-}" in
  '') ;;
  --web) mode=web ;;
  --skip-build) mode=skip ;;
  -h|--help) echo "Usage: scripts/install.sh [--web | --skip-build]"; exit 0 ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac
if (( $# > 1 )); then echo 'Expected at most one option.' >&2; exit 2; fi

npm --prefix frontend ci
case "$mode" in
  web) npm --prefix frontend run build ;;
  desktop) node scripts/install-app.mjs ;;
esac
