import { readFileSync } from "node:fs";

function requireValid(condition) {
  if (!condition) throw new Error("invalid receipt");
}
function only(items) {
  requireValid(items.length === 1);
  return items[0];
}
function parse({ jobs, log }) {
  requireValid(jobs.total_count === jobs.jobs.length);
  const job = only(jobs.jobs.filter((j) => j.name === "check"));
  const step = only(job.steps.filter((s) => s.name === "Run npm test"));
  requireValid(
    job.workflow_name === "CI" &&
      job.labels.length === 1 &&
      job.labels[0] === "ubuntu-latest" &&
      job.run_url ===
        `https://api.github.com/repos/tehioant/monop/actions/runs/${job.run_id}` &&
      [job.id, job.run_id, job.run_attempt].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) &&
      job.status === "completed" &&
      step.status === "completed" &&
      ["success", "failure"].includes(step.conclusion) &&
      job.conclusion === step.conclusion,
  );
  const attempt = `${job.run_id}/${job.run_attempt}`;
  const raw = log.split(/\r?\n/);
  const lines = raw.map((line) =>
    line.replace(/^\S+ /, "").replace(/\x1b\[[0-9;]*m/g, ""),
  );
  const checkout = only(
    lines.filter((line) => line.endsWith("git log -1 --format=%H")),
  );
  const sha = lines[lines.indexOf(checkout) + 1];
  requireValid(/^[0-9a-f]{40}$/.test(sha) && sha === job.head_sha);
  const pins = only(lines.filter((line) => line.startsWith("Node expected ")));
  requireValid(
    /^Node expected (\d+\.\d+\.\d+), actual \1; npm expected (\d+\.\d+\.\d+), actual \2$/.test(
      pins,
    ),
  );
  const start = lines.indexOf(
    only(lines.filter((line) => line === "##[group]Run npm test")),
  );
  const timestamp = Date.parse(raw[start].split(" ", 1)[0]);
  requireValid(
    Math.floor(timestamp / 1000) * 1000 === Date.parse(step.started_at),
  );
  requireValid(lines.indexOf(checkout) < start && lines.indexOf(pins) < start);
  const end = lines.findIndex(
    (line, i) =>
      i > start &&
      (line.startsWith("##[group]") || line.startsWith("Post job cleanup.")),
  );
  requireValid(end > start);
  const block = lines.slice(start + 1, end);
  const command = only(
    block.filter((line) => line === "> npm test --workspaces --if-present"),
  );
  const cases = parseCases(block.slice(block.indexOf(command) + 1));
  requireValid(cases.some((c) => c.failed) === (step.conclusion === "failure"));
  return {
    attempt,
    sha,
    pins,
    cases,
    jobId: job.id,
    started: Date.parse(step.started_at),
  };
}

function parseCases(lines) {
  const remaining = new Set([
    "@atlas/app",
    "@atlas/bots",
    "@atlas/engine",
    "@atlas/server",
  ]);
  const cases = [];
  let workspace;
  let titles;
  let failed;
  for (const [i, line] of lines.entries()) {
    const header = line.match(/^> (@atlas\/[^@]+)@\S+ test$/);
    if (header) {
      requireValid(!workspace && remaining.delete(header[1]));
      workspace = header[1];
      titles = new Set();
      failed = 0;
    }
    // Node repeats failures after the summary, including diagnostic text.
    if (!workspace) continue;
    const result = line.match(/^([✔✖]) (.+) \((\d+(?:\.\d+)?)ms\)$/);
    if (result) {
      const [, mark, title, duration] = result;
      const ms = Number(duration);
      requireValid(Number.isFinite(ms));
      requireValid(!titles.has(title));
      titles.add(title);
      if (mark === "✖") failed++;
      cases.push({ workspace, title, failed: mark === "✖", ms });
    }
    if (line.startsWith("ℹ ")) {
      const n = titles.size;
      const summary = [
        `ℹ tests ${n}`,
        "ℹ suites 0",
        `ℹ pass ${n - failed}`,
        `ℹ fail ${failed}`,
        "ℹ cancelled 0",
        "ℹ skipped 0",
        "ℹ todo 0",
      ];
      requireValid(
        n > 0 &&
          summary.every((value, j) => lines[i + j] === value) &&
          /^ℹ duration_ms \d+(?:\.\d+)?$/.test(lines[i + summary.length]),
      );
      workspace = undefined;
    }
  }
  requireValid(!workspace && remaining.size === 0);
  return cases;
}

// Timing can change across revisions. Match the complete inventory, not case order.
function performanceReport(attempts) {
  const unavailable = { comparedCases: 0, regressions: [] };
  if (attempts.length < 4) return unavailable;
  const ordered = attempts.toSorted((a, b) => b.started - a.started);
  const current = ordered[0];
  if (
    current.started === ordered[1].started ||
    current.cases.some((c) => c.failed)
  )
    return unavailable;
  const key = ({ workspace, title }) => JSON.stringify([workspace, title]);
  const inventory = JSON.stringify(current.cases.map(key).sort());
  const prior = ordered
    .slice(1)
    .filter(
      (run) =>
        run.pins === current.pins &&
        !run.cases.some((c) => c.failed) &&
        JSON.stringify(run.cases.map(key).sort()) === inventory,
    );
  if (prior.length < 3 || prior[2].started === prior[3]?.started)
    return unavailable;
  const baseline = prior.slice(0, 3).reverse();
  const samples = baseline.map(
    (run) => new Map(run.cases.map((c) => [key(c), c.ms])),
  );
  const regressions = [];
  for (const c of current.cases) {
    const medianMs = samples
      .map((sample) => sample.get(key(c)))
      .sort((a, b) => a - b)[1];
    if (c.ms >= 2 * medianMs && c.ms - medianMs >= 100) {
      regressions.push({
        workspace: c.workspace,
        title: c.title,
        attempt: current.attempt,
        ms: c.ms,
        baseline: baseline.map((run) => run.attempt),
        medianMs,
      });
    }
  }
  return { comparedCases: current.cases.length, regressions };
}

export function report(inputs) {
  const groups = new Map();
  const failures = [];
  const attempts = inputs
    .map(parse)
    .sort((a, b) =>
      a.attempt < b.attempt ? -1 : a.attempt > b.attempt ? 1 : 0,
    );
  if (
    new Set(attempts.map((a) => a.attempt)).size !== attempts.length ||
    new Set(attempts.map((a) => a.jobId)).size !== attempts.length ||
    new Set(inputs.map(({ log }) => log.replaceAll("\r\n", "\n").trim()))
      .size !== inputs.length
  )
    throw new Error("duplicate attempt");
  for (const { attempt, sha, pins, cases } of attempts) {
    for (const { workspace, title, failed } of cases) {
      const key = JSON.stringify([sha, pins, workspace, title]);
      if (!groups.has(key))
        groups.set(key, { sha, workspace, title, failed: [], passed: [] });
      groups.get(key)[failed ? "failed" : "passed"].push(attempt);
      if (failed) failures.push({ attempt, sha, workspace, title });
    }
  }
  const suspects = [...groups.values()].filter(
    (g) => g.failed.length && g.passed.length,
  );
  return {
    attempts: attempts.map(({ attempt, sha, cases }) => ({
      attempt,
      sha,
      tests: cases.length,
    })),
    failures,
    suspects,
    performance: performanceReport(attempts),
  };
}

if (import.meta.main) {
  const paths = process.argv.slice(2);
  try {
    requireValid(paths.length > 0 && paths.length % 2 === 0);
    const inputs = [];
    for (let i = 0; i < paths.length; i += 2) {
      inputs.push({
        jobs: JSON.parse(readFileSync(paths[i], "utf8")),
        log: readFileSync(paths[i + 1], "utf8"),
      });
    }
    const result = report(inputs);
    console.log(JSON.stringify(result, null, 2));
    if (result.failures.length) process.exitCode = 1;
  } catch {
    console.error(
      "Invalid or duplicate CI evidence. Expected: node scripts/check-flakes.mjs JOBS.json CHECK.txt [JOBS.json CHECK.txt ...]",
    );
    process.exitCode = 2;
  }
}
