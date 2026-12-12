import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { factoryRegistry, normalizeRegistryCode } from "../src/server/factories/repository.ts";

// Only an isolated local initdb fixture. Never fall back to application credentials.
const dir = process.env.REGISTRY_TEST_PGDATA;
const password = process.env.REGISTRY_TEST_PASSWORD;
const migration = await readFile(new URL("../migrations/0030_company_factory_foundation.up.sql", import.meta.url), "utf8");
let client;
before(async () => {
  assert.ok(dir && password && path.dirname(dir) === path.resolve(tmpdir()));
  assert.match(path.basename(dir), /^registry-test-[0-9a-f-]{36}$/);
  client = new pg.Client({ host: "127.0.0.1", port: 59637, database: "production",
    user: "foliar_fertilizer_owner", password, ssl: false, connectionTimeoutMillis: 3000 });
  await client.connect();
  const { rows: [identity] } = await client.query(
    "SELECT current_setting('data_directory') AS dir, to_regnamespace('foliar_fertilizer') AS existing");
  assert.equal(path.resolve(identity.dir), dir);
  assert.equal(identity.existing, null);
  await client.query("CREATE ROLE foliar_fertilizer_app; CREATE SCHEMA foliar_fertilizer; GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app");
});
after(async () => { await client?.end(); });

test("migration is atomic on failure before commit", async () => {
  assert.match(migration, /^BEGIN;[\s\S]+COMMIT;\s*$/);
  await assert.rejects(client.query(migration.replace(/COMMIT;\s*$/, "SELECT 1/0; COMMIT;")), { code: "22012" });
  await client.query("ROLLBACK");
  const result = await client.query("SELECT to_regclass('foliar_fertilizer.companies') c, to_regclass('foliar_fertilizer.factories') f");
  assert.deepEqual(result.rows[0], { c: null, f: null });
});

test("migration commits and rejects replay without touching the registry", async () => {
  await client.query(migration);
  await assert.rejects(client.query(migration), { code: "P0001" });
  await client.query("ROLLBACK");
});

const company = "INSERT INTO foliar_fertilizer.companies(code,name) VALUES ($1,$2) RETURNING id";
const factory = "INSERT INTO foliar_fertilizer.factories(company_id,code,name) VALUES ($1,$2,$3) RETURNING id";

function scenario(name, check) {
  test(name, async () => {
    await client.query("BEGIN");
    try {
      const { rows: [parent] } = await client.query(company, ["TEST_1", "บริษัททดสอบ"]);
      await check(parent.id);
    } finally { await client.query("ROLLBACK"); }
  });
}

scenario("normalized duplicate company code", async () => {
  await assert.rejects(client.query(company, [normalizeRegistryCode("test_1"), "test"]), { code: "23505" });
});
scenario("global factory uniqueness across companies", async id => {
  const { rows: [other] } = await client.query(company, ["TEST_2", "test"]);
  await client.query(factory, [id, "FAC", "test"]);
  await assert.rejects(client.query(factory, [other.id, normalizeRegistryCode("fac"), "test"]), { code: "23505" });
});
scenario("invalid company reference", async () => {
  await assert.rejects(client.query(factory, [crypto.randomUUID(), "FAC", "test"]), { code: "23503" });
});
scenario("company deletion is restricted", async id => {
  await client.query(factory, [id, "FAC", "test"]);
  // PostgreSQL 18 distinguishes restrict_violation from an invalid FK on insert.
  await assert.rejects(client.query("DELETE FROM foliar_fertilizer.companies WHERE id=$1", [id]), {
    code: "23001", constraint: "factories_company_id_fkey",
  });
});
scenario("multiple factories, DRAFT default and registry reads as runtime role", async id => {
  const { rows: [first] } = await client.query(factory, [id, "Z-1", "โรงงาน"]);
  await client.query(factory, [id, "A-2", "โรงงาน"]);
  await client.query("SET LOCAL ROLE foliar_fertilizer_app");
  const repo = factoryRegistry(client);
  const parent = await repo.companyById(id);
  assert.equal(parent.status, "INACTIVE");
  assert.deepEqual(await repo.companyByCode(" test_1 "), parent);
  const row = await repo.factoryById(first.id);
  assert.equal(row.company_id, id);
  assert.equal(row.status, "DRAFT");
  assert.ok(row.created_at instanceof Date && row.updated_at instanceof Date);
  assert.deepEqual(await repo.factoryByCode("z-1"), row);
  assert.deepEqual((await repo.factoriesByCompany(id)).map(item => item.code), ["A-2", "Z-1"]);
});
scenario("runtime role cannot write", async id => {
  await client.query("SET LOCAL ROLE foliar_fertilizer_app");
  await assert.rejects(client.query(factory, [id, "FAC", "test"]), { code: "42501" });
});
for (const table of ["companies", "factories"]) {
  for (const [field, value] of [["code", "x"], ["code", "  "], ["name", " \t\n"], ["status", "UNKNOWN"]]) {
    scenario(`${table} rejects invalid ${field} (${JSON.stringify(value)})`, async id => {
      const sql = table === "companies" ? company : factory;
      const params = table === "companies" ? ["TEST_2", "test"] : [id, "FAC", "test"];
      await client.query(sql, params);
      await assert.rejects(client.query(`UPDATE foliar_fertilizer.${table} SET ${field}=$1`, [value]), { code: "23514" });
    });
  }
}
