#!/bin/sh
set -e
cd "$(dirname "$0")"
npm run build --silent
exec node dist/cli.js "$@"
