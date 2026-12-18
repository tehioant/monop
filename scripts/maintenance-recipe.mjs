import { readFileSync } from "node:fs";
import { refresh } from "./lint-recipe.mjs";

const repo = "tehioant/monop";
const branch = "maintenance/lint-recipe";

function corrected(workflow, readme) {
  let result = readme;
  refresh(workflow, readme, text => { result = text; });
  return result;
}

async function source(api, path, sha) {
  const file = await api(`contents/${path}?ref=${sha}`);
  if (file.encoding !== "base64") throw new Error("Unavailable source");
  return Buffer.from(file.content, "base64").toString("utf8");
}

async function trustedBase(env, api, workflow, readme) {
  if (env.RECIPE_APPROVAL !== "schedule-write-and-ci") throw new Error("Missing maintainer approval");
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== "refs/heads/main" ||
      env.GITHUB_EVENT_NAME !== "schedule" || !/^\d+$/.test(env.GITHUB_RUN_ID)) {
    throw new Error("Expected trusted main schedule");
  }
  const actor = await api("user");
  if (!env.RECIPE_BOT || actor.login !== env.RECIPE_BOT || actor.type !== "User" || actor.login.endsWith("[bot]")) {
    throw new Error("Approved machine account required to trigger check and lint");
  }
  const base = await api("commits/main");
  if (base.sha !== env.GITHUB_SHA || await source(api, "README.md", base.sha) !== readme ||
      await source(api, ".github/workflows/ci.yml", base.sha) !== workflow) {
    throw new Error("Inputs do not match scheduled main");
  }
  await checkMode(api, base.commit.tree.sha);
  return base;
}

async function checkMode(api, sha) {
  const { tree } = await api(`git/trees/${sha}`);
  const entry = tree.find(file => file.path === "README.md");
  if (entry?.mode !== "100644" || entry.type !== "blob") throw new Error("Unsafe README mode");
}

function verifyOwner(pr, bot) {
  if (pr.user.login !== bot || pr.base.ref !== "main" || pr.head.repo?.full_name !== repo ||
      pr.head.ref !== branch || !/^[a-f0-9]{40}$/.test(pr.head.sha)) {
    throw new Error("Unexpected PR ownership or target");
  }
}

function github(token, request) {
  return async (path, method = "GET", body) => {
    if (!token) throw new Error("Missing machine account credential for check and lint");
    const target = path === "user" ? path : `repos/${repo}/${path}`;
    const response = await request(`https://api.github.com/${target}`, {
      method, redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`GitHub ${response.status}: stop and verify bot access, branch and required checks`);
    }
    return response.json();
  };
}

export async function maintain(env, workflow, readme, api, request = fetch) {
  api ??= github(env.RECIPE_TOKEN, request);
  const next = corrected(workflow, readme);
  if (next === readme) return "clean";
  const base = await trustedBase(env, api, workflow, readme);
  const prs = await api(`pulls?state=open&head=tehioant:${branch}`);
  if (!Array.isArray(prs) || prs.length > 1) throw new Error("ambiguous PR list");
  const [pr] = prs;
  if (pr) {
    verifyOwner(pr, env.RECIPE_BOT);
    const { files } = await api(`compare/${base.sha}...${pr.head.sha}`);
    if (files.length !== 1 || files[0].filename !== "README.md" || files[0].status !== "modified") {
      throw new Error("PR files outside recipe scope");
    }
    const prior = await api(`git/commits/${pr.head.sha}`);
    await checkMode(api, prior.tree.sha);
    const previous = await source(api, "README.md", pr.head.sha);
    if (corrected(workflow, previous) !== next) throw new Error("README outside recipe scope");
    if (previous === next) return `unchanged #${pr.number}`;
  }
  const title = "docs: refresh the README lint recipe";
  const run = `https://github.com/${repo}/actions/runs/${env.GITHUB_RUN_ID}`;
  const tree = await api("git/trees", "POST", {
    base_tree: base.commit.tree.sha,
    tree: [{ path: "README.md", mode: "100644", type: "blob", content: next }],
  });
  const { sha } = await api("git/commits", "POST", {
    tree: tree.sha, parents: pr ? [base.sha, pr.head.sha] : [base.sha], message: `${title}\n\n${run}`,
  });
  const ref = pr
    ? await api(`git/refs/heads/${branch}`, "PATCH", { sha, force: false })
    : await api("git/refs", "POST", { ref: `refs/heads/${branch}`, sha });
  if (ref.object?.sha !== sha) throw new Error("Unexpected ref receipt");
  return confirmPull(api, env.RECIPE_BOT, pr, sha, title, run);
}

async function confirmPull(api, bot, pr, sha, title, run) {
  const target = pr ?? await api("pulls", "POST", {
    title, base: "main", head: branch,
    body: `Scheduled recipe refresh: ${run}\n\nReview the README-only change and require check and lint.\n\nAgent assistance: none`,
  });
  if (!Number.isSafeInteger(target.number) || (!pr && target.head.sha !== sha)) {
    throw new Error("Unexpected PR head or number");
  }
  const live = await api(`pulls/${target.number}`);
  verifyOwner(live, bot);
  if (live.state !== "open" || live.number !== target.number || live.head.sha !== sha) {
    throw new Error("Unconfirmed PR head: inspect the branch before retrying");
  }
  return `${pr ? "updated" : "created"} #${target.number}`;
}
if (import.meta.main) {
  console.log(await maintain(process.env,
    readFileSync(".github/workflows/ci.yml", "utf8"), readFileSync("README.md", "utf8")));
}
