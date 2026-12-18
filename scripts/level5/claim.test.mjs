import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claim } from "../ops-claim.mjs";
test("private reservations survive retry; unsafe state fails closed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "events-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(claim(dir, "review-42"), true);
  assert.equal(claim(dir, "review-42"), false);
  assert.throws(() => claim(dir, "../wrong"));
  chmodSync(dir, 0o755);
  assert.throws(() => claim(dir, "review-43"));
});
