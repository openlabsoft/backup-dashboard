#!/bin/sh
# Start the backup dashboard on Linux or a Mac. The port is in settings.json. The first start installs and builds.
# When Node.js 24 or Git is missing, install.sh gets it first.
cd "$(dirname "$0")" || exit 1
fits() { command -v node >/dev/null 2>&1 && node -e 'process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)' 2>/dev/null; }
# The one that install.sh put here.
fits || PATH="$PWD/.node/bin:$PATH"
export PATH
fits || { sh ./install.sh node; hash -r; }
if ! fits; then
  echo "Node.js 24 or later could not be installed. Download: https://nodejs.org"
  exit 1
fi
# On a Mac without the developer tools git is only a stand-in that asks for them.
if ! command -v git >/dev/null 2>&1 || { [ "$(command -v git)" = /usr/bin/git ] && [ "$(uname)" = Darwin ] && ! xcode-select -p >/dev/null 2>&1; }; then
  sh ./install.sh git || echo "Git could not be installed. The dashboard starts without it, but cannot be updated."
fi
exec node start.mjs
