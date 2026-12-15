# Investigate a suspected flaky test

Keep the first failure. Do not retry until green, change the timeout, or infer a test failure from a red job. This offline report reads **already saved** GitHub Actions receipts; it cannot start CI, rerun a test, change a gate or file an issue.

## Compare saved attempts

Use the pinned Node version from the repository root. For each attempt, pair the complete attempt-specific Actions jobs API response (`jobs` and `total_count`) with the single numbered `*_check.txt` combined job log extracted from that same attempt’s logs ZIP. Use the root numbered file, not a per-step file. Keep originals and reports private outside the checkout: the report includes test titles. Do not share raw logs.

```sh
node scripts/check-flakes.mjs /private/42-1-jobs.json /private/42-1-check.txt \
  /private/42-2-jobs.json /private/42-2-check.txt
```

- `attempts` lists `run_id/run_attempt`, checkout SHA and case count. `failures` includes every attributed failure, even a lone or consistently failing case. Exit **1** means at least one test failed, not necessarily a flake. Exit **0** means only passes in the supplied evidence; it does not certify stability or the whole workflow.
- `suspects` requires both a pass and a failure in distinct completed attempts and distinct check jobs at the same full checkout SHA, Node/npm pair, workspace and exact case title. The reporter lacks file paths. Check the original evidence for renamed or ambiguous tests, runner drift, infrastructure failures, shared state and order dependence before blaming a test.
- Exit **2** rejects the batch without a verdict. Check each pair separately. The supported format is Monop `CI` / `check` on `ubuntu-latest`, checkout equal to the job head (not a different PR merge commit), verified tool pins, `Run npm test` starting in the recorded UTC second, and the canonical workspace command. All four workspace summaries must reconcile with unique pass/fail titles. Duplicate attempts, reused logs, incomplete or cancelled checks, skipped cases, ambiguous logs and unsupported reporter formats are not comparable. Investigate these separately; never count missing evidence as green.

To check the reporter itself: `node --test scripts/check-flakes.test.mjs` (synthetic fixtures only).

## Spot performance regressions

Pass the same command a batch of at least four saved attempts. `performance.comparedCases` is the number of cases compared for the newest test step by UTC start time. **Zero means no comparison**, not a clean performance result. The newest attempt must pass and have a unique start time. The baseline uses the three most recent earlier passes with the same verified Node/npm pair and exact workspace/title inventory, independent of reporter order. A tie across the baseline cutoff also prevents comparison. Unlike flake attribution, timing comparisons can span checkout SHAs.

`performance.regressions` lists cases taking **at least twice** their baseline median **and at least 100 ms longer**. Each row gives the current attempt and milliseconds, the baseline attempt IDs and median milliseconds; use `attempts` to look up revisions. These are investigation signals only: runner contention and case changes can affect timings. Do not sum concurrent case durations as job time. No timing result changes exit status or justifies a retry, skip or timeout change.

## Visible quarantine

No tests are quarantined. A suspicion is not permission to skip. Keep the failing check blocking and open a repair issue with the attempt IDs, revision, exact workspace/title, impact and a focused reproduction. Fix the cause first.

If a maintainer explicitly approves temporary quarantine, record it here in the same reviewed change: exact test, named owner, linked issue, reason, visible check and UTC expiry date. Keep the test running on every applicable change and show its original result separately; no silent skip, retry, blanket suppression or removal of other coverage. At expiry restore blocking status even if unresolved. For earlier re-entry, the owner documents the cause and fix, adds a deterministic regression, verifies the focused case and reviews independent passing evidence on the fixed revision. Restore the normal blocking check and remove the entry together, then close the issue. This policy grants no authorization to run the full suite.
