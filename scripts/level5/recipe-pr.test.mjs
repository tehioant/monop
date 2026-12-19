import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { refresh } from "../lint-recipe.mjs";
import { maintain } from "../maintenance-recipe.mjs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const workflow = read(".github/workflows/ci.yml");
const stale = "before\n<!-- lint-recipe:start -->\nold\n<!-- lint-recipe:end -->\nafter";
let current;
refresh(workflow, stale, text => { current = text; });
const repo = "tehioant/monop";
const branch = "maintenance/lint-recipe";
const main = "a".repeat(40);
const head = "b".repeat(40);
const bot = "monop-automation";
const env = { GITHUB_REPOSITORY: repo, GITHUB_REF: "refs/heads/main", GITHUB_SHA: main,
  GITHUB_EVENT_NAME: "schedule", RECIPE_BOT: bot, RECIPE_APPROVAL: "schedule-write-and-ci", GITHUB_RUN_ID: "123" };

test("clean scheduled comparison has zero writes", async () => {
  assert.equal(await maintain(env, workflow, current, assert.fail), "clean");
});

const pulls = `pulls?state=open&head=tehioant:${branch}`;
const tree = "c".repeat(40);
const commit = "d".repeat(40);
const pr = { user: { login: bot }, number: 7, base: { ref: "main" },
  head: { ref: branch, sha: head, repo: { full_name: repo } } };
const file = text => ({ encoding: "base64", content: Buffer.from(text).toString("base64") });
function github(overrides = {}) {
  const responses = {
    user: { login: bot, type: "User" },
    "commits/main": { sha: main, commit: { tree: { sha: tree } } },
    [`contents/README.md?ref=${main}`]: file(stale),
    [`contents/.github/workflows/ci.yml?ref=${main}`]: file(workflow),
    [pulls]: [],
    [`git/matching-refs/heads/${branch}`]: [],
    [`git/trees/${tree}`]: { tree: [{ path: "README.md", mode: "100644", type: "blob" }] },
    [`git/commits/${head}`]: { tree: { sha: tree } },
    "git/trees": { sha: tree }, "git/commits": { sha: commit },
    "git/refs": { object: { sha: commit } },
    "pulls/7": { ...pr, state: "open", head: { ...pr.head, sha: commit } },
    pulls: { ...pr, head: { ...pr.head, sha: commit } },
    ...overrides,
  };
  const writes = [];
  const api = async (path, method = "GET", body) => {
    if (method !== "GET") writes.push({ path, method, body });
    assert.ok(Object.hasOwn(responses, path), path);
    return responses[path];
  };
  return { api, writes };
}

test("trusted drift creates a README-only bot branch and review PR", async () => {
  const { api, writes } = github();
  assert.equal(await maintain(env, workflow, stale, api), "created #7");
  assert.deepEqual(writes.map(w => [w.method, w.path]), [
    ["POST", "git/trees"], ["POST", "git/commits"], ["POST", "git/refs"], ["POST", "pulls"],
  ]);
  assert.deepEqual(writes[0].body, { base_tree: tree, tree: [
    { path: "README.md", mode: "100644", type: "blob", content: current },
  ] });
  assert.deepEqual(writes[1].body.parents, [main]);
  assert.deepEqual(writes[2].body, { ref: `refs/heads/${branch}`, sha: commit });
  assert.equal(writes[3].body.base, "main");
  assert.equal(writes[3].body.head, branch);
  assert.match(writes[3].body.body, /actions\/runs\/123/);
});

test("refuses unapproved identities, source drift and ambiguous ownership before writing", async () => {
  for (const [settings, responses, reason] of [
    [{ RECIPE_APPROVAL: "" }, {}, /approval/],
    [{ GITHUB_REPOSITORY: "fork/monop" }, {}, /trusted/],
    [{ GITHUB_REF: "refs/heads/other" }, {}, /trusted/],
    [{ GITHUB_EVENT_NAME: "push" }, {}, /trusted/],
    [{ RECIPE_BOT: "github-actions[bot]" }, {}, /check/],
    [{}, { user: { login: "other" } }, /check/],
    [{}, { "commits/main": { sha: head } }, /main/],
    [{}, { [`contents/README.md?ref=${main}`]: file(stale + "x") }, /main/],
    [{}, { [`contents/.github/workflows/ci.yml?ref=${main}`]: file("other") }, /main/],
    [{}, { [pulls]: [pr, pr] }, /ambiguous/],
    [{}, { [pulls]: [{ ...pr, user: { login: "other" } }] }, /ownership/],
  ]) {
    const { api, writes } = github(responses);
    await assert.rejects(maintain({ ...env, ...settings }, workflow, stale, api), reason);
    assert.deepEqual(writes, []);
  }
});

function existing(text, files = [{ filename: "README.md", status: "modified" }]) {
  return github({
    [pulls]: [pr],
    [`compare/${main}...${head}`]: { files, merge_base_commit: {sha: main} },
    [`contents/README.md?ref=${head}`]: file(text),
    [`git/refs/heads/${branch}`]: { object: { sha: commit } },
  });
}

test("same correction is a no-op; extra files and edits outside the recipe are refused", async () => {
  const duplicate = existing(current);
  assert.equal(await maintain(env, workflow, stale, duplicate.api), "unchanged #7");
  assert.deepEqual(duplicate.writes, []);
  for (const { api, writes } of [existing(current + "tampering"), existing(current, [
    { filename: "README.md", status: "modified" }, { filename: "package.json" },
  ])]) {
    await assert.rejects(maintain(env, workflow, stale, api), /scope/);
    assert.deepEqual(writes, []);
  }
});

test("updates the same bot PR without force or a second pull request", async () => {
  const { api, writes } = existing(stale.replace("old", "prior correction"));
  assert.equal(await maintain(env, workflow, stale, api), "updated #7");
  assert.deepEqual(writes.map(w => w.path), ["git/trees", "git/commits", `git/refs/heads/${branch}`]);
  assert.deepEqual(writes[1].body.parents, [main, head]);
  assert.equal(writes[2].method, "PATCH");
  assert.deepEqual(writes[2].body, { sha: commit, force: false });
});

test("publication transport scopes writes to the repository, fails closed and never follows redirects", async () => {
  const calls = [];
  const transport = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: false, status: 403 };
  };
  await assert.rejects(maintain(env, workflow, stale), /token|credential/);
  await assert.rejects(maintain({ ...env, RECIPE_TOKEN: "fixture" }, workflow, stale, undefined, transport), /403.*check/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/user");
  assert.equal(calls[0].opts.redirect, "error");
});

test("refuses mode changes and verifies the returned PR head and bot", async () => {
  const unsafe = github({ [`git/trees/${tree}`]: { tree: [
    { path: "README.md", mode: "120000", type: "blob" },
  ] } });
  await assert.rejects(maintain(env, workflow, stale, unsafe.api), /mode/);
  assert.deepEqual(unsafe.writes, []);
  const moved = github({ "pulls/7": { ...pr, state: "open" } });
  await assert.rejects(maintain(env, workflow, stale, moved.api), /head/);
  const wrong = github({ pulls: pr });
  await assert.rejects(maintain(env, workflow, stale, wrong.api), /head/);
});
test("an unexpected ref receipt stops before opening a PR", async () => {
  const { api, writes } = github({ "git/refs": { object: { sha: head } } });
  await assert.rejects(maintain(env, workflow, stale, api), /ref/);
  assert.equal(writes.at(-1).path, "git/refs");
});
test("updates a recipe-only PR without dropping unrelated newer main prose", async()=>{
 const fork = "e".repeat(40);
 const old = stale.replace("before", "older intro");
 const {api,writes}=github({[pulls]:[pr],
  [`compare/${main}...${head}`]:{files:[{filename:"README.md",status:"modified"}], merge_base_commit:{sha:fork}},
  [`contents/README.md?ref=${fork}`]:file(old),
  [`contents/README.md?ref=${head}`]:file(old.replace("old\n", "previous recipe\n")),
  [`git/refs/heads/${branch}`]:{object:{sha:commit}},
 });
 assert.equal(await maintain(env,workflow,stale,api),"updated #7");
 assert.equal(writes[0].body.tree[0].content,current);
});
test("resume a verified orphan by opening only its missing PR; refuse other owners, closed PRs and unexpected content", async()=>{
 const author={login:bot};
 const prior={author,committer:author,parents:[{sha:main}],files:[{filename:'README.md',status:'modified'}],commit:{tree:{sha:tree}}};
 const history=`pulls?state=closed&head=tehioant:${branch}&per_page=100`;
 const input={
  [`git/matching-refs/heads/${branch}`]:[{ref:`refs/heads/${branch}`,object:{sha:commit}}],
  [`commits/${commit}`]:prior,[history]:[],[`contents/README.md?ref=${commit}`]:file(current),
 };
 const {api,writes}=github(input);
 assert.equal(await maintain(env,workflow,stale,api),"created #7");
 assert.deepEqual(writes.map(x=>x.path),['pulls']);
 for(const delta of [
  {[`commits/${commit}`]:{...prior,author:{login:'stranger'}}},
  {[history]:[{head:{sha:head}},{head:{sha:commit}}]},
  {[history]:Array(100).fill(pr)},
  {[`contents/README.md?ref=${commit}`]:file(current+'other')},
  {[`commits/${commit}`]:{...prior,files:[]}},
 ]){
  const attempt=github({...input,...delta});
  await assert.rejects(maintain(env,workflow,stale,attempt.api),/orphan/);
  assert.deepEqual(attempt.writes,[]);
 }
});
