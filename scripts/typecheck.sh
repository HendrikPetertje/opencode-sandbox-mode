#!/bin/sh
# Type-checks the plugin with tsc in a throwaway podman container, so nothing is installed on the host or in the
# plugin folder. OpenCode loads the TypeScript directly and Bun doesn't check types, so this is the only type check.
#
#   sh scripts/typecheck.sh
#
# Versions follow the recipe of the auto-mode plugin (solid-js 1.9, not 2.x). Override with environment variables:
#   TYPECHECK_IMAGE   the container image (default docker.io/library/node:24)
#   OPENCODE_PLUGIN   the @opencode/plugin version (default 2.3.2, what ~/.config/opencode/package.json uses)
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)
image=${TYPECHECK_IMAGE:-docker.io/library/node:24}
plugin=${OPENCODE_PLUGIN:-2.3.2}

exec podman run --rm -e "OPENCODE_PLUGIN=$plugin" -v "$here":/src:ro "$image" sh -c '
  set -eu
  mkdir /work && cd /work
  tar -C /src --exclude=.git --exclude=node_modules -cf - . | tar -xmf -
  npm init -y >/dev/null
  npm install --no-audit --no-fund --loglevel=error \
    "@opencode/plugin@$OPENCODE_PLUGIN" @opentui/core @opentui/solid "solid-js@1.9" \
    typescript @types/node @types/bun
  npx tsc -p tsconfig.json
  echo "typecheck: ok"
'
