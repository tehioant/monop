import assert from "node:assert/strict";
import { test } from "node:test";
import { testDatabaseUrl } from "./database-url.ts";

test("database creation accepts only an explicit loopback target without connection overrides", () => {
  const local = "postgres://tester:fixture@127.0.0.1:55432/postgres";
  assert.equal(testDatabaseUrl(local), local);
  for (const input of [
    local.replace("127.0.0.1", "db.invalid"),
    `${local}?host=db.invalid`,
    `${local}#fragment`,
    local.replace("/postgres", "/"),
    local.replace("postgres:", "https:"),
    local.replace("127.0.0.1", "db.invalid,127.0.0.1"),
    local.replace(":55432", ""),
    local.replace(":fixture", ""),
    "not a URL",
    undefined,
  ]) {
    assert.throws(() => testDatabaseUrl(input), {
      message:
        "Use a disposable PostgreSQL instance on 127.0.0.1 with explicit credentials, port and database, without URL options.",
    });
  }
});
