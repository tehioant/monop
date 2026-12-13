---
name: monop-focused-verification
description: Use for Monop changes. Verify the smallest safe slice.
---

# Focused verification

Maintainer: `@tehioant` (see [CODEOWNERS](../../../.github/CODEOWNERS)).

1. **Pick the boundary.** Read [AGENTS.md](../../../AGENTS.md) and list the changed paths. For prose or ownership edits, verify links, anchors, ownership patterns (if changed), and `git diff --check`. For code, name the affected workspace and one operation or state transition to exercise.
2. **Run the relevant checks.** For code, use the [pinned setup](../../../README.md#1-set-up-the-checkout) and the [existing focused checks](../../../README.md#2-run-focused-checks) from the root: lint, typecheck, and the smallest relevant service-free Node test file or case. Inspect test setup and helpers first; mock external systems. Check that the selected case actually ran.
3. **Record evidence and stop at the approval boundary.** Report the exact commands and results and what was skipped. Check the [CI triggers](../../../.github/workflows/ci.yml) before publishing: both a push and a PR can run the full suite, which requires explicit approval for the delivery under [AGENTS.md](../../../AGENTS.md). Local checks do not prove device or hosted behavior; follow the linked build or telemetry docs in AGENTS.md only for the relevant runtime path and within scope.
