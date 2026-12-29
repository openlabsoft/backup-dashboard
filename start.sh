#!/bin/sh
# Start the backup dashboard on Linux or a Mac. The port is in settings.json. The first start installs and builds.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)'; then
  echo "Node.js 24 or newer is needed, and it was not found."
  echo "Install the LTS version from https://nodejs.org and run this again."
  exit 1
fi
exec node start.mjs
