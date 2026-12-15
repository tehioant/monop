import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkInstructions } from "./check-instructions.mjs";

export function readiness(root) {
  const instructions = checkInstructions(root);
  const { engines, packageManager, scripts } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const toolchain = { node: engines?.node, packageManager };
  const missingScripts = ["lint", "typecheck", "test", "build"].filter(
    (name) => typeof scripts?.[name] !== "string" || !scripts[name].trim(),
  );
  const signals = {
    guides: instructions.errors.length === 0,
    exactPins:
      /^\d+\.\d+\.\d+$/.test(toolchain.node) &&
      /^npm@\d+\.\d+\.\d+$/.test(packageManager),
    rootScripts: missingScripts.length === 0,
  };
  const checks = Object.values(signals);
  return {
    score: checks.filter(Boolean).length,
    required: checks.length,
    signals,
    instructions,
    toolchain,
    missingScripts,
  };
}

if (import.meta.main) {
  const report = readiness(process.cwd());
  console.log(
    JSON.stringify(
      {
        scope: "local repository signals",
        commit: process.env.GITHUB_SHA,
        ...report,
      },
      null,
      2,
    ),
  );
  if (report.score < report.required) {
    console.error(
      `Local readiness regression: ${report.score}/${report.required}. Inspect the JSON evidence.`,
    );
    process.exitCode = 1;
  }
}
