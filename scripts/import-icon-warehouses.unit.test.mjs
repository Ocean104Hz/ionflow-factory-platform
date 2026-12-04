import { test } from "node:test";
import assert from "node:assert/strict";
import { sourceWarehouses, buildImportPlan, validateTarget, runImport } from "./import-icon-warehouses.mjs";

const validate = (_state, row) => row.kind === "warehouses" && row.parentId === "" && row.active ? "" : "invalid";
const existing = (code, name, overrides = {}) => {
  const payload = { id: `test-${code}`, kind: "warehouses", code, name, active: true, aliases: [], ...overrides };
  return { id: payload.id, kind: payload.kind, code: payload.code, payload };
};
const logger = { log() {}, table() {} };

test("41 source records map into existing Nan master shape without parent guesses", () => {
  assert.equal(sourceWarehouses.length, 41);
  const result = buildImportPlan([], validate);
  assert.equal(result.planned.length, 41);
  assert.equal(result.skipped.length, 0);
  const ff = result.planned.find((row) => row.code === "W2-FF");
  assert.equal(ff.name, "คลัง - FF");
  assert.equal(ff.parentId, "");
  assert.equal(ff.type, "สถานที่");
  assert.equal(ff.active, true);
  assert.equal(new Set(result.planned.map((row) => row.id)).size, 41);
});

test("preserve test warehouses and skip same code including inactive and case variants", () => {
  const old = [existing("TS-001", "test"), existing("w2-ff", "local name", { active: false })];
  const original = structuredClone(old);
  const result = buildImportPlan(old, validate);
  assert.equal(result.planned.length, 40);
  assert.equal(result.skipped[0].code, "W2-FF");
  assert.equal(result.skipped[0].active, false);
  assert.deepEqual(old, original);
});

test("skip conflicting name or alias without reassigning codes", () => {
  const result = buildImportPlan([existing("LOCAL", "Local", { aliases: ["คลัง - FF"] })], validate);
  assert.equal(result.planned.length, 40);
  assert.equal(result.skipped[0].reason, "existing name or alias");
});

test("reject source duplicates, colliding IDs, and invalid master validation", () => {
  assert.throws(() => buildImportPlan([], validate, [sourceWarehouses[0], sourceWarehouses[0]]), /SOURCE_INVALID/);
  assert.throws(() => buildImportPlan([existing("OTHER", "Other", { id: "icon-warehouse-W2-FF" })], validate), /MASTER_ID_COLLISION/);
  assert.throws(() => buildImportPlan([], () => "invalid"), /MASTER_VALIDATION_FAILED/);
});

const env = { FACTORY_DB_ENABLED: "true", FACTORY_DB_HOST: "127.0.0.1", FACTORY_DB_PORT: "5433", FACTORY_DB_NAME: "production", FACTORY_DB_SCHEMA: "foliar_fertilizer", FACTORY_DB_USER: "foliar_fertilizer_app", FACTORY_DB_PASSWORD: "fake-test-password" };
test("target guard rejects another schema, role, port and implicit write", () => {
  assert.equal(validateTarget(env, ["--check"]).user, "foliar_fertilizer_app");
  for (const [key, value] of [["FACTORY_DB_SCHEMA", "public"], ["FACTORY_DB_USER", "postgres"], ["FACTORY_DB_PORT", "5432"]]) assert.throws(() => validateTarget({ ...env, [key]: value }, ["--apply"]));
  assert.throws(() => validateTarget(env, []));
});

// Test double at PostgreSQL boundary; no live database is touched.
function fakeClient({ failAt = 0, validTarget = true } = {}) {
  let committed = [existing("TS-001", "test")];
  let transaction = [];
  let writes = 0;
  const calls = [];
  return { calls, get committed() { return committed; }, async query(sql, params = []) {
    calls.push(sql);
    if (sql.startsWith("BEGIN")) { transaction = structuredClone(committed); return {}; }
    if (sql.includes("current_database()")) return { rows: [{ db: validTarget ? "production" : "other", role: "foliar_fertilizer_app", master_table: true, readable: true, insertable: true }] };
    if (sql.includes("pg_advisory_xact_lock")) return {};
    if (sql.startsWith("SELECT id, kind, code, payload")) return { rows: structuredClone(transaction) };
    if (sql.startsWith("INSERT")) {
      if (++writes === failAt) throw new Error("simulated insert failure");
      const [id, kind, code, json] = params;
      transaction.push({ id, kind, code, payload: JSON.parse(json) });
      return { rowCount: 1, rows: [{ id }] };
    }
    if (sql === "COMMIT") { committed = structuredClone(transaction); return {}; }
    if (sql === "ROLLBACK") { transaction = []; return {}; }
    throw new Error("Unexpected SQL");
  } };
}

test("preflight does not insert, and wrong target fails closed", async () => {
  const c = fakeClient();
  const result = await runImport(c, "--check", validate, logger);
  assert.equal(result.toInsert, 41);
  assert.equal(result.inserted, 0);
  assert.equal(c.committed.length, 1);
  assert.ok(!c.calls.some((sql) => sql.startsWith("INSERT")));
  const wrong = fakeClient({ validTarget: false });
  await assert.rejects(runImport(wrong, "--apply", validate, logger), /Unexpected target/);
  assert.ok(wrong.calls.includes("ROLLBACK"));
});

test("apply inserts once, preserves previous rows and repeats safely", async () => {
  const c = fakeClient();
  const first = await runImport(c, "--apply", validate, logger);
  assert.equal(first.inserted, 41);
  assert.equal(c.committed.length, 42);
  assert.equal(c.committed[0].code, "TS-001");
  assert.ok(c.calls.some((sql) => sql.includes("pg_advisory_xact_lock")));
  const repeat = await runImport(c, "--apply", validate, logger);
  assert.equal(repeat.inserted, 0);
  assert.equal(repeat.skipped, 41);
  assert.equal(c.committed.length, 42);
});

test("partial failure rolls back the entire import", async () => {
  const c = fakeClient({ failAt: 4 });
  await assert.rejects(runImport(c, "--apply", validate, logger), /simulated insert failure/);
  assert.equal(c.committed.length, 1);
  assert.ok(c.calls.includes("ROLLBACK"));
  assert.ok(!c.calls.includes("COMMIT"));
});
