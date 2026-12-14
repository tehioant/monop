import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");
const script = "scripts/generate-api-reference.mjs";
const server = "packages/server/src";
const routes = `${server}/account/routes.ts`;
const flows = `${server}/account/flows.ts`;
const engine = "packages/engine/src/types.ts";

test("--check rejects independent source changes without loading the server", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "api-reference-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  symlinkSync(
    join(root, "node_modules"),
    join(cwd, "node_modules"),
    "junction",
  );
  for (const path of [
    script,
    "docs/api-reference.md",
    `${server}/server.ts`,
    `${server}/readiness.ts`,
    `${server}/db.ts`,
    routes,
    flows,
    `${server}/protocol.ts`,
    engine,
    "packages/engine/src/cards.ts",
  ]) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    copyFileSync(join(root, path), join(cwd, path));
  }
  const check = () =>
    spawnSync(process.execPath, [script, "--check"], { cwd, encoding: "utf8" });
  const baseline = check();
  assert.equal(baseline.status, 0, baseline.stderr);
  assert.ok(
    readFileSync(join(cwd, "docs/api-reference.md"), "utf8").includes(
      "| GET | `/account` | HTTP | Yes | 200 (default) |",
    ),
  );
  for (const [path, from, to, diagnostic] of [
    [routes, "app.post('/account/begin'", "app.put('/account/start'"],
    [routes, "flows.status(bearer(req))", "flows.status()"],
    [
      `${server}/server.ts`,
      "  });\n  // The connections",
      "  }, {prefix: '/v2'});\n  // The connections",
    ],
    [
      `${server}/server.ts`,
      "identityStore(sql), (token, cancelFlows)",
      "identityStore(sql), undefined, (token, cancelFlows)",
    ],
    [routes, "if (erase)", "if (!erase)"],
    [flows, "sha256url(verifier)", "sha256url(code)"],
    [
      `${server}/db.ts`,
      "token, name: account.name",
      "token, displayName: account.name",
    ],
    [routes, "code(401)", "code(403)"],
    [routes, "{ url }", "{ redirect: url }"],
    [`${server}/readiness.ts`, "status: ready", "state: ready"],
    [`${server}/server.ts`, "400 : 503", "400 : 500"],
    [
      `${server}/server.ts`,
      "registerReadiness(app,",
      "skipReadiness(app,",
      /Missing Fastify registration: registerReadiness/,
    ],
    [
      `${server}/server.ts`,
      "accountRoutes(account,",
      "skipAccounts(account,",
      /Missing Fastify registration: accountRoutes/,
    ],
    [
      flows,
      "token ? await store.account(token)",
      "false ? await store.account(token)",
    ],
    [flows, "{43}", "{44}"],
    [routes, "{43}", "{44}"],
    [`${server}/server.ts`, "websocket: true", "websocket: false"],
    [flows, "provider, mode, challenge", "provider, mode, challenge, extra"],
    [flows, "if (!token)", "if (token)"],
    [flows, "authenticated: !!account", "signedIn: !!account"],
    [flows, "linked: true", "linked: 1"],
    [flows, "token: string; name", "token: string; displayName"],
    [`${server}/protocol.ts`, "resumed: boolean", "resumed?: boolean"],
    [engine, "target?: PlayerId", "target: PlayerId"],
    [engine, "handSize: number", "handSize: string"],
    [engine, "upgrades: CardId[]", "upgrades?: CardId[]"],
  ]) {
    await t.test(`${path}: ${from}`, () => {
      const file = join(cwd, path);
      const original = readFileSync(file, "utf8");
      assert.ok(original.includes(from), from);
      writeFileSync(file, original.replace(from, to));
      const result = check();
      writeFileSync(file, original);
      assert.equal(
        result.status,
        1,
        `${from}: ${result.stderr || result.stdout}`,
      );
      assert.match(
        result.stderr,
        diagnostic ?? /docs\/api-reference\.md is stale/,
      );
    });
  }
});
