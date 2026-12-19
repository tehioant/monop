# Monop (Atlas)

Atlas is a set-collection card game. This npm workspace contains:

| Workspace | Role |
| --- | --- |
| `packages/app` | Expo/React Native app for solo games and online rooms |
| `packages/server` | WebSocket room server; stores online game state in PostgreSQL |
| `packages/engine` | Shared TypeScript rules and game state |
| `packages/bots` | AI opponents used by the app and room server |

## 1. Set up the checkout

Select [Node.js v26.9.0](https://nodejs.org/en/blog/release/v26.9.0) from the official Node.js distribution. It bundles **npm 11.19.1**. Use that npm on your `PATH` rather than a separately upgraded global npm.

```sh
git clone https://github.com/tehioant/monop.git
cd monop
node --version  # v26.9.0
npm --version   # 11.19.1
npm run check:toolchain
npm ci --ignore-scripts
```

Install from the repository root so npm uses the shared lockfile and links the workspaces. The local install follows the [build notes](docs/builds.md) and intentionally skips install-time lifecycle scripts. The full [CI job](.github/workflows/ci.yml) uses plain `npm ci`, which allows those scripts.

### Opt in to the local pre-commit hook

After npm setup, review [the pins](.mise.toml) and [hook commands](lefthook.yml). Put [mise](https://mise.jdx.dev/) on Git’s PATH, including GUI clients. In a trusted primary clone:

```sh
mise trust
mise install
mise run bootstrap
```

Bootstrap installs only missing `pre-commit` and `commit-msg` launchers. It leaves existing hooks, redirected hook paths and linked worktrees alone. Check skip messages. Installed launchers are shared across worktrees; use a separate clone if other branches lack this setup. To check tools without installing hooks, run `mise exec -- sh .githooks/bootstrap.sh --check`.

Migrating from Gitleaks? If `git config --show-scope --get core.hooksPath` reports **local** `.githooks` and you own that setting, check shared worktrees first. Run `git config --local --unset core.hooksPath`, then bootstrap. Do not remove inherited or custom settings. The legacy path blocks commits until migrated.

- Betterleaks scans the staged diff with [built-in rules](.betterleaks.toml), redaction and no inline exceptions. Local ignore files and Git text converters block scanning. This is not a history scan or a replacement for GitHub push protection.
- ShellCheck checks staged `.sh` files. Oxlint and Prettier check staged workspace JavaScript and TypeScript under `src`, `test` and `scripts`. No files are rewritten. Fix formatting with `npm run format -- <file>` and re-stage only intended changes. Lefthook skips these quality checks during merges and rebases. Betterleaks runs through `pre-commit`, not on automatic merges (`pre-merge-commit`). Rebase instead of committing a conflicted merge.
- Use unscoped Conventional Commit titles with a lowercase description (`fix: preserve pending payments`, `feat!: change the protocol`). Hooks run offline. After pin changes, review and install new versions before committing.

[Renovate](docs/dependency-security.md) proposes updates on GitHub, not during commits.

## 2. Run focused checks

Run `npm run test:focused` for a quick, service-free sample across all four workspaces. It does not replace the targeted checks below or the full CI suite. See [test timing and flakes](docs/flaky-tests.md), [agent readiness](docs/readiness.md) and [server recovery](docs/server-recovery.md).

From the repository root:

```sh
npm run lint
npm run typecheck

# Engine: toll rules
node --test packages/engine/test/toll.test.ts
# App: invite parser
node --test --test-name-pattern='native invite intake' packages/app/test/invite-link.test.ts
# Server: account-removal route with an in-memory store
node --test --test-name-pattern='^authenticated account removal' packages/server/test/account-routes.test.ts
```

`npm run lint` runs Oxlint and the pinned Fallow CLI. In workspace source, engine can't depend on other workspaces; bots can import engine; server can import both; app can import both and the server's public protocol, not its internals. This checks resolved static edges, not arbitrary computed module names. Test code is outside these zones.

Oxlint limits workspace source to 500 lines per file and 150 per function. Lower the two file limits in `.oxlintrc.json` as those files shrink. Only `Table` and `rate` have inline function exceptions. Fallow checks for unused dependencies. For inconsistent test results, [compare saved CI attempts](docs/flaky-tests.md) instead of retrying.

New dead files, unused exports, unused locals and strict duplicate blocks (100 tokens and 8 lines) fail lint. The function limits are 20 cyclomatic and 30 cognitive complexity. Duplication and complexity exclude tests. The `.fallow-debt.json` and `.fallow-health.json` files record existing findings by identity, not a budget for new ones. Review removals with `node_modules/.bin/fallow baselines prune --help`; don't regenerate allowances to make lint green. The staged hook isn't a substitute for this whole-project check.

For local server diagnostics see [HTTP metrics](docs/readiness.md#view-http-metrics-locally).

These checks don't need PostgreSQL, the room server, or a simulator. Don't use root `npm test` for routine edits: it runs all workspace suites, including tests that create and drop real PostgreSQL databases, start a room server, and play through full games with scripted clients. Select a focused test relevant to your change instead.

### Check dependency advisories

With the pinned Node/npm toolchain, run `npm run check:advisories` from the root. The command sends only deduplicated package names and exact versions from the root `package-lock.json` to the public npm Bulk Advisory endpoint. It includes public-registry entries throughout the lock, including all workspaces, dev dependencies and optional dependencies, regardless of npm workspace or omit settings. It skips local packages, links, entries marked private, and dependencies without a public npm source such as other registries, Git, files and embedded bundles. The lockfile cannot distinguish public from access-restricted packages that use the same npm registry URL; do not run the command on locks containing access-restricted npmjs.org dependencies.

Output contains counts only: the number of public npm name/version pairs checked and the number of directly affected package names, grouped by each name's highest reported severity. It does not calculate meta-vulnerabilities. Exit `0` means no direct findings in that scope, `1` means findings, and `2` means the lock or registry result could not be validated. There is no fallback request. The command does not install dependencies or run their scripts and remains manual, not a CI gate.

### Build the mobile bundles and format selected files

From the repository root, after the locked install:

```sh
npm run build
npm run format -- packages/app/src/account/config.ts
```

`npm run build` runs a local production Expo/Metro export of minified JavaScript and assets for **iOS and Android** into the ignored `packages/app/dist/` directory. It uses a POSIX shell (use WSL on Windows), limits Metro to two workers, and disables network access through Expo, Expo CLI telemetry, and `.env` loading and `EXPO_PUBLIC_*` inlining. It does not build web or native binaries, use EAS, or start services. The room server has no build step: `npm start -w @atlas/server` runs `node src/main.ts` directly.

`npm run format -- <file> [...]` writes only the files you pass to Prettier (or files matched by any directory or glob you pass). There is no default repository-wide scope; pass the specific source files you want to format, not generated output.

### Reproduce a CI job locally

Use the [focused checks above](#2-run-focused-checks) for routine changes. To reproduce the service-free `lint` job, which also builds the mobile bundles, use a clean Linux x86-64 checkout with `curl`, `sha256sum` and `tar`. From the root, `node scripts/lint-recipe.mjs` refreshes just the block below from CI without running it.

<!-- lint-recipe:start -->
```sh
(
  set -e
  tool=$(mktemp -d "${TMPDIR:-/tmp}/actionlint.XXXXXX")
  curl --fail --silent --show-error --location --max-time 30 \
    https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
    --output "$tool/actionlint.tar.gz"
  echo "8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8  $tool/actionlint.tar.gz" | sha256sum --check
  tar -xzf "$tool/actionlint.tar.gz" -C "$tool" actionlint
  "$tool/actionlint"
  npm run check:toolchain
  npm ci --ignore-scripts
  node scripts/check-instructions.mjs
  node --test --test-reporter=tap scripts/check-instructions.test.mjs scripts/check-flakes.test.mjs scripts/test-focused.test.mjs scripts/level5/*.test.mjs
  npm run lint
  node scripts/generate-api-reference.mjs --check
  coverage_dir=$(mktemp -d "${TMPDIR:-/tmp}/monop-coverage.XXXXXX")
  node scripts/check-focused-coverage.mjs "$coverage_dir/reports"
  npm run build
)
```
<!-- lint-recipe:end -->

The `check` job is separate. Only reproduce it with explicit approval for the full suite. Export `DATABASE_URL` for a disposable PostgreSQL 18 instance on `127.0.0.1`; see the [local database setup](#4-optional-run-an-online-room-locally). The test helper requires a PostgreSQL URL with explicit user, password, port and database, without query options or fragments. It no longer falls back to the development database. A loopback address can still be a tunnel; verify the [development boundary](docs/account.md#development-isolation) first. The test user must be able to create and drop test databases. Do not use shared or production databases. Unlike the service-free job, `npm ci` here enables install scripts.

```sh
(
  set -e
  : "${DATABASE_URL:?Export DATABASE_URL for the disposable loopback database}"
  npm run check:toolchain
  npm ci
  npm run typecheck
  npm test
)
```

## 3. Run solo in the iOS Simulator

On macOS, set up Xcode, its command-line tools, and an iOS Simulator runtime as described in [Expo's local build guide](https://docs.expo.dev/guides/local-app-development/). After the root install, build and launch the project's development client on the simulator:

```sh
cd packages/app  # from the repository root
npx expo run:ios
```

This builds and installs the native debug app and starts Metro. It doesn't request a hosted EAS build or use the physical-device build profiles. For later JS/TS-only sessions, run this from `packages/app` and press `i` to open the installed client:

```sh
npx expo start --dev-client
```

From the root after the first native build, `npm run dev:ios` starts Metro and opens the installed development client. Inspect the simulator with `xcrun simctl io booted screenshot atlas.png` from outside the checkout (one simulator booted). Confirm the home screen shows **Solo game**.

Choose **Solo game** to play against bots on the simulator. Solo doesn't need the room server, PostgreSQL, or account configuration.

## 4. Optional: run an online room locally

For a **disposable** session on macOS/Linux with PostgreSQL 18 tools (`initdb`, `pg_ctl`) on PATH, run `npm run dev:room` from the root as a non-root user. This creates a fresh loopback cluster on port 55432 and starts the server on 3000 without inherited account or database settings. Leave both ports free. From another terminal inspect `curl --fail --max-time 3 http://127.0.0.1:3000/readyz` (expect HTTP 200). Ctrl-C stops the session and removes its data. Use the steps below instead if you need persistence.

Only for online development, use a dedicated local PostgreSQL database. The example below uses PostgreSQL 18 (as CI does) with `initdb`, `pg_ctl`, and `createdb` already on your `PATH`. In a separate shell, as your normal user, initialize the scratch cluster once. When prompted, use `local-dev-only` for this throwaway cluster (not a shared or production password):

```sh
initdb -D "$HOME/.atlas-postgres" --username=atlas --auth=scram-sha-256 --pwprompt &&
  pg_ctl -D "$HOME/.atlas-postgres" -l "$HOME/.atlas-postgres/server.log" -o '-h 127.0.0.1 -p 55432' start &&
  createdb -h 127.0.0.1 -p 55432 -U atlas -W atlas
```

On later sessions, use just the `pg_ctl ... start` command if the cluster is stopped. From the repository root, keep the room server running in the foreground:

```sh
HOST=127.0.0.1 PORT=3000 DATABASE_URL='postgres://atlas:local-dev-only@127.0.0.1:55432/atlas' npm start -w @atlas/server
```

The server creates its tables on startup. The simulator on the same Mac uses `ws://127.0.0.1:3000/ws` by default. If overriding `EXPO_PUBLIC_SERVER_URL` in the ignored `packages/app/.env.local`, include `/ws` and reload the app. Choose **Play online** to create or join a room as a guest. This loopback setup isn't for physical devices or provider sign-in.

When done, stop the room server with `Ctrl-C`, then run `pg_ctl -D "$HOME/.atlas-postgres" stop` to stop the scratch cluster without deleting its data.

## More docs

- [Atlas glossary](GLOSSARY.md)
- Architecture decisions: [game authority](docs/adr/0001-game-authority.md), [room protocol](docs/adr/0002-versioned-room-protocol.md), [opt-in app telemetry](docs/adr/0003-opt-in-app-telemetry.md)
- [Contribution, agent attribution, and review](docs/contributing.md)
- [Generated API reference](docs/api-reference.md) and [server readiness and alerting](docs/readiness.md)
- [Development and internal preview builds for physical devices](docs/builds.md)
- [Accounts, sign-in and privacy](docs/account.md)
- [App telemetry](docs/telemetry.md)
