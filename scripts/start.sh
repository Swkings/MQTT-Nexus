#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  ''|--desktop) exec npm run desktop:dev ;;
  --browser) exec npm run dev ;;
  -h|--help) echo "Usage: scripts/start.sh [--desktop | --browser]" ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac
