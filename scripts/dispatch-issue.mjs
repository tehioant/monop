import { execFileSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { claim } from "./ops-claim.mjs";

const repo = "tehioant/monop";

export function receive(id, now, io) {
  if (!/^[1-9]\d{0,15}$/.test(id)) throw Error("Invalid comment ID");
  const comment = io.read(`repos/${repo}/issues/comments/${id}`);
  if (String(comment.id) !== id) throw Error("Wrong comment");
  const number =
    /^https:\/\/api\.github\.com\/repos\/tehioant\/monop\/issues\/([1-9]\d*)$/.exec(
      comment.issue_url,
    )?.[1];
  if (!number) return;
  const issue = io.read(`repos/${repo}/issues/${number}`);
  dispatch(comment, issue, now, io);
}

export function dispatch(comment, issue, now, { claim, start }) {
  const age = now - Date.parse(comment.created_at);
  if (
    !Number.isSafeInteger(comment.id) ||
    comment.id < 1 ||
    !Number.isSafeInteger(issue.number) ||
    issue.number < 1 ||
    comment.user?.id !== 47829208 ||
    comment.user.login !== "tehioant" ||
    comment.user.type !== "User" ||
    comment.issue_url !==
      `https://api.github.com/repos/${repo}/issues/${issue.number}` ||
    comment.body !== "/monop review" ||
    comment.minimized ||
    comment.created_at !== comment.updated_at ||
    !(age >= 0 && age <= 300000) ||
    issue.pull_request ||
    issue.state !== "open" ||
    !issue.labels?.some((l) => l.name === "ready-for-agent")
  )
    return;
  if (claim(`review-${comment.id}`))
    start(["review", repo, String(issue.number), String(comment.id)]);
}

if (import.meta.main) {
  const { MONOP_REVIEW_RUNNER: runner, MONOP_REVIEW_STATE: state } =
    process.env;
  if (!runner || !isAbsolute(runner) || !state)
    throw Error("No approved review runner configured");
  receive(process.argv[2], Date.now(), {
    read: (path) =>
      JSON.parse(
        execFileSync("gh", ["api", "--hostname", "github.com", path], {
          timeout: 10000,
          encoding: "utf8",
        }),
      ),
    claim: (key) => claim(state, key),
    start: (args) =>
      execFileSync(runner, args, {
        shell: false,
        env: { PATH: "/usr/bin:/bin" },
        cwd: "/",
        timeout: 30000,
        stdio: "ignore",
      }),
  });
}