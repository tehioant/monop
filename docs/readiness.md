# Server readiness and alerting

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
