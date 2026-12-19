#!/bin/sh
set -eu
unset GIT_CONFIG
for tool in betterleaks shellcheck lefthook; do
  "$tool" --version
done
for tool in oxlint prettier; do
  test -x "node_modules/.bin/$tool" || { echo 'Run npm ci --ignore-scripts first.' >&2; exit 1; }
done
lefthook validate
if [ "${1:-}" = --check ]; then exit 0; fi

# A launcher's location can be shared by unrelated checkouts.
root=$(pwd -P)
dirs=$(git rev-parse --path-format=absolute --git-dir --git-common-dir)
if [ "$dirs" != "$root/.git
$root/.git" ] || [ -L .git/hooks ]; then
  echo 'Hooks unchanged: install in a primary clone without redirected hooks.'
  exit 0
fi
if git config --get core.hooksPath >/dev/null; then
  echo 'Hooks unchanged: core.hooksPath is already configured.'
  exit 0
else
  test "$?" = 1 || exit 1
fi
set --
for hook in pre-commit commit-msg; do
  if [ -e ".git/hooks/$hook" ] || [ -L ".git/hooks/$hook" ]; then
    echo "Existing $hook unchanged; verify it manually."
  else
    set -- "$@" "$hook"
  fi
done
if [ "$#" -gt 0 ]; then lefthook install "$@"; fi
