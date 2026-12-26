#!/usr/bin/env bash
# Usage: scripts/release.sh <patch|minor|major>
# Bumps package.json and gui/plugin.toml (the desktop manifest carries the version too), makes a GPG-signed release commit and a GPG-signed tag.
# Then pushes main and the tag atomically; the publish workflow only runs for the pushed tag.
set -euo pipefail

level="${1:-}"
case "$level" in
  patch | minor | major) ;;
  *)
    echo "usage: $0 <patch|minor|major>" >&2
    exit 1
    ;;
esac

cd "$(dirname "$0")/.."

[ "$(git branch --show-current)" = "main" ] || { echo "not on main" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "working tree is not clean" >&2; exit 1; }

git fetch origin main --tags --quiet
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "main is not in sync with origin/main" >&2; exit 1; }

bun run verify

npm version "$level" --no-git-tag-version >/dev/null
version="$(node -p "require('./package.json').version")"
tag="v$version"

if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
  git checkout -- package.json
  echo "tag $tag already exists" >&2
  exit 1
fi

sed -i.bak -E "s/^version = \".*\"/version = \"$version\"/" gui/plugin.toml
rm -f gui/plugin.toml.bak
grep -q "^version = \"$version\"" gui/plugin.toml || { echo "could not set the version in gui/plugin.toml" >&2; git checkout -- package.json gui/plugin.toml; exit 1; }

git add package.json gui/plugin.toml
git commit -S -m "release: $tag"
git tag -s "$tag" -m "$tag"

git verify-commit HEAD
git verify-tag "$tag"

echo
echo "Created signed commit and tag $tag. Pushing main and the tag."
git push --atomic origin main "$tag"
