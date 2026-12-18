import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

export function stop(input, run = spawnSync) {
  let event;
  try {
    event = JSON.parse(input);
  } catch {
    return halt("Invalid Stop JSON; verify hook configuration.");
  }
  if (
    event?.hook_event_name !== "Stop" ||
    typeof event.stop_hook_active !== "boolean" ||
    event.cwd !== process.cwd()
  )
    return halt("Invalid Stop event or working directory; check the launcher.");
  const result = check(run);
  if (event.stop_hook_active && result.reason)
    return halt(result.reason);
  return result;
}

function halt(reason) {
  return { continue: false, stopReason: reason, systemMessage: reason };
}

function check(run) {
  const status = run("git", [
    "--no-optional-locks", "-c", "core.fsmonitor=false", "status",
    "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all",
  ], {
    encoding: "utf8",
    timeout: 10000,
    env: {
      PATH: "/usr/bin:/bin",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_NO_LAZY_FETCH: "1",
    },
  });
  // With rename detection off, each non-conflict record is XY space path NUL.
  const records = /^(?:(?!AA|DD|  )(?:[ MADT]{2}|\?\?) [^\0]+\0)*$/;
  if (status.error || status.status !== 0 || !records.test(status.stdout))
    return { decision: "block", reason: "Git status unavailable, malformed or conflicted. Resolve before completion." };
  const paths = status.stdout.split("\0").filter(Boolean).map(line => line.slice(3));
  const checks = [];
  if (paths.some(path => path.endsWith(".md")))
    checks.push(["--permission", "--allow-fs-read=*", "scripts/check-instructions.mjs"]);
  const code = paths.filter(path => !path.endsWith(".md"));
  if (code.some(path => !/^packages\/(app|bots|engine|server)\/.+\.[cm]?[jt]sx?$/s.test(path)))
    return { decision: "block", reason: "No reviewed focused check for one or more paths. Request human review; do not broaden test discovery." };
  if (code.length) checks.push(["scripts/test-focused.mjs"]);
  for (const args of checks) {
    const result = run(process.execPath, args, {
      shell: false, timeout: 30000, env: { PATH: "/usr/bin:/bin" },
    });
    if (result.error || result.status !== 0)
      return { decision: "block", reason: `Failed or missing: node ${args.join(" ")}. Fix before completion.` };
  }
  return {};
}

if (import.meta.main) {
  const input = readFileSync(0, "utf8");
  const output = process.env.MONOP_ROOT === process.cwd()
    ? stop(input)
    : halt("Invalid MONOP_ROOT; launch only at the reviewed checkout root.");
  console.log(JSON.stringify(output));
}