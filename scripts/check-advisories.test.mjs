import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { publicInventory } from "./check-advisories.mjs";

const registry = "https://registry.npmjs.org";
const locked = (name, version, fields = {}) => ({
  version,
  resolved: `${registry}/${name}/-/${name.split("/").at(-1)}-${version}.tgz`,
  ...fields,
});
const aliasPath = "packages/app/node_modules/alias";
const lock = {
  lockfileVersion: 3,
  packages: {
    "": {},
    "node_modules/root-tool": locked("root-tool", "4.0.0", { dev: true }),
    "packages/server": { name: "@atlas/server", version: "0.0.0" },
    "node_modules/@atlas/server": { link: true, resolved: "packages/server" },
    "packages/server/node_modules/fastify": locked("fastify", "5.12.8"),
    "packages/app": { name: "@atlas/app", version: "0.0.0" },
    "node_modules/@atlas/app": { link: true, resolved: "packages/app" },
    "packages/app/node_modules/fastify": locked("fastify", "5.12.8"),
    "node_modules/fastify": locked("fastify", "5.0.0"),
    [aliasPath]: locked("@public/lib", "1.2.3-beta.1+build.7", {
      name: "@public/lib",
      optional: true,
    }),
    "node_modules/@internal/other-registry": {
      version: "1.2.3",
      resolved: "https://private.example/other-registry.tgz",
    },
    "node_modules/@internal/marked-private": locked(
      "@internal/marked-private",
      "1.2.3",
      { private: true },
    ),
    "node_modules/@internal/from-git": {
      version: "1.2.3",
      resolved: "git+https://private.example/repo.git#commit",
    },
    "node_modules/@internal/from-file": {
      version: "1.2.3",
      resolved: "file:private.tgz",
    },
    "node_modules/pkg/node_modules/embedded": {
      version: "1.2.3",
      inBundle: true,
    },
  },
};
const expected = {
  "@public/lib": ["1.2.3-beta.1+build.7"],
  fastify: ["5.0.0", "5.12.8"],
  "root-tool": ["4.0.0"],
};
const checked = "checked 4 public npm name/version pairs";
const advisory = {
  name: "fastify",
  id: 123,
  url: "https://example.com/advisory",
  severity: "high",
  vulnerable_versions: "*",
  title: "fixture-only advisory text",
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "monop-advisories-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runner = join(dir, "scripts", "check-advisories.mjs");
  mkdirSync(join(dir, "scripts"));
  copyFileSync(new URL("./check-advisories.mjs", import.meta.url), runner);
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify(lock));
  return (body, status = 200) => {
    const preload = `
      let calls = 0;
      let request;
      globalThis.fetch = async (url, options) => {
        calls++;
        request = [url, options.method, options.redirect, options.headers,
          options.body, options.signal instanceof AbortSignal];
        if (${status} === 0) throw Error('fixture-only network detail');
        return new Response(${JSON.stringify(body)}, { status: ${status} });
      };
      process.on('exit', () => {
        if (calls !== 1 || JSON.stringify(request) !== JSON.stringify([
          '${registry}/-/npm/v1/security/advisories/bulk', 'POST', 'error', { 'content-type': 'application/json' },
          ${JSON.stringify(JSON.stringify(expected))}, true,
        ])) process.exitCode = 99;
      });`;
    const result = spawnSync(
      process.execPath,
      [
        "--permission",
        "--allow-fs-read=*",
        "--import",
        `data:text/javascript,${encodeURIComponent(preload)}`,
        runner,
      ],
      {
        encoding: "utf8",
        timeout: 5000,
        env: {
          NODE_ENV: "production",
          npm_config_omit: "dev optional peer",
          npm_config_workspaces: "false",
          npm_config_workspace: "@atlas/engine",
          npm_config_registry: "https://example.com/",
        },
      },
    );
    assert.ifError(result.error);
    return [result.status, result.stdout.trim(), result.stderr.trim()];
  };
}

test("the command sends the exact root and workspace inventory regardless of npm options", (t) => {
  const run = fixture(t);
  assert.deepEqual(run("{}"), [
    0,
    `npm advisories: clean (0 directly affected packages; ${checked})`,
    "",
  ]);
  assert.deepEqual(
    run(
      JSON.stringify({
        fastify: [advisory, { ...advisory, id: 124, severity: "low" }],
      }),
    ),
    [
      1,
      `npm advisories: findings (1 directly affected packages; info=0, low=0, moderate=0, high=1, critical=0; ${checked})`,
      "",
    ],
  );
});

test("bad, incomplete, failed or unexpected bulk responses are unavailable, never clean", (t) => {
  const run = fixture(t);
  for (const [body, status] of [
    ["[]", 200],
    ["null", 200],
    ["", 200],
    ["{", 200],
    [null, 204],
    ["{}", 206],
    ["{}", 503],
    ["{}", 302],
    ["", 0],
    ['{"fastify":[]}', 200],
    ['{"error":"fixture-only detail"}', 200],
    [
      JSON.stringify({ fastify: [{ ...advisory, vulnerable_versions: null }] }),
      200,
    ],
    [
      JSON.stringify({ fastify: [{ ...advisory, name: "not-requested" }] }),
      200,
    ],
    [
      JSON.stringify({
        "not-requested": [{ ...advisory, name: "not-requested" }],
      }),
      200,
    ],
  ]) {
    assert.deepEqual(run(body, status), [
      2,
      "",
      "npm advisories: unavailable (no valid lockfile audit result)",
    ]);
  }
});

test("malformed or ambiguous public lock entries are rejected", () => {
  for (const delta of [
    { version: "^1.2.3" },
    { version: "1.2.3-01" },
    { name: "@public/wrong-name" },
    { resolved: "https://registry.npmjs.org/@public/lib/-/other-1.2.3.tgz" },
    { resolved: undefined },
  ]) {
    const packages = {
      ...lock.packages,
      [aliasPath]: { ...lock.packages[aliasPath], ...delta },
    };
    assert.throws(() => publicInventory({ ...lock, packages }));
  }
  assert.throws(() => publicInventory({ ...lock, lockfileVersion: 2 }));
  assert.throws(() => publicInventory({ ...lock, packages: { "": {} } }));
});
