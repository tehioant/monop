import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Only prepared, service-free cases. Keep full workspace discovery in npm test.
const files = [
  "packages/app/test/analytics.test.ts",
  "packages/bots/test/decisions.test.ts",
  "packages/engine/test/payment-win.test.ts",
  "packages/server/test/account-ownership.test.ts",
  "packages/server/test/local-metrics.test.ts",
];
export function focusedStatus(result) {
  if (result.status !== 0) return result.status ?? 1;
  // Node can silently ignore an absent path when another file still matches.
  assert.deepEqual(
    result.stdout.match(/^# (?:tests|pass) \d+$/gm),
    ["# tests 11", "# pass 11"],
    "expected every focused case to pass",
  );
  return 0;
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2, "usage: node scripts/test-focused.mjs");
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=*", // no network, writes or child processes
      "--test",
      "--test-isolation=none",
      "--test-reporter=tap",
      "--test-timeout=10000",
      ...files,
    ],
    {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, NODE_OPTIONS: "", NODE_TEST_CONTEXT: undefined },
      encoding: "utf8",
    },
  );
  if (result.error) throw result.error;
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = focusedStatus(result);
}
