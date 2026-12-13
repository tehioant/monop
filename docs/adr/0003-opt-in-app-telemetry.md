# 0003: Keep app telemetry off by default and minimize data

**Recorded 2026-12-13 · Existing implementation**

Gate [game analytics](../../packages/app/src/telemetry/analytics.ts) and [JavaScript crash reporting](../../packages/app/src/telemetry/crash.ts) independently on [valid public HTTPS DSNs](../../packages/app/src/telemetry/dsn.ts) at bundle time. This is build configuration, not an in-app player consent switch. Analytics sends only start/finish observations with mode, win target and seat count as product fields, not player or room identifiers or gameplay history. Crash reports keep bounded error types, handling status and fixed-bundle stack coordinates while dropping raw error text, user context and attachments. Native capture stays off; it does not pass through the JavaScript filter.

This favors aggregate counts and basic crash diagnosis over player-level attribution and richer debugging. Online counts are per app observation, not unique matches. Public DSNs are not a place for secrets, and minimizing payloads does not hide transport metadata such as IP addresses. [Telemetry configuration and human acceptance](../telemetry.md#human-acceptance-not-run-by-the-local-source-check) covers installed-device and approved test-project checks; source inspection alone cannot establish those results or any production behavior.
