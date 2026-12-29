#!/bin/sh
# Stop the backup dashboard. A backup that is running is not cut off: then it stays on.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || PATH="$PWD/.node/bin:$PATH"
exec node stop.mjs
