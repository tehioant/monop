import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { checkInstructions } from "./check-instructions.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "instructions-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write(
    "AGENTS.md",
    "[setup](README.md#1-setup) `packages/app` `package.json` `npm run lint` `npm test`",
  );
  write("README.md", "## 1. Setup!\n```sh\n# not a heading\n```");
  write(
    "package.json",
    JSON.stringify({ scripts: { lint: "exit 1", test: "exit 1" } }),
  );
  write(
    "packages/app/AGENTS.md",
    "[setup](../../README.md#1-setup) `src/app.ts`",
  );
  write("packages/app/src/app.ts", "");
  write("packages/server/AGENTS.md", "# Server\n[here](#server)");
  return { root, write };
}

test("checks nested guides, heading fragments and literal paths in their own directory", (t) => {
  const { root, write } = fixture(t);
  assert.deepEqual(checkInstructions(root).errors, []);
  write(
    "deep/other/AGENTS.md",
    "[broken](../../README.md#not-a-heading) [lost](missing.md)\n`src/gone.ts` `absent.json`",
  );
  const { errors } = checkInstructions(root);
  assert.equal(errors.length, 4);
  for (const [index, target] of [
    "#not-a-heading",
    "missing.md",
    "src/gone.ts",
    "absent.json",
  ].entries()) {
    assert.ok(
      errors[index].startsWith(`deep/other/AGENTS.md:${index < 2 ? 1 : 2}:`),
    );
    assert.ok(errors[index].includes(target));
  }
});

test("checks npm scripts and focused test commands without executing code", (t) => {
  const { root, write } = fixture(t);
  const file = "packages/app/AGENTS.md";
  const fenced = (command) => ["```sh", command, "```"].join("\n");
  const command =
    "node --test --test-reporter=tap --test-name-pattern='^invite link' test/example.test.ts";
  write(file, fenced(command));
  write(
    "packages/app/test/example.test.ts",
    `test('invite link works', () => {});`,
  );
  assert.deepEqual(checkInstructions(root).errors, []);
  for (const [sample, missing] of [
    ["`npm run constructor`", "constructor"],
    ["`npm run nonexistent`", "nonexistent"],
    [fenced(command.replace("invite link", "old name")), "old name"],
    [fenced(command.replace("example", "gone")), "gone.test.ts"],
    [fenced(command.replace("--test ", "--typo ")), "--typo"],
    [fenced("touch " + join(root, "executed")), "touch"],
    ["`npm run lint && touch " + join(root, "executed") + "`", "touch"],
  ]) {
    write(file, sample);
    const { errors } = checkInstructions(root);
    assert.equal(errors.length, 1, sample);
    assert.ok(errors[0].includes(missing), errors[0]);
    assert.equal(existsSync(join(root, "executed")), false);
  }
});

test("deleting or emptying a required guide is not a pass", (t) => {
  const { root, write } = fixture(t);
  rmSync(join(root, "packages/server/AGENTS.md"));
  write("AGENTS.md", "  ");
  const { errors } = checkInstructions(root);
  assert.ok(errors.some((error) => error.startsWith("AGENTS.md:")));
  assert.ok(
    errors.some((error) => error.startsWith("packages/server/AGENTS.md:")),
  );
});
