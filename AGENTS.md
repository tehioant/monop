# Working on Atlas (Monop)

For UI or invite changes, see the [Expo client guide](packages/app/AGENTS.md). For room state, wire messages or diagnostics, see the [server guide](packages/server/AGENTS.md).

- **Setup:** Use the Node/npm pair pinned in the root `package.json`. Follow [README setup](README.md#1-set-up-the-checkout) from the repository root; the root lockfile owns workspace dependencies.
- **AI assistance:** Follow the [AI usage policy](docs/ai-usage.md) for approved tools and data, verification, and disclosure.
- **Fast checks:** Use [focused verification](.agents/skills/monop-focused-verification/SKILL.md) to choose code or docs checks. For code, run `npm run lint` and `npm run typecheck` from the root, and test one operation or state transition on prepared inputs; mock external systems. Keep existing CI timeouts and meaningful assertions.
- **Full suite:** Root `npm test` and the GitHub `check` job include real Postgres and full-game journeys. Run these only with explicit approval for that delivery. Use a disposable loopback database, never shared data. Read the [CI workflow](.github/workflows/ci.yml) before publishing: both a branch push and a PR can run the full suite. Production access, hosted Expo builds, and release are separate decisions.
- **Game changes:** Shared rules live in `packages/engine`; `packages/bots` and the room server use them. For online games the room server owns state; change authoritative rules there or in the engine, not only in the Expo client. Use [README run instructions](README.md#3-run-solo-in-the-ios-simulator) to distinguish solo from online rooms.
- **Native builds, accounts, telemetry:** Read [build setup](docs/builds.md) for simulator/device/Metro or EAS work, [accounts](docs/account.md) for sign-in and privacy, and [telemetry](docs/telemetry.md) for analytics or crash reporting. Verify only the runtime paths relevant to the change; a passing Node check isn't evidence of device or hosted behavior.
