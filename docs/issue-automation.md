# Issue automation (off by default)

These are operator entry points, not public webhook endpoints. Nothing here installs a listener, enables an agent, or changes [app telemetry](telemetry.md). Use a trusted, fixed checkout of reviewed main, never PR code. Do not put credentials in the checkout. The two operators need **separate** approvals and credentials.

## Request a review (#79)

Proposed trigger: the repository owner posts exactly `/monop review` on an open issue marked `ready-for-agent`. The label alone does nothing. Only a new, unedited owner comment less than five minutes old qualifies. One request per comment, not one per delivery.

Before enabling, agree the runner identity, hard quota, data access, maximum concurrency and revocation path. The runner must enforce those limits, disallow paid fallback, and isolate untrusted issue text from tools and credentials. If it cannot, leave this off. The requested operation is read-only review, not permission to change files, push, merge, or close issues.

An approved host can forward the numeric comment ID from a verified GitHub `issue_comment.created` delivery to `node scripts/dispatch-issue.mjs COMMENT_ID`. Verify the signature and repository **before** forwarding. With read-only GitHub access the command fetches current comment and issue state. Set `MONOP_REVIEW_RUNNER` to a trusted absolute executable outside the checkout and `MONOP_REVIEW_STATE` to the private directory below. The executable receives `review tehioant/monop ISSUE_NUMBER COMMENT_ID` without shell interpolation, with only a system PATH. It must start a bounded job and record its run ID within 30 seconds; rejection must exit nonzero. No payload text, credentials or command output are forwarded. A real accepted comment and matching runner record are still required for verification.

## Route app alerts (#80)

First inspect the approved Sentry project's existing GitHub integration to prevent double delivery. Obtain owner agreement for the project, the new-group and rising-frequency rules (including threshold and window), and the disclosure below. Do not enable a second route for an existing rule. Preserve the [telemetry decision](adr/0003-opt-in-app-telemetry.md); consent and crash collection remain separate work (#39 and #30).

Only an authenticated, approved adapter may feed `node scripts/route-alert.mjs` on private stdin. Verify the provider signature, source project and alert rule upstream. Pass just a small JSON object with `project` (configured string), `group` (decimal group ID string) and `trigger` (`new` or `rising`), never an event dump. Set `MONOP_ALERT_PROJECT` to that project and `MONOP_ALERT_STATE` to its own private directory. Use an issue-only GitHub identity limited to this repository.

Public output: one issue per group in `tehioant/monop`, assigned to `tehioant` per [CODEOWNERS](../.github/CODEOWNERS), label `area:app`, title “Investigate a new app error” or “Investigate a rising app error”, and fixed instructions to consult the private tracker. This discloses occurrence, category and approximate time. No group ID, Sentry URL, account, stack or raw text is published. If even that disclosure is unsafe, stop. Retain the returned verified issue number alongside the matching real notification privately. Do not force a crash.

## Delivery state

Use one durable, operator-owned 0700 directory per integration, outside the checkout, under trusted parents. All deliveries for that integration must share it. Reservations are atomic and intentionally survive ambiguous failures. If a call fails, reconcile the runner log or GitHub issue privately before clearing any reservation; never automatically retry a possible write. Disable the upstream trigger and revoke its credentials to stop. Local tests use prepared records and mocked external calls, not live delivery.
