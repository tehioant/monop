import { execFileSync } from 'node:child_process';

const repo = 'tehioant/monop';
const tool = /^(?:Hermes(?: Agent)?|Codex|Claude(?: Code)?|Copilot|ChatGPT)\b/i;

function contribution(line) {
  return tool.test(line) && /^[ :–—-]+(?:assisted|implemented|drafted|wrote|helped|generated|added|updated|reviewed|fixed|prepared|created|refactored|suggested|tested)\b/i.test(line.replace(tool, ''));
}

function visibleLines(body) {
  let fence;
  return (body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/).filter(line => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = undefined;
      return false;
    }
    fence = marker;
    return !marker && !/^(?: {4}|\t|\s*>)/.test(line);
  }).map(line => line.trim().replace(/^[-*] +/, ''));
}

export function attribution(body, commits) {
  const lines = visibleLines(body);
  const fields = lines.flatMap(line => line.match(/^Agent assistance:\s*(.+)$/i)?.[1]?.trim() || []);
  const legacy = lines.some(contribution);
  const trailer = commits.some(({ commit }) => {
    const blocks = commit.message.trim().split(/\r?\n\r?\n/);
    if (blocks.length < 2) return false;
    const trailers = blocks.at(-1).split(/\r?\n/);
    if (!trailers.every(line => /^[\w-]+:\s*\S/.test(line))) return false;
    return trailers.some(line => {
      const value = line.match(/^(?:Co-authored-by|Assisted-by|Generated-by):\s*(.+)$/i)?.[1];
      return value && tool.test(value);
    });
  });
  if (fields.length > 1) return 'ambiguous';
  if (/^none\.?$/i.test(fields[0])) return legacy || trailer ? 'ambiguous' : 'none';
  if (fields.length) return contribution(fields[0]) ? 'field' : 'ambiguous';
  if (legacy) return 'legacy';
  return trailer ? 'trailer' : 'missing';
}

export function sample(pulls, cutoff) {
  const eligible = pulls.filter(p => p.state === 'closed' && p.base.ref === 'main' &&
    Date.parse(p.closed_at) <= Date.parse(cutoff) &&
    !/^(?:dependabot(?:-preview)?|renovate|greenkeeper|snyk-bot)(?:\[bot\])?$/i.test(p.user?.login));
  const unique = new Map(eligible.map(p => [p.number, p]));
  return [...unique.values()].sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at) ||
    b.number - a.number).slice(0, 20);
}

function link(number) {
  if (!Number.isSafeInteger(number) || number < 1) throw Error('Invalid PR number');
  return `https://github.com/${repo}/pull/${number}`;
}

function correction(original, pulls) {
  if (!original.merged_at) return null;
  for (const p of pulls) {
    if (!(Date.parse(p.merged_at) > Date.parse(original.merged_at))) continue;
    for (const line of visibleLines(p.body)) {
      const match = line.match(/^(Reverts|Fixes|Corrects) (?:PR )?#(\d+)\.?$/i);
      if (match && Number(match[2]) === original.number) {
        return /^reverts/i.test(line) ? { revert: link(p.number) } : { correction: link(p.number) };
      }
    }
  }
  return null;
}

function revision(reviews = [], closed) {
  const submitted = reviews.filter(r => r.commit_id && Date.parse(r.submitted_at) <= Date.parse(closed));
  const changed = submitted.some(r => r.state === 'CHANGES_REQUESTED' && submitted.some(a =>
    a.state === 'APPROVED' && a.commit_id !== r.commit_id && Date.parse(a.submitted_at) > Date.parse(r.submitted_at)));
  return changed ? 'reviewedRevision' : null;
}

function counts(rows) {
  const totals = { total: rows.length, merged: 0, rejected: 0, closedUnmerged: 0, reworked: 0 };
  for (const row of rows) {
    totals[row.outcome]++;
    if (row.rework) totals.reworked++;
  }
  return totals;
}

export function summarize(pulls, main, cutoff, evidence = new Map()) {
  const selected = sample(pulls, cutoff);
  const disclosure = { assisted: 0, none: 0, missing: 0, ambiguous: 0 };
  const assisted = row => ['field', 'legacy', 'trailer'].includes(row.attribution);
  const rows = selected.map(p => {
    const rejected = p.labels.some(label => /^rejected$/i.test(label.name));
    const row = {
      url: link(p.number),
      attribution: attribution(p.body, evidence.get(p.number)?.commits ?? []),
      outcome: p.merged_at ? 'merged' : rejected ? 'rejected' : 'closedUnmerged',
      rework: correction(p, selected) ?? revision(evidence.get(p.number)?.reviews, p.closed_at),
    };
    disclosure[assisted(row) ? 'assisted' : row.attribution]++;
    return row;
  });
  return {
    main, cutoff, all: counts(rows), assisted: counts(rows.filter(assisted)), disclosure, rows,
    maintainerDecision: null,
  };
}

export function collect(exec = execFileSync) {
  function get(path) {
    const args = ['api', '--hostname', 'github.com', '--method', 'GET', `repos/${repo}/${path}`];
    return JSON.parse(exec('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  }
  function pages(path) {
    const results = [];
    for (let page = 1; page <= 100; page++) {
      const batch = get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      if (!Array.isArray(batch)) throw Error('Expected GitHub list');
      results.push(...batch);
      if (batch.length < 100) return results;
    }
    throw Error('Pagination limit exceeded');
  }
  const ref = 'git/ref/heads/main';
  const main = get(ref).object.sha;
  if (!/^[a-f0-9]{40}$/.test(main)) throw Error('Invalid main SHA');
  const cutoff = new Date().toISOString();
  const pulls = pages('pulls?state=closed&base=main');
  const evidence = new Map();
  for (const { number } of sample(pulls, cutoff)) {
    link(number);
    const path = `pulls/${number}`;
    const commits = pages(`${path}/commits`);
    if (commits.length !== get(path).commits) throw Error(`Incomplete commits for #${number}`);
    evidence.set(number, { commits, reviews: pages(`${path}/reviews`) });
  }
  if (get(ref).object.sha !== main) throw Error('main changed; rerun the report');
  return summarize(pulls, main, cutoff, evidence);
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(collect(), null, 2));
  } catch {
    console.error('Unable to verify the complete sample. Check gh access, pagination and main stability.');
    process.exitCode = 1;
  }
}
