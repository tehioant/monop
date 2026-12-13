import { readFile } from "node:fs/promises";

const registry = "https://registry.npmjs.org";
const severities = ["info", "low", "moderate", "high", "critical"];
const maxBytes = 4 * 1024 * 1024;
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const exactVersion =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const isRecord = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && !!value.trim();
const validName = (name) =>
  hasText(name) &&
  name === name.trim() &&
  name.length <= 214 &&
  packageName.test(name);

export function publicInventory(lock) {
  const packages = lock?.packages;
  if (
    lock?.lockfileVersion !== 3 ||
    !isRecord(packages) ||
    !isRecord(packages[""])
  ) {
    throw Error("Expected a v3 npm lock inventory");
  }
  const versionsByName = new Map();
  for (const [location, entry] of Object.entries(packages)) {
    if (!isRecord(entry)) throw Error("Invalid lock entry");
    const path = location.split(/(?:^|\/)node_modules\//);
    if (path.length === 1 || entry.link === true || entry.private === true)
      continue;
    if (entry.inBundle === true && entry.resolved === undefined) continue;

    const source =
      typeof entry.resolved === "string" && URL.parse(entry.resolved);
    if (!source) throw Error("Missing or invalid package source");
    if (source.hostname !== "registry.npmjs.org") continue;

    // npm v3 records an alias target in `name`; never submit the alias itself.
    const installedAs = path.at(-1);
    const name = Object.hasOwn(entry, "name") ? entry.name : installedAs;
    const version = entry.version;
    const match =
      hasText(version) &&
      version === version.trim() &&
      exactVersion.exec(version);
    if (
      !validName(installedAs) ||
      !validName(name) ||
      !match ||
      match.slice(1, 4).some((part) => !Number.isSafeInteger(Number(part))) ||
      match[4]?.split(".").some((part) => /^0\d+$/.test(part)) ||
      entry.resolved !==
        `${registry}/${name}/-/${name.split("/").at(-1)}-${version}.tgz`
    ) {
      throw Error("Invalid public registry lock entry");
    }
    if (!versionsByName.has(name)) versionsByName.set(name, new Set());
    versionsByName.get(name).add(version);
  }
  if (!versionsByName.size) throw Error("No public registry entries");
  return Object.fromEntries(
    [...versionsByName.keys()]
      .sort()
      .map((name) => [name, [...versionsByName.get(name)].sort()]),
  );
}

async function bulkReport(inventory) {
  const body = JSON.stringify(inventory);
  if (Buffer.byteLength(body) > maxBytes) throw Error("Bulk request too large");
  const signal = AbortSignal.timeout(15_000);
  const response = await fetch(
    `${registry}/-/npm/v1/security/advisories/bulk`,
    {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body,
      signal,
    },
  );
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw Error("No successful bulk response");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw Error("Bulk response too large");
    chunks.push(chunk);
  }
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
  );
}

function countFindings(report, inventory) {
  // npm Bulk Advisory returns only matching advisories, keyed by package name.
  if (!isRecord(report)) throw Error("Expected a bulk advisory map");
  const counts = severities.map(() => 0);
  for (const [name, advisories] of Object.entries(report)) {
    if (
      !Object.hasOwn(inventory, name) ||
      !Array.isArray(advisories) ||
      !advisories.length
    ) {
      throw Error("Invalid bulk advisory group");
    }
    let highest = 0;
    for (const advisory of advisories) {
      const severity = severities.indexOf(advisory?.severity);
      const url = hasText(advisory?.url) && URL.parse(advisory.url);
      if (
        !isRecord(advisory) ||
        (Object.hasOwn(advisory, "name") && advisory.name !== name) ||
        severity < 0 ||
        !Number.isSafeInteger(advisory.id) ||
        advisory.id < 1 ||
        !url ||
        !["http:", "https:"].includes(url.protocol) ||
        !hasText(advisory.vulnerable_versions) ||
        !hasText(advisory.title)
      ) {
        throw Error("Invalid bulk advisory");
      }
      highest = Math.max(highest, severity);
    }
    counts[highest]++;
  }
  return counts;
}

async function main() {
  try {
    const lock = JSON.parse(
      await readFile(new URL("../package-lock.json", import.meta.url), "utf8"),
    );
    const inventory = publicInventory(lock);
    const counts = countFindings(await bulkReport(inventory), inventory);
    const checked = Object.values(inventory).reduce(
      (sum, versions) => sum + versions.length,
      0,
    );
    const total = counts.reduce((sum, count) => sum + count, 0);
    const scope = `checked ${checked} public npm name/version pairs`;
    if (!total) {
      console.log(
        `npm advisories: clean (0 directly affected packages; ${scope})`,
      );
      return 0;
    }
    const summary = severities
      .map((severity, index) => `${severity}=${counts[index]}`)
      .join(", ");
    console.log(
      `npm advisories: findings (${total} directly affected packages; ${summary}; ${scope})`,
    );
    return 1;
  } catch {
    console.error(
      "npm advisories: unavailable (no valid lockfile audit result)",
    );
    return 2;
  }
}

if (import.meta.main) process.exitCode = await main();
