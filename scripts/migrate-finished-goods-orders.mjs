import { readFile } from "node:fs/promises";
import pg from "pg";
const flags = new Set(process.argv.slice(2));
const check = flags.size === 1 && flags.has("--check");
const apply = flags.size === 3 && ["--confirm-target", "--backup-verified", "--prefix-confirmed"].every(flag => flags.has(flag));
if (!check && !apply) throw new Error("Use --check or --confirm-target --backup-verified --prefix-confirmed");
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected proxy configuration; no database changes made");
const client = new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",password:env.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:"nan-finished-goods-orders",connectionTimeoutMillis:5000,statement_timeout:45000});
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const {rows:[target]} = await client.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner");
  console.log("Verified target:", target);
  if (target.db !== "production" || target.role !== "foliar_fertilizer_owner" || !target.owner) throw new Error("Unexpected database target");
  const {rows:[state]} = await client.query(`SELECT EXISTS(SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='finished_goods_orders' AND is_active) AS module_active,
    (SELECT count(*)::int FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1','material_requisitions','fertilizer_powder_mixing','production_quality','packaging_report','packing_summary')) AS prerequisites,
    to_regclass('foliar_fertilizer.finished_goods_orders') IS NOT NULL AS table_exists,
    EXISTS(SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_orders') AS settings_exist`);
  console.log("FG preflight:",state);
  await client.query("COMMIT");
  if (!state.module_active || state.prerequisites !== 8 || state.table_exists || state.settings_exist) throw new Error("FG preflight blocked: missing prerequisites or already initialized; do not rerun blindly");
  if (check) console.log("PASS: preflight complete; no changes made");
  else {
    await client.query(await readFile(new URL("../migrations/0029_finished_goods_orders.up.sql", import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    const {rows:[setting]}=await client.query("SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_orders'");
    const {rows:[result]}=await client.query("SELECT count(*)::int AS documents FROM foliar_fertilizer.finished_goods_orders");
    const {rows:[access]}=await client.query("SELECT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','SELECT') AS can_read, has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','INSERT') AS can_insert");
    if (!setting || setting.prefix!=="FG-" || setting.year_format!=="YY" || setting.sequence_digits!==3 || setting.use_warehouse_code || result.documents!==0 || !access.can_read || !access.can_insert) throw new Error("Postflight mismatch; inspect committed migration before any retry");
    await client.query("COMMIT");
    console.log("PASS: FG migration 0029 postflight verified",{setting,result,access});
  }
} catch(error) { await client.query("ROLLBACK").catch(()=>undefined); console.error(error instanceof Error ? error.message : "FG migration failed"); process.exitCode=1; }
finally { await client.end().catch(()=>undefined); }
