import assert from "node:assert/strict";
import { test } from "node:test";
import { focusedStatus } from "./test-focused.mjs";

test("focused verdict preserves child failures and refuses missing, skipped or ambiguous results", () => {
  const stdout = "# tests 11\n# pass 11\n";
  assert.equal(focusedStatus({ status: 0, stdout }), 0);
  assert.equal(focusedStatus({ status: 2, stdout }), 2);
  assert.equal(focusedStatus({ status: null, stdout }), 1);
  for (const tap of [
    "",
    "# tests 10\n# pass 10",
    "# tests 11\n# pass 10",
    stdout + stdout,
  ]) {
    assert.throws(() => focusedStatus({ status: 0, stdout: tap }), /focused/);
  }
});
