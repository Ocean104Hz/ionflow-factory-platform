import { readFile } from "node:fs/promises";
import pg from "pg";

const mode = process.argv[2];
if (process.argv.length !== 3 || !["--check", "--confirm-target"].includes(mode)) {
  throw new Error("Use --check first; --confirm-target requires verified instance and backup");
}
if (!process.env.FACTORY_DB_OWNER_PASSWORD || process.env.NODE_ENV === "production") {
  throw new Error("Use the local Cloud SQL Proxy and existing FACTORY_DB_OWNER_PASSWORD");
}
const client = new pg.Client({
  host: "127.0.0.1", port: 5433, database: "production", user: "foliar_fertilizer_owner",
  password: process.env.FACTORY_DB_OWNER_PASSWORD, ssl: false,
  application_name: "material-receiving-inspection-migration", connectionTimeoutMillis: 5000,
});
const originalKinds = ["qc_organic_fertilizer", "nc_reports", "sample_submissions", "sample_submission_log", "lab_sample_receiving", "qc_product_weight_check"];
const kind = "material_receiving_inspection";
const expression = (kinds) => `kind=ANYARRAY[${kinds.map((value) => `'${value}'`).join(",")}]`;
async function preflight() {
  const result = await client.query(`SELECT current_database() AS db, current_user AS role,
    EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner,
    to_regclass('foliar_fertilizer.qc_documents') IS NOT NULL AS base,
    (SELECT regexp_replace(pg_get_expr(conbin,conrelid), '[[:space:]()]|::text','','g') FROM pg_constraint
      WHERE conrelid=to_regclass('foliar_fertilizer.qc_documents') AND conname='qc_documents_kind_check' AND contype='c' AND convalidated) AS kind_check,
    EXISTS (SELECT 1 FROM foliar_fertilizer.app_roles WHERE code='factory_admin' AND is_active) AS admin,
    EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key=$1 OR href='/material-receiving-inspection') AS module_exists,
    EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key=$1 AND href='/material-receiving-inspection' AND group_key='QC' AND is_active) AS module_matches,
    EXISTS (SELECT 1 FROM foliar_fertilizer.app_role_modules rm JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id WHERE r.code='factory_admin' AND rm.module_key=$1) AS admin_grant`, [kind]);
  const target = result.rows[0];
  if (target.db !== "production" || target.role !== "foliar_fertilizer_owner" || !target.owner || !target.base || !target.admin) throw new Error("Unexpected database target");
  const applied = target.kind_check === expression([...originalKinds, kind]) && target.module_matches && target.admin_grant;
  const fresh = target.kind_check === expression(originalKinds) && !target.module_exists && !target.admin_grant;
  console.log("Material receiving inspection preflight:", { ...target, applied });
  if (!applied && !fresh) throw new Error("Unexpected schema or partial migration; no changes made");
  return applied;
}
try {
  await client.connect();
  const applied = await preflight();
  if (mode === "--check") console.log("Preflight passed. No changes made.");
  else {
    if (!applied) await client.query(await readFile(new URL("../migrations/0015_material_receiving_inspection.up.sql", import.meta.url), "utf8"));
    if (!await preflight()) throw new Error("Migration verification failed");
    console.log("Material receiving inspection migration verified.");
  }
} finally {
  await client.end();
}
