#!/bin/sh
set -eu
if [ "${1:-}" != --clean ]; then
  exec env -i PATH="$PATH" LOCAL_METRICS="${LOCAL_METRICS:-0}" TMPDIR="${TMPDIR:-/tmp}" sh "$0" --clean
fi
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/atlas-room.XXXXXXXX")
cluster=$scratch/data
cleanup() {
  if [ -f "$cluster/postmaster.pid" ]; then
    pg_ctl -D "$cluster" -m fast -w stop || return 1
  fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

password=$(node -p "require('node:crypto').randomBytes(24).toString('hex')")
printf '%s\n' "$password" > "$scratch/password"
initdb -D "$cluster" -U atlas --auth=scram-sha-256 --pwfile="$scratch/password"
rm "$scratch/password"
pg_ctl -D "$cluster" -l "$scratch/postgres.log" -o "-h 127.0.0.1 -p 55432 -k ''" -w start

NODE_ENV=development HOST=127.0.0.1 PORT=3000 \
  DATABASE_URL="postgres://atlas:$password@127.0.0.1:55432/postgres" \
  node packages/server/src/main.ts
