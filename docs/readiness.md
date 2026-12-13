# Server readiness and alerting

`GET /readyz` checks the same PostgreSQL client as the room server. `200` means the probe succeeded; `503` means the check failed or did not finish in time. The body does not include database or request details. Readiness is not a request trace or a substitute for checking whether the observer itself is running.

[The Prometheus rule](../ops/readiness/monop-alert.yml) and [fixture](../ops/readiness/monop-alert.test.yml) are **inactive**. They expect a `probe_success` metric from an HTTP probe of the approved `/readyz` target, labeled `job=monop-readiness,service=monop`. Sustained failure or loss of the metric for five minutes raises `MonopServerNotReady`. The rule drops endpoint labels and sends only the service name, fixed severity and fixed summary.

Check the rule without starting a service:

```sh
promtool check rules ops/readiness/monop-alert.yml
promtool test rules ops/readiness/monop-alert.test.yml
```

Before enabling monitoring, agree on the deployed target, an independent observer, and an existing maintainer notification destination. Confirm the probe avoids recording the body and strips endpoint details from notifications. Validate firing and recovery with synthetic test data before claiming the route works. No target, receiver, or credentials are configured here.
