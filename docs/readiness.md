# Readiness

## Local agent readiness

From the repository root, run `node scripts/check-instructions.mjs` for diagnostics or `node scripts/check-readiness.mjs` for JSON. No install, service, network or model is needed. This is a local repository score, **not a full Atlas assessment** or a server health check. Each signal is worth one point:

- **Guides:** the root, app and server guides are present, and every discovered `AGENTS.md` is nonempty and passes the checks below.
- **Exact pins:** root `package.json` declares exact Node and npm versions.
- **Root scripts:** `lint`, `typecheck`, `test` and `build` have nonempty script definitions. This does not certify their behavior.

The [weekly workflow](../.github/workflows/readiness.yml) runs Mondays at 06:17 UTC or by manual dispatch. Anything below the fixed 3/3 baseline fails the run. Subscribe to Actions failures for notifications. Compare the `readiness.json` artifacts by commit in the Actions runs (90-day retention requested), including failed scores. Fix the failing signal and rerun locally before requesting another run. A setup failure can prevent report generation; inspect the run log in that case.

The checker follows the conventions in this checkout, not arbitrary Markdown or shell syntax:

- Inline local Markdown links and simple `#` heading fragments resolve from the guide. External URLs are not fetched. Backticked paths containing `.` or `/` are guide-relative except for repository-root `packages/` paths. Symlinks, `.git` and `node_modules` are not followed.
- Write commands as single backticked phrases or one per line in triple-backtick blocks. The checker looks up `npm run NAME`, `npm test` and `npm start` in the guide directory's manifest. For `node --test` it checks the test path and optional TAP reporter and literal anchored test-name prefix against top-level test declarations. Unrecognized commands fail; no documented command is executed.
- Run `node --test --test-reporter=tap scripts/check-instructions.test.mjs` for the offline fixtures.

## Server readiness and alerting

`GET /readyz` checks the same PostgreSQL client as the room server. `200` means the probe succeeded; `503` means the check failed or did not finish in time. The body does not include database or request details. Readiness is not a request trace or a substitute for checking whether the observer itself is running.

[The Prometheus rule](../ops/readiness/monop-alert.yml) and [fixture](../ops/readiness/monop-alert.test.yml) are **inactive**. They expect a `probe_success` metric from an HTTP probe of the approved `/readyz` target, labeled `job=monop-readiness,service=monop`. Sustained failure or loss of the metric for five minutes raises `MonopServerNotReady`. The rule drops endpoint labels and sends only the service name, fixed severity and fixed summary.

Check the rule without starting a service:

```sh
promtool check rules ops/readiness/monop-alert.yml
promtool test rules ops/readiness/monop-alert.test.yml
```

Before enabling monitoring, agree on the deployed target, an independent observer, and an existing maintainer notification destination. Confirm the probe avoids recording the body and strips endpoint details from notifications. Validate firing and recovery with synthetic test data before claiming the route works. No target, receiver, or credentials are configured here.

## View HTTP metrics locally

From the repository root, run `LOCAL_METRICS=1 npm run dev:room` for the [disposable loopback setup](../README.md#4-optional-run-an-online-room-locally). If you already have a dedicated local database configured, use:

```sh
NODE_ENV=development LOCAL_METRICS=1 npm start -w @atlas/server
```

In another terminal, run `curl -i http://127.0.0.1:3000/readyz` using the default host and port. Watch the server terminal for a `local_http` JSON line after each Fastify HTTP response. `requests` counts responses since startup and `meanMs` is their average elapsed time in milliseconds, including failed responses. These metrics do not measure WebSocket messages.

`dev:room` sets `NODE_ENV=development` itself. Both settings are required. Restart without `LOCAL_METRICS` to disable the viewer. It keeps only a count and a running duration total in memory, prints no request data or identifiers, and adds no endpoint or collector.
