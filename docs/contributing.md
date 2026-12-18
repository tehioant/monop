# Contribution and review

## Agent attribution

Follow the [AI usage policy](ai-usage.md) before sharing project material with an AI tool or submitting an AI-assisted change.

Complete the visible `Agent assistance:` line in every PR. For material assistance name the tool, its contribution and the checks a human actually performed. Say if checks are pending; never credit an agent's checks to a person. Use `none` only when there was no material assistance. Examples:

Agent assistance: Hermes Agent drafted the ADRs; I checked the statements against the source and verified the links.

Agent assistance: none

The human author owns the change and its verification. Omit prompts, logs and private data. Agent output is not approval. The same `check`, `lint` and risk-based review guidance applies either way.

## Reviewing PR outcomes

Run `node scripts/agent-outcomes.mjs` with read access through GitHub CLI. It uses GET only. Keep the JSON outside the checkout: the links identify PRs for verification, but the report omits authors, titles, bodies and review text. Run `node --test scripts/level5/agent-outcomes.test.mjs` for offline fixtures.

The report records the main SHA and UTC cutoff. It takes the latest 20 distinct PRs closed against main by that time (all if fewer), breaking ties by descending PR number. It excludes open PRs and known dependency accounts (Dependabot, Renovate, Greenkeeper and Snyk). GitHub metadata can change after closure; this is a snapshot, not historical reconstruction.

- **Attribution:** `field` means a visible field naming a recognized tool and contribution, `legacy` a standalone statement such as “Hermes Agent assisted with tests.”, and `trailer` a recognized tool in a final Co-authored-by, Assisted-by or Generated-by commit trailer. Only these count as assisted. A blank field is missing, not `none`. Conflicts and unrecognized field values are ambiguous. Check unusual wording manually; branch names and policy mentions are not disclosures.
- **Acceptance:** Divide merged by total within each group (`all` or `assisted`). An unmerged PR counts as rejected only with the `rejected` label; otherwise it is closed unmerged. A change request alone is not rejection.
- **Rework:** Count each affected PR once against the same group total. Look for a later merged PR in the sample with a standalone `Reverts #123`, `Fixes #123` or `Corrects #123` line, or a request for changes followed by approval of a different commit by closure. Reverts do not erase merges. Unlinked fixes, informal reviews and corrections outside the window can be missed. No match does not prove no rework.

**Baseline at `f3456cda1a0cc560d0ed1338b7a4e284a5e3247e`, 2026-12-18T21:48:06.084Z:** 13/13 merged overall, including 6/6 with assistance evidence. No unmerged closures or explicit rejections; observed rework was 0/13 overall and 0/6 assisted. Seven lacked evidence, zero explicitly said none and zero were ambiguous. There is no confirmed unassisted comparison group. These counts do not establish adoption, review quality or an effect on acceptance.

**Maintainer interpretation and decision: pending.** At the next full audit, repeat the report and check the linked merged PRs against the disclosure convention without rewriting old PRs. Record the review date, SHA, cutoff, interpretation and decision (including a reason for no action if applicable) alongside the sample. Do not rank contributors.

## Current enforcement

The active [GitHub ruleset for `main`](https://github.com/tehioant/monop/rules/29331388) requires `check` and `lint`, blocks force pushes and branch deletion, and has no bypass actors. It does not require a pull request or reviewer approval. Classic branch protection is not configured. See the [CI workflow](../.github/workflows/ci.yml) for job steps and triggers. [CODEOWNERS](../.github/CODEOWNERS) declares ownership; it does not itself require approval.

For dependency update policy and code-scanning triage, see [dependency security](dependency-security.md).

## Proposed risk-based review (not enforced)

- **Routine** (prose, scoped fixes): use the [focused verification skill](../.agents/skills/monop-focused-verification/SKILL.md) and record results and skips. The maintainer can review their own change; do not require a second reviewer for routine work.
- **Higher risk** (game authority or wire compatibility, account/private data or telemetry, dependencies/build/CI/permissions): state the risk, targeted evidence and rollback plan in the PR. Ask for independent human review when a qualified reviewer is available. If none is available, mark it as solo review; the maintainer may split or defer the change or explicitly record why proceeding is justified. Never count the author or an agent as an independent approver.

This proposal does not add rules or waive existing approval boundaries. Do not configure a mandatory independent or CODEOWNER approval without an eligible reviewer and an explicit maintainer decision.

## Issue triage and branch cadence

Proposed labels: `area:app` (mobile), `area:server` (rooms and accounts), `area:game` (engine and bots), and `area:repo` (docs, tooling and CI). Use one primary area. Add `priority:next` or `priority:later` only when the maintainer explicitly schedules or defers the issue. Keep existing labels, including `release-blocker`; `ready-for-agent` is not a priority.

Keep branches scoped to one delivery. During an active cycle, record when each branch started and when its PR merged. Use those observations to review time to integration instead of creating empty commits to meet a cadence.
