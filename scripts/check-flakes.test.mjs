import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { report } from "./check-flakes.mjs";

const sha = "a".repeat(40);
function receipt(run, attempt, failed = [], revision = sha) {
  const conclusion = failed.length ? "failure" : "success";
  const job = {
    id: run * 100 + attempt,
    name: "check",
    workflow_name: "CI",
    labels: ["ubuntu-latest"],
    run_url: `https://api.github.com/repos/tehioant/monop/actions/runs/${run}`,
    run_id: run,
    run_attempt: attempt,
    head_sha: revision,
    status: "completed",
    conclusion,
    steps: [
      {
        name: "Run npm test",
        started_at: "2026-01-01T00:00:00Z",
        status: "completed",
        conclusion,
      },
    ],
  };
  const lines = [
    "[command]/usr/bin/git log -1 --format=%H",
    revision,
    `fixture job ${job.id}`,
    "Node expected 26.9.0, actual 26.9.0; npm expected 11.19.1, actual 11.19.1",
    "##[group]Run npm test",
    "> npm test --workspaces --if-present",
  ];
  for (const workspace of ["app", "bots", "engine", "server"]) {
    const fails = failed.includes(workspace);
    lines.push(
      `> @atlas/${workspace}@1.0.0 test`,
      `${fails ? "✖" : "✔"} same title (1.2ms)`,
      "ℹ tests 1",
      "ℹ suites 0",
      `ℹ pass ${+!fails}`,
      `ℹ fail ${+fails}`,
      "ℹ cancelled 0",
      "ℹ skipped 0",
      "ℹ todo 0",
      "ℹ duration_ms 2",
    );
    if (fails) lines.push("✖ same title (1.2ms)", "private diagnostic");
  }
  lines.push("Post job cleanup.", "✖ same title (1ms)");
  return {
    jobs: { total_count: 1, jobs: [job] },
    log: lines.map((line) => `2026-01-01T00:00:00Z ${line}`).join("\n"),
  };
}

test("retains failures and attributes opposite results to exact attempts, checkout and workspace", () => {
  const inputs = [
    receipt(10, 2),
    receipt(10, 1, ["engine"]),
    receipt(20, 1, ["app"], "b".repeat(40)),
    receipt(30, 1),
  ];
  const result = report(inputs);
  assert.deepEqual(result.suspects, [
    {
      sha,
      workspace: "@atlas/engine",
      title: "same title",
      failed: ["10/1"],
      passed: ["10/2", "30/1"],
    },
  ]);
  assert.deepEqual(
    result.failures.map((f) => f.attempt),
    ["10/1", "20/1"],
  );
  assert.deepEqual(result, report(inputs.reverse()));
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

function timed(run, ms, failed = []) {
  const input = receipt(run, 1, failed, String(run).repeat(40));
  const step = input.jobs.jobs[0].steps[0];
  const time = `2026-01-0${run}T00:00:00Z`;
  input.log = input.log
    .replaceAll(step.started_at, time)
    .replace("1.2ms", `${ms}ms`)
    .replace("duration_ms 2", `duration_ms ${ms + 1}`);
  step.started_at = time;
  return input;
}

test("flags a slow passing case against the preceding median without changing the flake verdict", () => {
  const inputs = [timed(4, 200), timed(1, 90), timed(3, 900), timed(2, 100)];
  const result = report(inputs);
  assert.deepEqual(result.performance, {
    comparedCases: 4,
    regressions: [
      {
        workspace: "@atlas/app",
        title: "same title",
        attempt: "4/1",
        ms: 200,
        baseline: ["1/1", "2/1", "3/1"],
        medianMs: 100,
      },
    ],
  });
  assert.deepEqual(result, report(inputs.reverse()));
  assert.deepEqual(result.failures, []);
  for (const [base, current] of [
    [1, 100],
    [150, 299],
  ]) {
    const evidence = [1, 2, 3].map((run) => timed(run, base));
    const performance = report([...evidence, timed(4, current)]).performance;
    assert.deepEqual(performance, { comparedCases: 4, regressions: [] });
  }
});

test("does not pool failed runs, toolchain drift, inventory changes or ambiguous time order", () => {
  const base = [timed(1, 10), timed(2, 10), timed(3, 10)];
  const drift = timed(4, 500);
  drift.log = drift.log.replaceAll("26.9.0", "26.8.0");
  const changed = timed(4, 500);
  changed.log = changed.log.replace("same title", "new title");
  const tied = timed(4, 500);
  tied.log = tied.log.replaceAll("01-04", "01-03");
  tied.jobs.jobs[0].steps[0].started_at =
    base[2].jobs.jobs[0].steps[0].started_at;
  for (const extra of [
    [],
    [timed(4, 500, ["server"])],
    [drift],
    [changed],
    [tied],
  ]) {
    assert.deepEqual(report([...base, ...extra]).performance, {
      comparedCases: 0,
      regressions: [],
    });
  }
  const invalid = timed(4, 500);
  invalid.log = invalid.log.replace("500ms", "9".repeat(400) + "ms");
  assert.throws(() => report([...base, invalid]), /invalid receipt/);
});

test("refuses repeated attempts and incomplete or unrelated job evidence", () => {
  const pass = receipt(1, 1);
  assert.throws(
    () => report([pass, receipt(1, 1, ["engine"])]),
    /duplicate attempt/,
  );
  for (const change of [
    (j) => (j.status = "in_progress"),
    (j) => (j.conclusion = "cancelled"),
    (j) => (j.steps[0].status = "queued"),
    (j) => (j.steps[0].conclusion = "skipped"),
    (j) => (j.steps[0].name = "Run lint"),
    (j) => (j.workflow_name = "Other"),
    (j) => (j.name = "lint"),
    (j) => (j.run_url = "other"),
    (j) => (j.head_sha = "b".repeat(40)),
    (j) => (j.run_attempt = 0),
    (j) => j.steps.push(j.steps[0]),
    (j) => (j.labels = ["other"]),
  ]) {
    const bad = receipt(2, 1, ["engine"]);
    change(bad.jobs.jobs[0]);
    assert.throws(() => report([pass, bad]), /invalid receipt/, String(change));
  }
  const drift = receipt(2, 1, ["engine"]);
  drift.log = drift.log.replaceAll("26.9.0", "26.8.0");
  assert.deepEqual(report([pass, drift]).suspects, []);
});

test("requires one complete canonical step with unique titles and reconciled totals", () => {
  for (const [from, to] of [
    ["##[group]Run npm test", "##[group]Run other"],
    ["> npm test --workspaces --if-present", "> npm run other"],
    ["@atlas/app", "@atlas/server"],
    ["ℹ tests 1", "ℹ tests 2"],
    ["ℹ skipped 0", "ℹ skipped 1"],
    ["ℹ fail 0", "ℹ fail 1"],
    ["ℹ pass 1", "ℹ pass 0"],
    ["ℹ duration_ms 2", ""],
    ["ℹ tests 1", "✖ same title (1ms)\n2026-01-01T00:00:00Z ℹ tests 1"],
    ["✔ same title", "✖ same title"],
    ["Post job cleanup.", "##[group]Run npm test"],
    ["actual 26.9.0", "actual 26.8.0"],
  ]) {
    const bad = receipt(1, 1);
    bad.log = bad.log.replace(from, to);
    assert.throws(() => report([bad]), /invalid receipt/, from);
  }
  const mismatch = receipt(1, 1);
  mismatch.log = receipt(1, 1, ["engine"]).log;
  assert.throws(() => report([mismatch]), /invalid receipt/);
  const other = receipt(2, 1, ["engine"]);
  other.log = other.log.replaceAll("same title", "other title");
  assert.deepEqual(report([receipt(1, 1), other]).suspects, []);
});

test("offline CLI distinguishes clean evidence, failed tests and unusable input without echoing logs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "check-flakes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function save(input, id) {
    const jobs = join(dir, `${id}-jobs.json`),
      log = join(dir, `${id}-check.txt`);
    writeFileSync(jobs, JSON.stringify(input.jobs));
    writeFileSync(log, input.log);
    return [jobs, log];
  }
  const run = (...paths) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, "check-flakes.mjs"), ...paths],
      { encoding: "utf8" },
    );
  const clean = save(receipt(1, 1), 1),
    failed = save(receipt(1, 2, ["app"]), 2);
  const red = run(...clean, ...failed);
  assert.equal(red.status, 1);
  assert.equal(JSON.parse(red.stdout).suspects.length, 1);
  assert.equal(run(...failed).status, 1);
  const green = run(...clean);
  assert.equal(green.status, 0);
  assert.deepEqual(JSON.parse(green.stdout).attempts, [
    { attempt: "1/1", sha, tests: 4 },
  ]);
  for (const invalid of [run(), run(clean[0]), run(failed[1], clean[0])]) {
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    assert.doesNotMatch(invalid.stderr, /private/);
  }
});

test("refuses reused check jobs and mismatched log timestamps", () => {
  const pass = receipt(1, 1),
    fail = receipt(1, 2, ["app"]);
  fail.jobs.jobs[0].steps[0].started_at = "2026-01-02T00:00:00Z";
  assert.throws(() => report([pass, fail]), /invalid receipt/);
  const copied = receipt(2, 1);
  copied.log = pass.log.replaceAll("\n", "\r\n");
  assert.throws(() => report([pass, copied]), /duplicate/);
  const reused = receipt(1, 2, ["app"]);
  reused.jobs.jobs[0].id = pass.jobs.jobs[0].id;
  assert.throws(() => report([pass, reused]), /duplicate/);
});
