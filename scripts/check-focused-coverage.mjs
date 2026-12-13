import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const lanes = {
  app: {
    tests: ['packages/app/test/pace.test.ts', 'packages/app/test/cardText.test.ts'],
    sources: ['packages/app/src/table/pace.ts', 'packages/app/src/table/cardText.ts'],
    // The admitted five pace cases do not include the two generated burst cases.
    selection: ['--test-skip-pattern=/^all (12|100) substantive burst states remain ordered with bounded catch-up and final dwell$/'],
    lines: 98,
    branches: 95,
    cases: [
      'a burst of states is shown one at a time, each for its own time, none skipped',
      'a clock read late shows the next state, not the one after it',
      "the viewer's own move is shown at once, but never ahead of the states before it",
      'one advance never consumes a substantive state before an urgent follower',
      'a step is timed by what happened in it',
      'every card of the deck has a text that ends on what it is worth, and every action card its own',
      'a city says what its country needs, charges and gives, from the card data',
      'an action card quotes the numbers of the rules',
      'a wild city lists the countries it can be laid as',
      'wild-city details limit free reassignment to the play phase in both languages',
      'Thailand keeps the original tolls, extra draw and Wild eligibility',
      'a card the table does not know has a name and no text',
    ],
  },
  server: {
    tests: ['packages/server/test/readiness.test.ts', 'packages/server/test/account-oidc.test.ts'],
    sources: ['packages/server/src/readiness.ts', 'packages/server/src/account/oidc.ts'],
    selection: [],
    lines: 98,
    branches: 80,
    cases: [
      'readiness returns a bland 200 after the database check succeeds',
      'readiness returns a bland 503 after the database check rejects',
      'readiness fails closed on a stalled check and does not enqueue another probe',
      'Google exchanges a bound code and only admits correctly signed, issued, addressed, fresh and nonce-bound IDs',
      'Apple exchange returns only encrypted revocation material ordered by the signed issuance time',
      'Apple revoke decrypts prepared revocation material and uses the configured Services ID',
    ],
  },
};

function checkTap(report, expected) {
  const cases = [...report.matchAll(/^ok \d+ - (.+)$/gm)].map(([, name]) => name);
  assert.deepEqual(cases.sort(), [...expected].sort(), 'unexpected TAP cases');
  for (const [label, count] of Object.entries({
    tests: expected.length, suites: 0, pass: expected.length, fail: 0, skipped: 0, cancelled: 0, todo: 0,
  })) {
    const values = [...report.matchAll(new RegExp(`^# ${label} (\\d+)$`, 'gm'))].map(([, value]) => Number(value));
    assert.deepEqual(values, [count], `unexpected TAP ${label} count`);
  }
}

function checkLcov(report, expected) {
  const records = report.trim().split(/^end_of_record\s*$/m);
  assert.equal(records.pop(), '', 'incomplete LCOV record');
  const sources = [...report.matchAll(/^SF:(.+)$/gm)].map(([, source]) => source);
  assert.deepEqual(sources.sort(), [...expected].sort(), 'unexpected LCOV sources');
  assert.equal(records.length, expected.length, 'unexpected LCOV record count');
  for (const record of records) {
    const source = record.match(/^SF:(.+)$/m)?.[1];
    const found = Number(record.match(/^LF:(\d+)$/m)?.[1]);
    const hit = Number(record.match(/^LH:(\d+)$/m)?.[1]);
    assert.ok(expected.includes(source) && hit > 0 && hit <= found, `missing positive LCOV hits for ${source}`);
  }
}

const cwd = resolve(import.meta.dirname, '..');
const { engines } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
assert.equal(process.versions.node, engines.node, 'use the pinned Node version');
assert.equal(process.argv.length, 3, 'usage: node scripts/check-focused-coverage.mjs <new-output-directory>');
const output = resolve(process.argv[2]);
mkdirSync(output);

const env = { ...process.env };
delete env.NODE_OPTIONS;
delete env.NODE_V8_COVERAGE;
for (const key of Object.keys(env)) if (key.startsWith('NODE_TEST_')) delete env[key];

for (const [name, lane] of Object.entries(lanes)) {
  const tap = join(output, `${name}.tap`);
  const lcov = join(output, `${name}.info`);
  const args = [
    '--test', '--test-timeout=10000', '--test-concurrency=1', ...lane.selection,
    '--experimental-test-coverage', '--test-coverage-include-all',
    `--test-coverage-lines=${lane.lines}`, `--test-coverage-branches=${lane.branches}`,
    ...lane.sources.map((file) => `--test-coverage-include=${file}`),
    '--test-reporter=tap', `--test-reporter-destination=${tap}`,
    '--test-reporter=lcov', `--test-reporter-destination=${lcov}`,
    ...lane.tests,
  ];
  const result = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 30_000 });
  const { status, signal, stdout, stderr, error } = result;
  writeFileSync(join(output, `${name}.run.json`), JSON.stringify({
    cwd, argv: [process.execPath, ...args], status, signal, stdout, stderr, error: error?.message,
  }, null, 2) + '\n');
  if (error || status !== 0) {
    console.error(`${name}: Node coverage run failed (${error?.message ?? signal ?? status}); see ${output}`);
    process.exitCode = 1;
    continue;
  }
  checkTap(readFileSync(tap, 'utf8'), lane.cases);
  checkLcov(readFileSync(lcov, 'utf8'), lane.sources);
  console.log(`${name}: ${lane.cases.length} cases passed; coverage floors met. Reports: ${tap}, ${lcov}`);
}
