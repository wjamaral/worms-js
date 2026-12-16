#!/usr/bin/env bash
set -eu
npm ci --include=dev --ignore-scripts
npm --prefix realtime ci --include=dev
NEXT_PUBLIC_RENDER_URL=same-origin npm run build
npm --prefix realtime run build:render
