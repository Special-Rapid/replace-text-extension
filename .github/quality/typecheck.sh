#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

npm ci --ignore-scripts --no-audit --no-fund

npm run typecheck
