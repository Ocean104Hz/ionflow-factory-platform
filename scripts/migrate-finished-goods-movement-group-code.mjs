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
  password: env.FACTORY_DB_OWNER_PASSWORD, ssl: false, application_name: "nan-movement-group-code", connectionTimeoutMillis: 5000, statement_timeout: 45000 });
const state = async () => (await client.query(`SELECT current_database() AS db, current_user AS role,
  to_regclass('foliar_fertilizer.finished_goods_movement_report_lines') IS NOT NULL AS table_exists,
  (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='finished_goods_movement_report_lines'
    AND column_name='group_code' AND data_type='text' AND is_nullable='NO') AS code_columns,
  has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_movement_report_lines','SELECT') AND
    has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_movement_report_lines','INSERT') AS app_access,
  (SELECT count(*)::int FROM foliar_fertilizer.finished_goods_movement_report_lines) AS lines`)).rows[0];
try {
  await client.connect();
  const before = await state();
  console.log("Preflight:", before);
  if (before.db !== "production" || before.role !== "foliar_fertilizer_owner" || !before.table_exists || !before.app_access || before.code_columns !== 0)
    throw new Error("Preflight blocked: unexpected target or already migrated; do not rerun blindly");
  if (check) console.log("PASS: preflight complete; no changes made");
  else {
    await client.query(await readFile(new URL("../migrations/0038_finished_goods_movement_group_code.up.sql", import.meta.url), "utf8"));
    const after = await state();
    if (after.code_columns !== 1 || !after.app_access || after.lines !== before.lines) throw new Error("Postflight mismatch; inspect before retrying");
    console.log("PASS: migration 0038 verified", after);
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Movement group code migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
