import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { claim } from "./ops-claim.mjs";

export function publish(api, path, data) {
  const { number } = api(path, data);
  if (!Number.isSafeInteger(number) || number < 1)
    throw Error("Missing issue number");
  const issue = api(`${path}/${number}`);
  if (
    issue.number !== number ||
    issue.state !== "open" ||
    issue.title !== data.title ||
    issue.body !== data.body ||
    issue.labels.length !== 1 ||
    issue.labels[0].name !== data.labels[0] ||
    issue.assignees.length !== 1 ||
    issue.assignees[0].login !== data.assignees[0]
  )
    throw Error("Incorrect routing");
  return number;
}

export function route(event, { project, claim, post }) {
  if (
    !project ||
    event.project !== project ||
    typeof event.group !== "string" ||
    !/^[1-9]\d{0,19}$/.test(event.group) ||
    !["new", "rising"].includes(event.trigger)
  )
    return;
  if (!claim(`alert-${event.group}`)) return;
  return post("repos/tehioant/monop/issues", {
    title: `Investigate a ${event.trigger} app error`,
    body: "App owner: review the matching notification in the private error tracker. Keep incident details private.",
    labels: ["area:app"],
    assignees: ["tehioant"],
  });
}

function github(path, data) {
  const args = ["api", "--hostname", "github.com", path];
  if (data) args.push("--method", "POST", "--input", "-");
  return JSON.parse(
    execFileSync("gh", args, {
      input: JSON.stringify(data),
      timeout: 15000,
      stdio: ["pipe", "pipe", "ignore"],
    }),
  );
}

if (import.meta.main) {
  const { MONOP_ALERT_PROJECT: project, MONOP_ALERT_STATE: state } =
    process.env;
  if (!project || !state) throw Error("No approved alert route configured");
  try {
    const number = route(JSON.parse(readFileSync(0, "utf8")), {
      project,
      claim: (key) => claim(state, key),
      post: (path, body) => publish(github, path, body),
    });
    if (number) console.log(number);
  } catch {
    console.error(
      "Alert delivery unconfirmed; reconcile privately before retrying.",
    );
    process.exitCode = 1;
  }
}