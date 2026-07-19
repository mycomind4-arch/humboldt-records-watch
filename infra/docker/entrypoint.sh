#!/bin/sh
set -eu

process_name="${1:-api}"
shift || true

case "$process_name" in
  api)
    exec pnpm --filter @records-watch/app-api exec tsx src/server.ts "$@"
    ;;
  bootstrap)
    exec pnpm --filter @records-watch/app-bootstrap exec tsx src/main.ts "$@"
    ;;
  scheduler)
    exec pnpm --filter @records-watch/app-scheduler exec tsx src/main.ts "$@"
    ;;
  worker-http)
    exec pnpm --filter @records-watch/app-worker-http exec tsx src/main.ts "$@"
    ;;
  worker-processing)
    exec pnpm --filter @records-watch/app-worker-processing exec tsx src/main.ts "$@"
    ;;
  web)
    exec pnpm --filter @records-watch/app-web start --hostname 0.0.0.0 --port 3000 "$@"
    ;;
  *)
    echo "Unknown Records Watch process: $process_name" >&2
    exit 64
    ;;
esac
