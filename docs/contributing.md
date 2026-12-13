# Contribution and review

## Agent attribution

Use the optional PR note to disclose material agent assistance: name the tool, its contribution, and what the human author checked. Leave it out if not applicable. For example: “Hermes Agent drafted the ADRs; I checked the statements against the source and verified the links.” The human author owns the change and its verification. Agent output is not approval; omit prompts, logs and other material that may contain private data.

## Current enforcement

GitHub readback on 2026-12-13 for `tehioant/monop`: the active `Main required CI checks` ruleset (`29331388`) requires `check` and `lint` on `main`. No PR or reviewer requirement, force-push restriction, or deletion restriction appeared in the effective branch rules; classic branch protection was not configured. See the [CI workflow](../.github/workflows/ci.yml) for job steps and triggers. [CODEOWNERS](../.github/CODEOWNERS) declares ownership in this tree; it does not itself require an approval. `@tehioant` is the sole maintainer and collaborator at that readback.

For dependency update policy and code-scanning triage, see [dependency security](dependency-security.md).

## Proposed risk-based review (not enforced)

- **Routine** (prose, scoped fixes): use the [focused verification skill](../.agents/skills/monop-focused-verification/SKILL.md) and record results and skips. The maintainer can review their own change; do not require a second reviewer for routine work.
- **Higher risk** (game authority or wire compatibility, account/private data or telemetry, dependencies/build/CI/permissions): state the risk, targeted evidence and rollback plan in the PR. Ask for independent human review when a qualified reviewer is available. If none is available, mark it as solo review; the maintainer may split or defer the change or explicitly record why proceeding is justified. Never count the author or an agent as an independent approver.

This proposal does not add rules or waive existing approval boundaries. Do not configure a mandatory independent or CODEOWNER approval without an eligible reviewer and an explicit maintainer decision.

## Issue triage and branch cadence

Proposed labels: `area:app` (mobile), `area:server` (rooms and accounts), `area:game` (engine and bots), and `area:repo` (docs, tooling and CI). Use one primary area. Add `priority:next` or `priority:later` only when the maintainer explicitly schedules or defers the issue. Keep existing labels, including `release-blocker`; `ready-for-agent` is not a priority.

Keep branches scoped to one delivery. During an active cycle, record when each branch started and when its PR merged. Use those observations to review time to integration instead of creating empty commits to meet a cadence.
