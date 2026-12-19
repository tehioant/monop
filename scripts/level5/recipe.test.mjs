import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { refresh } from "../lint-recipe.mjs";

const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
const start = "<!-- lint-recipe:start -->";
const end = "<!-- lint-recipe:end -->";
const stale = `before $&\n${start}\nstale\n${end}\nafter $'`;

test("refresh writes only the recipe, in CI order, exactly once", () => {
  const writes = [];
  const save = (text) => writes.push(text);
  refresh(workflow, stale, save);
  assert.equal(writes.length, 1);
  const [text] = writes;
  assert.ok(text.startsWith(`before $&\n${start}\n`));
  assert.ok(text.endsWith(`\n${end}\nafter $'`));
  assert.doesNotMatch(text, /stale|RUNNER_TEMP|npm test/);
  const archive = workflow.match(/https:\/\/github.com\/rhysd\/actionlint\/releases\/download\/\S+/)[0];
  const checksum = workflow.match(/[a-f0-9]{64}  \$tool\/actionlint.tar.gz/)[0];
  assert.ok(text.includes(archive) && text.includes(checksum));
  assert.match(text, /actionlint_\d+\.\d+\.\d+_linux_amd64.*[a-f0-9]{64} .*sha256sum --check.*tar -xzf.*"\$tool\/actionlint".*check:toolchain.*npm ci --ignore-scripts.*check-instructions\.mjs.*node --test --test-reporter=tap .*scripts\/level5\/\*\.test\.mjs.*npm run lint.*generate-api-reference.*check-focused-coverage.*npm run build/s);
  refresh(workflow, text, save);
  assert.equal(writes.length, 1);
});

test("refuses ambiguous boundaries or unsupported lint steps before writing", () => {
  const writes = [];
  for (const text of [stale.replace(start, ""), stale.replace(end, ""), stale + end, end + start]) {
    assert.throws(() => refresh(workflow, text, value => writes.push(value)), /boundaries/);
  }
  for (const ci of [workflow.replace("npm run lint", "npm run lint; exit 0"),
    workflow.replace("sha256sum --check", "true"), workflow + "\n      - run: npm test\n",
    workflow.replace(/download\/v[\d.]+\//, "download/vinvalid/")]) {
    assert.throws(() => refresh(ci, stale, value => writes.push(value)), /Unsupported lint/);
  }
  assert.deepEqual(writes, []);
});
