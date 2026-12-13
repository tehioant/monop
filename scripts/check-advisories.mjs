import { spawnSync } from "node:child_process";

const registry = "https://registry.npmjs.org/";
const severities = ["info", "low", "moderate", "high", "critical"];
const npmCli = process.env.npm_execpath;
const audit =
  npmCli &&
  spawnSync(
    process.execPath,
    [
      npmCli,
      "audit",
      "--package-lock-only",
      "--json",
      "--ignore-scripts",
      "--include=prod",
      "--include=dev",
      "--include=optional",
      "--include=peer",
      "--audit-level=info",
      `--registry=${registry}`,
      "--offline=false",
      "--fetch-retries=0",
      "--fetch-timeout=15000",
      "--loglevel=silent",
      "--logs-max=0",
    ],
    {
      cwd: new URL("../", import.meta.url),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
      killSignal: "SIGKILL",
    },
  );

function readCounts() {
  if (!audit || audit.error || ![0, 1].includes(audit.status)) return;

  let report;
  try {
    report = JSON.parse(audit.stdout);
  } catch {
    return;
  }
  if (report?.auditReportVersion !== 2 || "error" in report) return;
  const counts = report.metadata?.vulnerabilities;
  const dependencies = report.metadata?.dependencies?.total;
  const findings = report.vulnerabilities;
  if (
    !Number.isSafeInteger(dependencies) ||
    dependencies < 1 ||
    !findings ||
    typeof findings !== "object" ||
    Array.isArray(findings) ||
    !severities.every(
      (severity) =>
        Number.isSafeInteger(counts?.[severity]) && counts[severity] >= 0,
    )
  )
    return;

  const total = severities.reduce((sum, severity) => sum + counts[severity], 0);
  if (
    counts.total !== total ||
    Object.keys(findings).length !== total ||
    audit.status !== (total === 0 ? 0 : 1)
  )
    return;
  return counts;
}

const counts = readCounts();
if (!counts) {
  console.error("npm advisories: unavailable (no valid lockfile audit result)");
  process.exitCode = 2;
} else if (counts.total === 0) {
  console.log("npm advisories: clean (0 affected package entries reported)");
} else {
  const summary = severities
    .map((severity) => `${severity}=${counts[severity]}`)
    .join(", ");
  console.log(
    `npm advisories: findings (${counts.total} affected package entries; ${summary})`,
  );
  process.exitCode = 1;
}
