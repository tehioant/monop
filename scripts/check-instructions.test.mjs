import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
import { readiness } from "./check-readiness.mjs";
import { checkInstructions } from "./check-instructions.mjs";

test("documentation checks local paths and fragments, not examples", (t) => {
  const { root, write } = fixture(t);
  write(
    "README.md",
    "## 1. Setup!\n[doc](docs/a/b.md#hello-world) [lost](lost.md)",
  );
  write(
    "docs/a/b.md",
    [
      "## Hello World",
      "[setup](../../README.md#1-setup) [self](#hello-world)",
      "[bad](#gone) `packages/app/src/missing.ts` `./absent.md` `../../package.json`",
      "`[sample](not.md)` [off](https://example.org)",
      "~~~",
      "[example](missing.md)",
      "~~~",
      "```sh",
      "echo sample",
      "```",
    ].join("\n"),
  );
  assert.deepEqual(checkInstructions(root).errors, [
    "README.md:2: missing link: lost.md",
    "docs/a/b.md:3: missing heading: #gone",
    "docs/a/b.md:3: missing path: packages/app/src/missing.ts",
    "docs/a/b.md:3: missing path: ./absent.md",
  ]);
});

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
  write(
    "packages/app/package.json",
    JSON.stringify({ scripts: { lint: "exit 1" } }),
  );
  write(file, "`npm run lint`\n" + fenced(command));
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

test("readiness retains evidence for a regression against the full local baseline", (t) => {
  const { root, write } = fixture(t);
  const manifest = {
    engines: { node: "26.9.0" },
    packageManager: "npm@11.19.1",
    scripts: {
      lint: "exit 1",
      typecheck: "exit 1",
      test: "exit 1",
      build: "exit 1",
    },
  };
  write("package.json", JSON.stringify(manifest));
  const clean = readiness(root);
  assert.equal(clean.score, 3);
  assert.equal(clean.required, 3);
  assert.deepEqual(readiness(root), clean);
  write("AGENTS.md", "[broken](missing.md)");
  const cli = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "check-readiness.mjs")],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(cli.status, 1, cli.stderr);
  assert.match(cli.stderr, /regression: 2\/3/);
  const failure = JSON.parse(cli.stdout);
  assert.equal(failure.score, 2);
  assert.match(failure.instructions.errors[0], /missing.md/);
  delete manifest.scripts.typecheck;
  manifest.packageManager = "npm@latest";
  write("package.json", JSON.stringify(manifest));
  const drift = readiness(root);
  assert.equal(drift.score, 0);
  assert.deepEqual(drift.missingScripts, ["typecheck"]);
  assert.equal(drift.toolchain.packageManager, "npm@latest");
});
test("reference links, titles and repeated headings use local Markdown targets", (t) => {
  const { root, write } = fixture(t);
  write(
    "docs/page.md",
    [
      "# Title",
      "# Title",
      '[ok](#title-1 "example")',
      "[source][ref] [bad][lost] [missing][undefined]",
      '[ref]: ../README.md#1-setup "setup"',
      "[lost]: gone.md",
      "[bad](#title-2)",
    ].join("\n"),
  );
  assert.deepEqual(checkInstructions(root).errors, [
    "docs/page.md:4: missing reference: undefined",
    "docs/page.md:6: missing link: gone.md",
    "docs/page.md:7: missing heading: #title-2",
  ]);
});
test("a reference destination on the next line is checked at its definition", (t) => {
  const { root, write } = fixture(t);
  write(
    "docs/page.md",
    [
      "[guide][ref] [setup][ok] [empty][blank]",
      "[ref]:",
      "    missing.md",
      "[ok]:",
      '  ../README.md#1-setup "Setup"',
      "[blank]:",
      "",
      "```",
      "[example]:",
      "  fake.md",
      "```",
    ].join("\n"),
  );
  assert.deepEqual(checkInstructions(root).errors, [
    "docs/page.md:1: missing reference: blank",
    "docs/page.md:2: missing link: missing.md",
  ]);
});
