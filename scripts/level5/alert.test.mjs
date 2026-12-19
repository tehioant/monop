import { test } from "node:test";
import assert from "node:assert/strict";
import { route, publish } from "../route-alert.mjs";
const event = {
  project: "app",
  group: "456",
  trigger: "new",
  title: "private",
  stack: "private",
  user: { email: "private" },
  url: "private",
};
test("only fixed public text and ownership cross the public issue boundary", () => {
  const calls = [];
  for (const trigger of ["new", "rising"])
    route(
      { ...event, trigger },
      {
        project: "app",
        claim: (key) => key === "alert-456",
        post: (path, payload) => calls.push([path, payload]),
      },
    );
  assert.deepEqual(
    calls,
    ["new", "rising"].map((trigger) => [
      "repos/tehioant/monop/issues",
      {
        title: `Investigate a ${trigger} app error`,
        body: "App owner: review the matching notification in the private error tracker. Keep incident details private.",
        labels: ["area:app"],
        assignees: ["tehioant"],
      },
    ]),
  );
});
test("unapproved signals and duplicates make no public request", () => {
  for (const delta of [
    { project: "other" },
    { group: 0 },
    { group: "../42" },
    { group: ["42"] },
    { trigger: "new: private" },
    { trigger: "resolved" },
  ]) {
    route(
      { ...event, ...delta },
      { project: "app", claim: assert.fail, post: assert.fail },
    );
  }
  route(event, { project: "app", claim: () => false, post: assert.fail });
  route(
    { ...event, project: undefined },
    { claim: assert.fail, post: assert.fail },
  );
});
test("a write response is not proof of correct routing", () => {
  const payload = {
    title: "new",
    body: "private tracker",
    labels: ["area:app"],
    assignees: ["tehioant"],
  };
  const api = (path, data) => {
    if (data) return { number: 81 };
    assert.equal(path, "repos/tehioant/monop/issues/81");
    return {
      ...payload,
      number: 81,
      state: "open",
      labels: [{ name: "area:app" }],
      assignees: [{ login: "tehioant" }],
    };
  };
  assert.equal(publish(api, "repos/tehioant/monop/issues", payload), 81);
  assert.throws(() =>
    publish(
      (path, data) => ({ ...api(path, data), assignees: [] }),
      "repos/tehioant/monop/issues",
      payload,
    ),
  );
});
