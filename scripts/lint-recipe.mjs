import { readFileSync, writeFileSync } from "node:fs";

const start = "<!-- lint-recipe:start -->";
const end = "<!-- lint-recipe:end -->";

function steps(version, digest) {
  return [
    ["Lint GitHub workflows", String.raw`tool=$(mktemp -d "$RUNNER_TEMP/actionlint.XXXXXX")
curl --fail --silent --show-error --location --max-time 30 \
  https://github.com/rhysd/actionlint/releases/download/v${version}/actionlint_${version}_linux_amd64.tar.gz \
  --output "$tool/actionlint.tar.gz"
echo "${digest}  $tool/actionlint.tar.gz" | sha256sum --check
tar -xzf "$tool/actionlint.tar.gz" -C "$tool" actionlint
"$tool/actionlint"`],
    [null, "npm run check:toolchain"],
    [null, "npm ci --ignore-scripts"],
    ["Validate workspace instructions", "node scripts/check-instructions.mjs"],
    ["Test readiness tools", "node --test --test-reporter=tap scripts/check-instructions.test.mjs scripts/check-flakes.test.mjs scripts/test-focused.test.mjs scripts/level5/*.test.mjs"],
    [null, "npm run lint"],
    ["Check generated API reference", "node scripts/generate-api-reference.mjs --check"],
    ["Check focused coverage floors", `coverage_dir=$(mktemp -d "$RUNNER_TEMP/monop-coverage.XXXXXX")
node scripts/check-focused-coverage.mjs "$coverage_dir/reports"`],
    ["Build mobile bundles", "npm run build"],
  ];
}

// Recognize just this workflow dialect. Never evaluate YAML or copy shell text.
function runStep([name, command]) {
  const prefix = name ? `name: ${name}\n        ` : "";
  const body = command.includes("\n") ? `|\n          ${command.replaceAll("\n", "\n          ")}` : command;
  return `${prefix}run: ${body}`;
}

function recipe(workflow) {
  const parts = workflow.replaceAll("\r\n", "\n").split("\n  lint:\n");
  const lint = parts[1] ?? "";
  const version = lint.match(/actionlint\/releases\/download\/v(\d+\.\d+\.\d+)\//)?.[1];
  const digest = lint.match(/echo "([a-f0-9]{64})  \$tool/)?.[1];
  const mapped = steps(version, digest);
  const expected = mapped.map(runStep);
  expected.unshift(`uses: actions/checkout@SHA
        with:
          persist-credentials: false`);
  expected.splice(2, 0, `uses: actions/setup-node@SHA
        with:
          node-version-file: package.json
          cache: npm`);
  const normalized = lint.trimEnd().replace(/@[a-f0-9]{40} # v\d+\.\d+\.\d+$/gm, "@SHA");
  if (parts.length !== 2 || !version || !digest || normalized !==
      `    runs-on: ubuntu-latest\n    steps:\n      - ${expected.join("\n      - ")}`) {
    throw new Error("Unsupported lint job or step: review the explicit mappings");
  }
  const commands = mapped.map(([, command]) => command).join("\n")
    .replaceAll("$RUNNER_TEMP", "${TMPDIR:-/tmp}").replaceAll("\n", "\n  ");
  return ["```sh", "(", "  set -e", `  ${commands}`, ")", "```"].join("\n");
}

export function refresh(workflow, readme, save) {
  const from = readme.indexOf(start) + start.length;
  if (!readme.includes(`\n${start}\n`) || !readme.includes(`\n${end}\n`) ||
      readme.split(start).length !== 2 || readme.split(end).length !== 2 || from >= readme.indexOf(end)) {
    throw new Error("Missing or ambiguous lint recipe boundaries");
  }
  const to = readme.indexOf(end);
  const next = readme.slice(0, from) + "\n" + recipe(workflow) + "\n" + readme.slice(to);
  if (next !== readme) save(next);
}

if (import.meta.main) {
  refresh(readFileSync(".github/workflows/ci.yml", "utf8"), readFileSync("README.md", "utf8"),
    (text) => writeFileSync("README.md", text));
}