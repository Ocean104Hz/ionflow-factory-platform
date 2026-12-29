import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { failureReason } from "../src/server/failure-reason.ts";

test("database waits, lost connections and SQL errors get distinct reasons", () => {
  assert.equal(failureReason(new Error("timeout exceeded when trying to connect")), "DB_CONNECT_TIMEOUT");
  assert.equal(failureReason(new Error("Connection terminated due to connection timeout")), "DB_CONNECT_TIMEOUT");
  assert.equal(failureReason(new Error("Query read timeout")), "DB_QUERY_TIMEOUT");
  assert.equal(failureReason(new Error("Connection terminated unexpectedly")), "DB_CONNECTION_LOST");
  assert.equal(failureReason(Object.assign(new Error("x"), { code: "57014" })), "57014");
  assert.equal(failureReason(Object.assign(new Error("x"), { code: "AUTH_UNAVAILABLE" })), "AUTH_UNAVAILABLE");
});

test("a missing table, column or grant is named", () => {
  const reason = (code, message) => failureReason(Object.assign(new Error(message), { code }));
  assert.equal(reason("42P01", 'relation "factory.items" does not exist'), "42P01 factory.items");
  assert.equal(reason("42703", 'column "code_new" does not exist'), "42703 code_new");
  assert.equal(reason("42501", "permission denied for table items"), "42501 items");
  assert.equal(reason("42P01", 'relation "a b" does not exist'), "42P01");
  assert.equal(reason("22P02", 'relation "items" does not exist'), "22P02");
});

test("messages and unusual codes never reach the log", () => {
  assert.equal(failureReason(new Error('invalid input syntax: "secret"')), "UNEXPECTED");
  assert.equal(failureReason({ code: "password=secret" }), "UNEXPECTED");
  assert.equal(failureReason(null), "UNEXPECTED");
});

test("the production route logs only the reason, area and method", () => {
  const route = readFileSync(new URL("../app/api/production-v1/route.ts", import.meta.url), "utf8");
  assert.match(route, /console\.error\(`PRODUCTION_V1_REQUEST_FAILED \$\{request\.method\} \$\{Object\.hasOwn\(productionModules, area\) \? area : "unknown"\} \$\{failureReason\(error\)\}`\)/);
  assert.equal(route.match(/failure\(error, request\)/g)?.length, 2);
});
