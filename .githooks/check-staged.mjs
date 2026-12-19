import { isUtf8 } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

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

  if (mode !== "100644" && mode !== "100755") continue;
  if (path.endsWith(".sh")) {
    console.log("ShellCheck:", JSON.stringify(path));
    const result = spawnSync("shellcheck", ["--norc", "-"], {
      input: execFileSync("git", ["cat-file", "blob", oid]),
      stdio: ["pipe", "inherit", "inherit"],
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
  } else if (source.test(path) && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) {
    const bytes = Buffer.from(path, "latin1");
    if (!isUtf8(bytes)) throw new Error("Expected a UTF-8 source path");
    files.push({ oid, name: bytes.toString() });
  }
}

if (files.length) {
  const snapshot = mkdtempSync(join(tmpdir(), "monop-staged-"));
  try {
    // Preserve logical paths so workspace and file-specific lint rules apply.
    for (const { oid, name } of files) {
      mkdirSync(dirname(join(snapshot, name)), { recursive: true });
      const output = openSync(join(snapshot, name), "wx");
      try {
        execFileSync("git", ["cat-file", "blob", oid], {
          stdio: ["ignore", output, "inherit"],
        });
      } finally {
        closeSync(output);
      }
    }
    const config = join(snapshot, ".oxlintrc.json");
    writeFileSync(config, execFileSync("git", ["show", ":.oxlintrc.json"]));
    const check = (tool, args) => {
      const result = spawnSync(resolve("node_modules/.bin", tool), args, {
        cwd: snapshot,
        stdio: "inherit",
      });
      if (result.error) throw result.error;
      return result.status === 0;
    };
    const linted = check("oxlint", ["--config", config, "."]);
    const formatted = check("prettier", [
      "--no-config",
      "--no-editorconfig",
      "--check",
      "packages",
    ]);
    if (!linted || !formatted) {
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
