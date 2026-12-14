import { readFile } from "node:fs/promises";
import pg from "pg";

const flags = process.argv.slice(2);
const check = flags.length === 1 && flags[0] === "--check";
const apply = flags.length === 2 && new Set(flags).size === 2 && ["--confirm-target", "--backup-verified"].every(flag => flags.includes(flag));
if (!check && !apply) throw new Error("Use --check or --confirm-target --backup-verified");
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected proxy/owner configuration; no database changes made");
const client = new pg.Client({ host: "127.0.0.1", port: 5433, database: "production", user: "foliar_fertilizer_owner",
  password: env.FACTORY_DB_OWNER_PASSWORD, ssl: false, application_name: "nan-bio-access", connectionTimeoutMillis: 5000, statement_timeout: 45000 });
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const { rows: [target] } = await client.query(`SELECT current_database() AS db, current_user AS role,
    EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner`);
  console.log("Verified target:", target);
  if (target?.db !== "production" || target?.role !== "foliar_fertilizer_owner" || target?.owner !== true) throw new Error("Unexpected target; no changes made");
  const { rows: [state] } = await client.query(`SELECT
    EXISTS(SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='stock_products' AND group_key='WAREHOUSE' AND is_active) AS stock_active,
    EXISTS(SELECT 1 FROM foliar_fertilizer.app_roles WHERE code='factory_admin' AND is_active) AS admin_active,
    to_regclass('foliar_fertilizer.finished_goods_orders') IS NOT NULL AS migration_0029_table_exists,
    EXISTS(SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='stock_products_bio' OR href='/stock_products_bio') AS bio_exists`);
  const { rows: [rights] } = await client.query(`SELECT
    has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.m_stock_documents','SELECT') AND has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.m_stock_documents','INSERT') AS documents,
    has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.r_stock_document_lines','SELECT') AND has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.r_stock_document_lines','INSERT') AS lines`);
  console.log("BIO access preflight:", state, rights);
  await client.query("COMMIT");
  if (!state?.stock_active || !state?.admin_active || !state?.migration_0029_table_exists || state?.bio_exists !== false || !rights?.documents || !rights?.lines) throw new Error("BIO preflight blocked; inspect state, do not rerun blindly");
  if (check) console.log("PASS: preflight complete; no changes made");
  else {
    await client.query(await readFile(new URL("../migrations/0030_stock_products_bio_access.up.sql", import.meta.url), "utf8"));
    await client.query("BEGIN READ ONLY");
    const { rows } = await client.query(`SELECT m.module_key, m.href, m.group_key, m.is_active, r.code
      FROM foliar_fertilizer.app_modules m JOIN foliar_fertilizer.app_role_modules rm ON rm.module_key=m.module_key
      JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id WHERE m.module_key='stock_products_bio'`);
    if (rows.length !== 1 || rows[0].href !== "/stock_products_bio" || rows[0].group_key !== "WAREHOUSE" || !rows[0].is_active || rows[0].code !== "factory_admin") throw new Error("Postflight mismatch; inspect migration before retrying");
    await client.query("COMMIT");
    console.log("PASS: BIO access migration 0030 verified", rows);
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "BIO access migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
