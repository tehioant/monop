import { isUtf8 } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// A rename is a deletion and an addition here, leaving one path per raw record.
const raw = execFileSync(
  "git",
  [
    "diff",
    "--cached",
    "--raw",
    "-z",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--no-abbrev",
    "--diff-filter=AMT",
  ],
  { maxBuffer: 64 * 1024 * 1024 },
);
// Latin-1 keeps paths byte-for-byte, including paths that are not UTF-8.
const fields = raw.toString("latin1").split("\0");
const source = /^packages\/(?:app|bots|engine|server)\/(?:src|test|scripts)\//;
const files = [];
for (let i = 0; i + 1 < fields.length; i += 2) {
  const [, mode, , oid] = fields[i].split(" ");
  const path = fields[i + 1];

  const extension = /\.(?:[cm]?[jt]s|[jt]sx)$/.exec(path)?.[0];
  if (
    (mode === "100644" || mode === "100755") &&
    source.test(path) &&
    extension
  ) {
    files.push({ oid, path, name: `${files.length + 1}${extension}` });
  }
}

if (files.length) {
  const snapshot = mkdtempSync(join(tmpdir(), "monop-staged-"));
  try {
    // Safe numbered paths preserve language extensions without interpreting Git paths.
    for (const { oid, name } of files) {
      const output = openSync(join(snapshot, name), "wx");
      try {
        execFileSync("git", ["cat-file", "blob", oid], {
          stdio: ["ignore", output, "inherit"],
        });
      } finally {
        closeSync(output);
      }
    }

    const check = (tool, args) => {
      const result = spawnSync(resolve("node_modules/.bin", tool), args, {
        cwd: snapshot,
        stdio: "inherit",
      });
      if (result.error) throw result.error;
      return result.status === 0;
    };
    const linted = check("oxlint", [
      "--config",
      resolve(".oxlintrc.json"),
      ".",
    ]);
    const formatted = check("prettier", ["--check", "."]);
    if (!linted || !formatted) {
      console.error("Staged source paths:");
      for (const { name, path } of files) {
        const bytes = Buffer.from(path, "latin1");
        const label = isUtf8(bytes)
          ? JSON.stringify(bytes.toString())
          : `hex:${bytes.toString("hex")}`;
        console.error(`  ${name}: ${label}`);
      }
      if (!formatted)
        console.error(
          "Prettier: run npm run format -- <file>, then re-stage the intended changes.",
        );
      process.exitCode = 1;
    }
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}
