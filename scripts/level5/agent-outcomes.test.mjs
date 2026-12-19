import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { attribution, collect, sample, summarize } from '../agent-outcomes.mjs';

test('PR template has one visible empty field and guide shows both choices', () => {
  const visible = (path) => {
    const markdown = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
    // Check prose separately: removing comments can join fragments into a new field.
    return markdown.split(/<!--[\s\S]*?(?:-->|$)/).join('\n');
  };
  const template = visible('.github/pull_request_template.md');
  assert.deepEqual(template.match(/^Agent assistance:.*$/gm), ['Agent assistance:']);
  assert.match(template, /How was it verified\?/);
  assert.match(template, /What wasn't run, and why\?/);
  assert.deepEqual(visible('docs/contributing.md').match(/^Agent assistance:.*$/gm), [
    'Agent assistance: Hermes Agent drafted the ADRs; I checked the statements against the source and verified the links.',
    'Agent assistance: none',
  ]);
});

test('attribution separates disclosures, trailers and uncertainty from explicit none', () => {
  const field = 'Agent assistance: ';
  for (const [body, expected] of [
    [field + 'none', 'none'], ['- Agent assistance: Hermes implemented tests', 'field'],
    ['Hermes Agent assisted with changes.', 'legacy'], ['Hermes Agent implemented checks.', 'legacy'],
    [field + 'unknown', 'ambiguous'], [field + 'none\nHermes Agent assisted with docs.', 'ambiguous'],
    [field + 'no material assistance', 'ambiguous'], [field, 'missing'],
    ['<!-- Agent assistance: Codex drafted code -->\n```\nAgent assistance: none\n```', 'missing'],
    ['Document Hermes Agent usage; Codex policy.', 'missing'],
  ]) assert.equal(attribution(body, []), expected, body);
  const commits = [{ commit: { message: 'Change\n\nCo-authored-by: Claude <example@example.invalid>' } }];
  assert.equal(attribution(null, commits), 'trailer');
  assert.equal(attribution(field + 'none', commits), 'ambiguous');
});

const cutoff = '2026-04-04T00:00:00Z';
const closed = '2026-04-02T00:00:00Z';
const pr = (number, changes = {}) => ({
  number, state: 'closed', base: { ref: 'main' }, closed_at: closed, merged_at: closed,
  user: { login: 'private' }, body: 'private', labels: [], ...changes,
});

test('latest twenty distinct eligible closures by time then number, not API order', () => {
  const pulls = Array.from({ length: 21 }, (_, i) => pr(i + 1));
  pulls.push(pr(22, { state: 'open' }), pr(23, { base: { ref: 'other' } }),
    pr(24, { user: { login: 'dependabot[bot]' } }), pr(25, { user: { login: 'renovate[bot]' } }),
    pr(26, { closed_at: '2026-04-05T00:00:00Z' }), pr(21), pr(27, { closed_at: '2026-01-01T00:00:00Z' }),
    pr(28, { closed_at: cutoff, merged_at: null }));
  assert.deepEqual(sample(pulls, cutoff)?.map(p => p.number),
    [28, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
});

const main = 'a'.repeat(40);
const url = 'https://github.com/tehioant/monop/pull/';

test('summary reports evidence only: revert does not undo acceptance; rejection needs a label', () => {
  const body = 'Agent assistance: Codex drafted private tests';
  const pulls = [pr(1, { body }), pr(2, { body: 'Agent assistance: none', merged_at: null }),
    pr(3, { body, merged_at: null, labels: [{ name: 'rejected' }] }),
    pr(4, { body: 'Reverts #1', merged_at: cutoff, closed_at: cutoff }),
    pr(5, { body: 'Fixes #1', merged_at: null }), pr(6, { body: 'Agent assistance: unsure' })];
  const result = summarize(pulls, main, cutoff);
  assert.deepEqual(result?.all, { total: 6, merged: 3, rejected: 1, closedUnmerged: 2, reworked: 1 });
  assert.deepEqual(result.assisted, { total: 2, merged: 1, rejected: 1, closedUnmerged: 0, reworked: 1 });
  assert.deepEqual(result.disclosure, { assisted: 2, none: 1, missing: 2, ambiguous: 1 });
  assert.deepEqual(result.rows.find(row => row.url === url + 1), {
    url: url + 1, attribution: 'field', outcome: 'merged', rework: { revert: url + 4 },
  });
  assert.doesNotMatch(JSON.stringify(result), /private|unsure|Codex/);
  assert.equal(result.maintainerDecision, null);
});

test('only a later approval on a distinct revision evidences review rework', () => {
  const review = (state, commit_id, submitted_at) => ({ state, commit_id, submitted_at });
  const request = review('CHANGES_REQUESTED', 'old', '2026-04-01T00:00:00Z');
  const approval = review('APPROVED', 'new', '2026-04-01T01:00:00Z');
  const evidence = new Map([
    [1, { reviews: [approval, request] }], [2, { reviews: [request] }],
    [3, { reviews: [request, { ...approval, commit_id: 'old' }] }],
    [4, { reviews: [request, { ...approval, submitted_at: cutoff }] }],
  ]);
  const report = summarize([pr(1), pr(2), pr(3), pr(4)], main, cutoff, evidence);
  assert.deepEqual(report.rows.map(r => r.rework), [null, null, null, 'reviewedRevision']);
});

test('read-only collection paginates, reconciles commit counts and checks main again', () => {
  const root = 'repos/tehioant/monop/';
  const ref = 'git/ref/heads/main';
  const responses = new Map([
    [ref, { object: { sha: main } }],
    ['pulls?state=closed&base=main&per_page=100&page=1', Array(100).fill(pr(2, { state: 'open' }))],
    ['pulls?state=closed&base=main&per_page=100&page=2', [pr(1)]],
    ['pulls/1', { commits: 1 }],
    ['pulls/1/commits?per_page=100&page=1', [{ commit: { message: 'Add tests\n\nAssisted-by: Codex' } }]],
    ['pulls/1/reviews?per_page=100&page=1', []],
  ]);
  let reads = 0;
  const get = (cmd, args) => {
    assert.equal(cmd, 'gh');
    assert.deepEqual(args.slice(0, -1), ['api', '--hostname', 'github.com', '--method', 'GET']);
    assert.ok(args.at(-1).startsWith(root));
    const path = args.at(-1).slice(root.length);
    if (path === ref) reads++;
    assert.ok(responses.has(path), path);
    return JSON.stringify(responses.get(path));
  };
  const report = collect(get);
  assert.equal(report?.main, main);
  assert.ok(Date.parse(report.cutoff));
  assert.equal(report.assisted.total, 1);
  assert.equal(reads, 2);
  responses.set('pulls/1', { commits: 2 });
  assert.throws(() => collect(get), /Incomplete commits/);
});

test('a tool name without a positive contribution is not evidence', () => {
  for (const value of ['Codex was not used', 'Hermes Agent?', 'Claude', 'Codex: unclear']) {
    assert.equal(attribution(`Agent assistance: ${value}`, []), 'ambiguous');
  }
  assert.equal(attribution('Agent assistance: Codex: wrote the tests', []), 'field');
});
test('only a terminal trailer block counts, not a quoted example in prose', () => {
  const classify = message => attribution('', [{commit:{message}}]);
  assert.equal(classify('Guide\n\nExample:\nAssisted-by: Codex\nMore prose'), 'missing');
  assert.equal(classify('Assisted-by: Codex'), 'missing');
  assert.equal(classify('Change\n\nAssisted-by: Codex\nSigned-off-by: Reviewer'), 'trailer');
});
