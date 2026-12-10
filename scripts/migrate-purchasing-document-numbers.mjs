import { readFile } from "node:fs/promises";
import pg from "pg";
const mode = process.argv[2];
if (process.argv.length !== 3 || !["--check", "--confirm-target"].includes(mode))
  throw new Error("Use --check first; --confirm-target only after verifying the proxy instance and backup");
if (!process.env.FACTORY_DB_OWNER_PASSWORD || process.env.NODE_ENV === "production" ||
    process.env.FACTORY_DB_HOST !== "127.0.0.1" || process.env.FACTORY_DB_PORT !== "5433" ||
    process.env.FACTORY_DB_NAME !== "production" || process.env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    process.env.FACTORY_DB_USER !== "foliar_fertilizer_app")
  throw new Error("Unexpected local proxy configuration; no changes made");
const client = new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",
  password:process.env.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:"nan-purchasing-document-numbers",connectionTimeoutMillis:5000,statement_timeout:10000});
const types = ["pr", "purchase_orders"];
const tables = ["document_number_settings", "document_number_counters", "document_number_reservations", "purchasing_documents", "settings_masters", "app_modules", "app_users"];
async function preflight() {
  const {rows:[target]} = await client.query(`SELECT current_database() AS db,current_user AS role,
    EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner`);
  if (target.db!=="production" || target.role!=="foliar_fertilizer_owner" || !target.owner) throw new Error("Unexpected database target");
  const {rows:actualTables}=await client.query(`SELECT c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
      has_table_privilege('foliar_fertilizer_app',c.oid,'SELECT') AS readable,
      has_table_privilege('foliar_fertilizer_app',c.oid,'INSERT') AND has_table_privilege('foliar_fertilizer_app',c.oid,'UPDATE') AS writable
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='foliar_fertilizer' AND c.relname=ANY($1::text[]) AND c.relkind='r'`,[tables]);
  if (actualTables.length!==tables.length || actualTables.some(row=>row.owner!=="foliar_fertilizer_owner" || !row.readable ||
    ((row.name.startsWith("document_number_")||row.name==="purchasing_documents") && !row.writable))) throw new Error("Missing table or unexpected permissions");
  const {rows:columns}=await client.query(`SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns
    WHERE table_schema='foliar_fertilizer' AND table_name IN ('document_number_settings','document_number_reservations','purchasing_documents')`);
  const expected = [["document_number_settings","year_format","text"],["document_number_settings","sequence_digits","integer"],
    ["document_number_settings","use_warehouse_code","boolean"],["document_number_reservations","warehouse_code","text"],
    ["document_number_reservations","year_format","text"],["document_number_reservations","sequence_digits","integer"],
    ["document_number_reservations","used_document_id","uuid"],["purchasing_documents","document_no","text"],["purchasing_documents","kind","text"]];
  if (expected.some(([table,column,type])=>!columns.some(row=>row.table_name===table&&row.column_name===column&&row.data_type===type)))
    throw new Error("Migrations 0016-0018 or purchasing schema are not ready");
  const {rows:[index]}=await client.query(`SELECT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('foliar_fertilizer.purchasing_document_number') AND indisunique AND indisvalid) AS valid`);
  if(!index.valid) throw new Error("Purchasing document uniqueness index missing");
  const {rows:modules}=await client.query("SELECT module_key FROM foliar_fertilizer.app_modules WHERE module_key=ANY($1::text[]) AND is_active",[types]);
  if(modules.length!==2) throw new Error("PR or PO module missing/inactive");
  const {rows:settings}=await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[]) ORDER BY document_type",[types]);
  console.log("Verified target:",target,"Existing settings:",settings);
  return settings.length===2;
}
try {
  await client.connect();
  const ready=await preflight();
  if(mode==="--check") console.log(ready?"PR/PO settings already present. No changes made.":"Preflight passed; missing PR/PO settings can be registered. No changes made.");
  else {
    if(!ready) await client.query(await readFile(new URL("../migrations/0019_purchasing_document_numbers.up.sql",import.meta.url),"utf8"));
    if(!await preflight()) throw new Error("PR/PO registration verification failed");
    console.log("Purchasing document number registration verified.");
  }
} finally {await client.end();}
