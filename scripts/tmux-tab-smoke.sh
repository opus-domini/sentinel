#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p .work/tmp
exec node scripts/tmux-tab-smoke.mjs "$@"
