import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { stop } from "../codex-stop.mjs";

const event = { hook_event_name: "Stop", stop_hook_active: false, cwd: process.cwd() };
function fixture(status, response = { status: 0 }, input = JSON.stringify(event)) {
  const calls = [];
  const output = stop(input, (file, args, options) => {
    calls.push({ file, args, options });
    if (file === "git") return { status: 0, stdout: status };
    return response;
  });
  return { calls, output };
}

test("clean Stop reads Git without refreshing the index and allows completion", () => {
  const { calls, output } = fixture("");
  assert.deepEqual(output, {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, "git");
  for (const flag of ["--no-optional-locks", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"])
    assert.ok(calls[0].args.includes(flag));
});
test("guide changes run the validator once; failures block without reflecting untrusted data", () => {
  const files = " M packages/app/AGENTS.md\0?? docs/x;run.md\0M  README.md\0";
  const { calls, output } = fixture(files);
  assert.deepEqual(output, {});
  assert.equal(calls.length, 2);
  assert.equal(calls[1].file, process.execPath);
  assert.deepEqual(calls[1].args, ["--permission", "--allow-fs-read=*", "scripts/check-instructions.mjs"]);
  assert.equal(calls[1].options.shell, false);
  for (const status of [1, null]) {
    const result = fixture(files, { status, stderr: "untrusted" }).output;
    assert.equal(result.decision, "block");
    assert.match(result.reason, /check-instructions\.mjs/);
    assert.doesNotMatch(result.reason, /untrusted|;run/);
  }
});
test("mixed package edits select only fixed service-free checks and reject failed or unavailable focused runs", () => {
  const paths = "D  packages/server/src/room.ts\0?? packages/app/$(run)\n.tsx\0 M AGENTS.md\0";
  const { calls, output } = fixture(paths);
  assert.deepEqual(output, {});
  assert.deepEqual(calls.slice(1).map(call => call.args.at(-1)), [
    "scripts/check-instructions.mjs", "scripts/test-focused.mjs",
  ]);
  for (const status of [1, null]) {
    const result = fixture(" M packages/engine/src/index.ts\0", { status }).output;
    assert.equal(result.decision, "block");
    assert.match(result.reason, /test-focused\.mjs/);
  }
  for (const path of ["scripts/not-reviewed.mjs", "scripts/test-focused.mjs", "package.json", ".github/workflows/ci.yml"]) {
    const result = fixture(`?? ${path}\0 M packages/bots/src/index.ts\0`);
    assert.equal(result.output.decision, "block");
    assert.match(result.output.reason, /no reviewed focused check/i);
    assert.equal(result.calls.length, 1);
  }
});
test("a continued Stop rechecks fixes but halts with a warning instead of prompting recursively", () => {
  const active = JSON.stringify({ ...event, stop_hook_active: true });
  const paths = " M AGENTS.md\0";
  const failed = fixture(paths, { status: 1 }, active).output;
  assert.equal(failed.continue, false);
  assert.equal(failed.decision, undefined);
  assert.match(failed.systemMessage, /check-instructions\.mjs/);
  assert.equal(failed.stopReason, failed.systemMessage);
  assert.deepEqual(fixture(paths, { status: 0 }, active).output, {});
});
test("refuse invalid envelope, wrong checkout, failed Git, conflicts and truncated status", () => {
  for (const input of ["{", "null", JSON.stringify({ ...event, hook_event_name: "SessionStart" }),
    JSON.stringify({ ...event, cwd: "/wrong" }), JSON.stringify({ ...event, stop_hook_active: "false" })]) {
    const { output, calls } = fixture("", undefined, input);
    assert.equal(output.continue, false);
    assert.match(output.systemMessage, /Invalid Stop/);
    assert.equal(calls.length, 0);
  }
  for (const response of [{ status: 1, stdout: "" }, { status: 0, stdout: " M x" },
    { status: 0, stdout: "UU AGENTS.md\0" }, { status: null, error: Error("private") }]) {
    const output = stop(JSON.stringify(event), () => response);
    assert.equal(output.decision, "block");
    assert.match(output.reason, /Git status/);
    assert.doesNotMatch(output.reason, /private/);
  }
});
test("opt-in binding runs synchronously and the CLI returns only native JSON on a bad event", () => {
  const binding = JSON.parse(readFileSync(new URL("../../tools/codex/hooks.json", import.meta.url)));
  assert.deepEqual(binding, { hooks: { Stop: [{ hooks: [{
    type: "command", command: 'node "$CODEX_HOME/codex-stop.mjs"', timeout: 90,
  }] }] } });
  const result = spawnSync(process.execPath, ["scripts/codex-stop.mjs"], {
    input: "{}", encoding: "utf8", env: { MONOP_ROOT: process.cwd() },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(JSON.parse(result.stdout).continue, false);
});
test("dedicated home refuses a different worktree before running Git", () => {
  const result = spawnSync(process.execPath, ["scripts/codex-stop.mjs"], {
    input: JSON.stringify(event), encoding: "utf8", env: { MONOP_ROOT: "/wrong" },
  });
  assert.equal(result.status, 0);
  assert.match(JSON.parse(result.stdout).systemMessage ?? "", /MONOP_ROOT/);
});
test("refuse runner errors even with a nominal success status", () => {
  const error = Error("private");
  for (const command of ["git", process.execPath]) {
    const output = stop(JSON.stringify(event), file => ({
      status: 0, stdout: " M AGENTS.md\0", error: file === command ? error : undefined,
    }));
    assert.equal(output.decision, "block");
    assert.doesNotMatch(output.reason, /private/);
  }
});
