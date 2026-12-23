#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  ''|--desktop) exec wails3 dev ;;
  --browser) exec npm --prefix frontend run dev ;;
  -h|--help) echo "Usage: scripts/start.sh [--desktop | --browser]" ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac
