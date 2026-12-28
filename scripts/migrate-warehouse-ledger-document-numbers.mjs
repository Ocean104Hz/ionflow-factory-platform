import { readFile } from "node:fs/promises";
import pg from "pg";

const flags = process.argv.slice(2);
const check = flags.length === 1 && flags[0] === "--check";
const apply = flags.length === 2 && ["--confirm-target", "--backup-verified"].every((flag) => flags.includes(flag));
if (!check && !apply) throw new Error("Use --check or --confirm-target --backup-verified");
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected proxy/owner configuration; no database changes made");
const client = new pg.Client({ host: "127.0.0.1", port: 5433, database: "production", user: "foliar_fertilizer_owner",
  password: env.FACTORY_DB_OWNER_PASSWORD, ssl: false, application_name: "nan-warehouse-ledger-numbers", connectionTimeoutMillis: 5000, statement_timeout: 45000 });
const types = ["material_receiving_inspection", "organic_extraction_material_ledger", "effervescent_material_ledger"];
const state = async () => (await client.query(`SELECT current_database() AS db, current_user AS role,
  (SELECT count(*)::int FROM foliar_fertilizer.app_modules WHERE module_key = ANY($1) AND is_active) AS active_modules,
  (SELECT count(*)::int FROM foliar_fertilizer.document_number_settings WHERE document_type = ANY($1)) AS settings,
  (SELECT count(*)::int FROM foliar_fertilizer.qc_documents WHERE kind = ANY($1) AND deleted_at IS NULL AND coalesce(payload->>'document_no','') = '')
    + (SELECT count(*)::int FROM foliar_fertilizer.organic_documents WHERE kind = ANY($1) AND deleted_at IS NULL AND coalesce(payload->>'doc_no','') = '') AS unnumbered_documents`, [types])).rows[0];
try {
  await client.connect();
  const before = await state();
  console.log("Preflight:", before);
  if (before.db !== "production" || before.role !== "foliar_fertilizer_owner" || before.active_modules !== 3 || before.settings !== 0)
    throw new Error("Preflight blocked: unexpected target or already migrated; do not rerun blindly");
  if (check) console.log("PASS: preflight complete; no changes made");
  else {
    await client.query(await readFile(new URL("../migrations/0039_warehouse_ledger_document_numbers.up.sql", import.meta.url), "utf8"));
    const after = await state();
    if (after.settings !== 3 || after.unnumbered_documents !== 0) throw new Error("Postflight mismatch; inspect before retrying");
    console.log("PASS: migration 0039 verified", after);
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Document number migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
