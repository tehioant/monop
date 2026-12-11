import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const readJson = (relativePath) => JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'));
const { engines, packageManager } = readJson('../package.json');
const expectedNode = engines?.node;
const expectedNpm = packageManager?.match(/^npm@(\d+\.\d+\.\d+)$/)?.[1];
const actualNode = process.versions.node;

// Inspect the npm that started this lifecycle script, not a second npm on PATH.
const npmCli = process.env.npm_execpath;
const npm = npmCli && spawnSync(process.execPath, [npmCli, '--version'], { encoding: 'utf8' });
const actualNpm = (npm?.status === 0 && npm.stdout.trim()) || '(unavailable; run via npm)';

const { build } = readJson('../packages/app/eas.json');
const drift = [];
function checkProfileNode(path, actual) {
  if (actual !== expectedNode) {
    drift.push(`EAS ${path} expected ${expectedNode ?? '(missing)'}, actual ${actual ?? '(missing)'}`);
  }
}
for (const name of ['development', 'preview']) {
  const profile = build?.[name];
  checkProfileNode(`build.${name}.node`, profile?.node);
  for (const platform of ['android', 'ios']) {
    const node = profile?.[platform]?.node;
    if (node !== undefined) checkProfileNode(`build.${name}.${platform}.node`, node);
  }
}

const versions = `Node expected ${expectedNode ?? '(missing)'}, actual ${actualNode}; ` +
  `npm expected ${expectedNpm ?? packageManager ?? '(missing)'}, actual ${actualNpm}`;
if (actualNode !== expectedNode || actualNpm !== expectedNpm || drift.length > 0) {
  console.error(['Toolchain mismatch: ' + versions, ...drift].join('\n'));
  process.exitCode = 1;
} else {
  console.log(versions);
}
