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
  password: env.FACTORY_DB_OWNER_PASSWORD, ssl: false, application_name: "nan-material-issue-flags", connectionTimeoutMillis: 5000, statement_timeout: 45000 });
const state = async () => (await client.query(`SELECT current_database() AS db, current_user AS role,
  to_regclass('foliar_fertilizer.r_material_issue_items') IS NOT NULL AS table_exists,
  (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='r_material_issue_items'
    AND column_name IN ('is_damaged','is_additional') AND data_type='boolean' AND is_nullable='NO') AS flag_columns,
  EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('foliar_fertilizer.r_material_issue_items') AND conname='material_issue_items_one_flag_check') AS one_flag_rule,
  has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.r_material_issue_items','SELECT,INSERT') AS app_access,
  (SELECT count(*)::int FROM foliar_fertilizer.r_material_issue_items) AS lines,
  (SELECT count(*)::int FROM foliar_fertilizer.r_material_issue_items WHERE damaged_quantity > 0 OR additional_quantity > 0) AS lines_with_quantity`)).rows[0];
try {
  await client.connect();
  const before = await state();
  console.log("Preflight:", before);
  if (before.db !== "production" || before.role !== "foliar_fertilizer_owner" || !before.table_exists || !before.app_access || before.flag_columns !== 0)
    throw new Error("Preflight blocked: unexpected target or already migrated; do not rerun blindly");
  if (check) console.log("PASS: preflight complete; no changes made");
  else {
    await client.query(await readFile(new URL("../migrations/0037_material_issue_item_flags.up.sql", import.meta.url), "utf8"));
    const after = await state();
    if (after.flag_columns !== 2 || !after.one_flag_rule || !after.app_access || after.lines !== before.lines) throw new Error("Postflight mismatch; inspect before retrying");
    console.log("PASS: migration 0037 verified", after);
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Material issue flags migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
