import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

test("Foliar release report distinguishes missing modules from inactive roles", async (t) => {
  if (!process.env.PG18_BIN) return t.skip("Needs PG18_BIN");
  const report = readFileSync("scripts/release/foliar-menu.sql", "utf8");
  const connect = await scratchDatabase(t);
  const db = await connect();
  try {
    await assert.rejects(db.query(report), /UNEXPECTED_LEGACY_CONTEXT/);
    await db.query(`ROLLBACK;
      CREATE SCHEMA foliar_fertilizer;
      CREATE ROLE foliar_fertilizer_app NOLOGIN;
      CREATE TABLE foliar_fertilizer.app_roles (id int, code text, is_active boolean);
      CREATE TABLE foliar_fertilizer.app_modules (module_key text, href text, is_active boolean);
      CREATE TABLE foliar_fertilizer.app_role_modules (role_id int, module_key text);
      INSERT INTO foliar_fertilizer.app_roles VALUES (1,'factory_admin',true),(2,'inactive',false);
      INSERT INTO foliar_fertilizer.app_modules VALUES ('dashboard','/dashboard',true),
        ('stock_customer_materials','/stock_customer_materials',true);
      INSERT INTO foliar_fertilizer.app_role_modules VALUES (1,'dashboard'),(2,'stock_customer_materials');
      GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
      GRANT SELECT ON ALL TABLES IN SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
      SET ROLE foliar_fertilizer_app`);
    const result = await db.query(report);
    const { rows } = result.find(({ command }) => command === "SELECT");
    assert.deepEqual(rows.map((r) => [r.module_key, r.registered, r.active_roles, r.admin_grant]), [
      ["dashboard", true, "1", true],
      ["stock_customer_materials", true, "0", false],
      ["stock_raw_material_codes", false, "0", false],
    ]);
  } finally {
    await db.end();
  }
});
