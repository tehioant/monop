#!/bin/sh
set -eu
unset GIT_CONFIG GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML BETTERLEAKS_CONFIG BETTERLEAKS_CONFIG_TOML
for path in .betterleaksignore .gitleaksignore; do
  if [ -e "$path" ] || [ -L "$path" ]; then
    echo "Refusing local ignore file: $path" >&2
    exit 1
  fi
done
if git config --get-regexp '^diff\..*\.textconv$' >/dev/null; then
  printf '%s\n' 'Cannot scan: the Monop hook needs raw diffs, but Git textconv is configured.' >&2
  exit 1
else
  status=$?
  [ "$status" -eq 1 ] || exit "$status"
fi

# Read the staged policy, never a working-copy replacement.
policy=$(mktemp "${TMPDIR:-/tmp}/monop-policy.XXXXXXXX")
trap 'rm -f "$policy"' EXIT
git show :.betterleaks.toml > "$policy"
betterleaks git --staged --pre-commit --config "$policy" --redact --no-banner --ignore-gitleaks-allow
