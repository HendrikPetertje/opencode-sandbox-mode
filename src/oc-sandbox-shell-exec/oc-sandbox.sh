# oc-sandbox: run a command from your own terminal in the OpenCode sandbox of the project you are in.
#
#   oc-sandbox -- pnpm start:dev
#   oc-sandbox -- MY_VAR=foo pnpm test      (your environment isn't passed on; give variables like this)
#   oc-sandbox                              (a shell inside the sandbox)
#
# Install: add this to ~/.zshrc or ~/.bashrc (zsh and bash), with the path of this file:
#   source ~/.config/opencode/configured-plugins/sandbox-mode/src/oc-sandbox-shell-exec/oc-sandbox.sh
# Needs bun, or node 24 or newer.

if [ -n "${ZSH_VERSION:-}" ]; then
  eval '_oc_sandbox_dir="${${(%):-%x}:A:h}"'
elif [ -n "${BASH_VERSION:-}" ]; then
  _oc_sandbox_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
fi

oc-sandbox() {
  if command -v bun >/dev/null 2>&1; then
    bun "$_oc_sandbox_dir/cli.ts" "$@"
  elif command -v node >/dev/null 2>&1; then
    node "$_oc_sandbox_dir/cli.ts" "$@"
  else
    echo "oc-sandbox: needs bun or node 24+" >&2
    return 127
  fi
}
