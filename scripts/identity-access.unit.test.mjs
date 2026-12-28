import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { navigation, navigationModuleKey } from "../src/lib/constants/navigation.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("migration creates the identity access model without local credentials", () => {
  const sql = read("migrations/0001_foliar_fertilizer_access.up.sql");
  for (const table of [
    "app_users",
    "app_roles",
    "app_modules",
    "app_user_roles",
    "app_role_modules",
  ])
    assert.match(sql, new RegExp(`CREATE TABLE foliar_fertilizer\\.${table}`));
  assert.doesNotMatch(sql, /password|local_credentials|factory_sessions/i);
  assert.match(sql, /current_database\(\) <> 'production'/);
  assert.match(sql, /current_user <> 'foliar_fertilizer_owner'/);
});

test("Foliar navigation matches the original seed, later SQL and confirmed stock grants", () => {
  const sql = read("migrations/0001_foliar_fertilizer_access.up.sql");
  const seed = [...sql.matchAll(/\('([a-z][a-z0-9_]+)','[^']+','[^']+','(\/[a-z0-9_/-]+)',\d+\)/g)];
  assert.equal(seed.length, 43);
  const modules = new Map(seed.map(([, key, href]) => [href, key]));
  assert.equal(modules.size, 43);
  assert.equal(new Set(modules.values()).size, 43);
  assert.match(read("migrations/0003_factory_production_v1.up.sql"),
    /SET is_active=false\s+WHERE module_key IN \('bulk_production_orders','production_receipts'\)/);
  for (const href of ["/bulk-production-orders", "/production-receipts"])
    assert.ok(modules.delete(href));
  for (const file of [
    "0013_finished_goods_order_access",
    "0015_material_receiving_inspection",
    "0030_stock_products_bio_access",
    "0035_finished_goods_movement_reports",
  ]) {
    const source = read("migrations/" + file + ".up.sql");
    const row = source.match(/INSERT INTO foliar_fertilizer\.app_modules[^;]*?SELECT\s+'(\w+)','[^']+','[^']+','(\/[a-z0-9_/-]+)'/);
    assert.ok(row, file);
    assert.ok(!modules.has(row[2]), file);
    modules.set(row[2], row[1]);
  }
  assert.equal(modules.size, 45);
  // Verified in production on 2026-12-28. These three grants are not in the legacy seed.
  // Check the exact exceptions so a new unregistered route cannot silently pass.
  const hrefs = navigation.filter((item) => item.href).map((item) => item.href);
  assert.equal(hrefs.length, 36);
  assert.equal(new Set(hrefs).size, 36);
  assert.deepEqual(hrefs.filter((href) => !modules.has(href)).sort(),
    ["/production_pending_packing", "/stock_customer_materials", "/stock_raw_material_codes"]);
  modules.set("/production_pending_packing", "production_pending_packing");
  modules.set("/stock_customer_materials", "stock_customer_materials");
  modules.set("/stock_raw_material_codes", "stock_raw_material_codes");
  for (const href of hrefs) assert.equal(navigationModuleKey(href), modules.get(href), href);
});

test("runtime source has no development bypass or local password repository", () => {
  const source = [
    "src/server/auth/auth-service.ts",
    "src/server/auth/server-auth.ts",
    "src/server/auth/auth-http.ts",
    "app/api/auth/login/route.ts",
    ".env.example",
  ].map(read).join("\n");
  assert.doesNotMatch(source, /FACTORY_DEV_AUTH|loginWithLocalPassword|factory_local_credentials/);
  assert.match(source, /verifyFirebaseIdToken/);
  assert.match(source, /HttpOnly|httpOnly/);
});
