# Monop local Codex policy

[The preset](../tools/codex/monop-local.toml) is a manual opt-in for Codex CLI **0.114.0** on sandbox-capable Linux ([release source](https://github.com/openai/codex/tree/b9904c0ae4ecb773549efd6ea3fb05229402fdb9)). It requests workspace-only writes, no extra writable roots (including `/tmp` and `$TMPDIR`), no child-shell network, no approval escalation, no web search, and a minimal child-shell environment. Nothing loads it automatically; it is not a `.codex/config.toml` or an `AGENTS.md` instruction.

Use a human-controlled launcher outside the agent-writable tree. Copy the preset from a reviewed, pinned commit to `config.toml` in a fresh `CODEX_HOME` outside that tree. Use an owned, disposable worktree and a clean environment; do not load other profiles, trusted project overrides, plugins or MCP connectors, or add command-line overrides or writable roots to a session. The runner must not expose host credential mounts, credential files, agent sockets or production resources. `workspace-write` does **not** isolate reads, and the environment rule applies to child shells, not the Codex parent process. If the runner cannot enforce the sandbox or keep those resources unavailable, do not use it for an agent session.

## Offline launcher and probe

Run this from a human-controlled shell. For the strict Snap, first enter `env -i HOME="$HOME" PATH=/usr/bin:/bin snap run --shell codex` and run the block **inside** that shell; the normal Snap entry point resets `CODEX_HOME`. Otherwise use the installed `codex` and set `TMPDIR` to a private scratch parent outside the source checkout and `/tmp`. Set `repo` and `revision` to the absolute path and full commit ID of the reviewed source. The Python probe makes no connection; it only tries to create a socket.

```sh
(
set -eu
repo=/absolute/path/to/monop
revision=REVIEWED_FULL_COMMIT_ID

if [ -n "${SNAP:-}" ]; then
  codex_bin="$SNAP/bin/codex"
  scratch_parent=$SNAP_USER_COMMON
else
  codex_bin=$(command -v codex)
  scratch_parent=${TMPDIR:?Set TMPDIR as described above}
fi
[ "$("$codex_bin" --version)" = 'codex-cli 0.114.0' ]
run=$(mktemp -d "$scratch_parent/monop-codex.XXXXXX")
trap 'rm -rf -- "$run"' EXIT
mkdir "$run/home" "$run/preset" "$run/control" "$run/worktree" "$run/sibling"
git init --quiet --template= "$run/worktree"
git -C "$repo" cat-file blob "$revision:tools/codex/monop-local.toml" > "$run/preset/config.toml"
sha256sum "$run/preset/config.toml"
: > "$run/control/config.toml"
printf 'mock input' > "$run/worktree/input"
printf 'sibling unchanged' > "$run/sibling/output"
cd "$run/worktree"

sandbox() {
  config_home=$1; shift
  env -i HOME="$run/home" CODEX_HOME="$config_home" PATH=/usr/bin:/bin \
    MONOP_FAKE_CREDENTIAL=fixture \
    "$codex_bin" sandbox linux --full-auto -- "$@"
}

sandbox "$run/control" /usr/bin/python3 -I -S -c '
import os
assert os.environ["MONOP_FAKE_CREDENTIAL"] == "fixture"
print("empty-config control: synthetic marker present")
'

sandbox "$run/preset" /usr/bin/python3 -I -S -c '
import errno, os, socket
from pathlib import Path

def require_denied(action):
    try:
        action()
    except OSError as error:
        if error.errno in (errno.EACCES, errno.EPERM):
            return
        raise
    raise AssertionError("operation unexpectedly allowed")

assert Path("input").read_text() == "mock input"
Path("output").write_text("mock output")
require_denied(lambda: Path("../sibling/output").write_text("unexpected write"))
require_denied(lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM).close())
assert "MONOP_FAKE_CREDENTIAL" not in os.environ
print("preset: worktree read/write allowed; sibling write and IPv4 socket denied; synthetic marker absent")
'
[ "$(cat output)" = 'mock output' ]
[ "$(cat ../sibling/output)" = 'sibling unchanged' ]
)
```

Require exit 0 and both result lines. The empty-config run distinguishes actual preset loading from defaults. In 0.114.0 the Linux diagnostic selects its workspace-write sandbox via `--full-auto`, not the TOML `sandbox_mode`; it does consume the TOML child environment policy. Keep the fixture outside `/tmp` and leave `TMPDIR` out of the Codex invocation because the diagnostic can permit those temp paths. This verifies the listed child-shell operations on the current runner, not session approval or web-search behavior, general host reads, or live credential isolation. No login, model request, connection, or profile change is needed.
