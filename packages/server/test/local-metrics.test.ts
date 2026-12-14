import assert from "node:assert/strict";
import { test } from "node:test";
import { localMetricsHook } from "../src/diagnostics.ts";

test("only opted-in development responses print cumulative request metrics without request data", async () => {
  const enabled = { NODE_ENV: "development", LOCAL_METRICS: "1" };
  assert.equal(localMetricsHook({ NODE_ENV: "development" }), undefined);
  assert.equal(localMetricsHook({ LOCAL_METRICS: "1" }), undefined);
  assert.equal(
    localMetricsHook({ ...enabled, NODE_ENV: "production" }),
    undefined,
  );
  assert.equal(localMetricsHook({ ...enabled, LOCAL_METRICS: "0" }), undefined);

  const lines: string[] = [];
  const onResponse = localMetricsHook(enabled, (line) => lines.push(line));
  assert.ok(onResponse);
  const request = {
    url: "/fake?code=private",
    body: { player: "fake-player" },
  };
  const reply = { elapsedTime: 2.5, request };
  await onResponse(request, reply);
  await onResponse(request, { ...reply, elapsedTime: 7.5 });
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      { event: "local_http", requests: 1, meanMs: 2.5 },
      { event: "local_http", requests: 2, meanMs: 5 },
    ],
  );
});
