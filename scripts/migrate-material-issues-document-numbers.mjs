import { readFile } from "node:fs/promises";
import pg from "pg";
const mode = process.argv[2];
const apply = mode === "--confirm-target";
if (!(mode === "--check" && process.argv.length === 3) &&
    !(apply && process.argv.length === 4 && process.argv[3] === "--backup-verified")) {
  throw new Error("Use --check first; --confirm-target --backup-verified only after verifying the proxy instance and backup");
}
const e = process.env, schema = "foliar_fertilizer", owner = "foliar_fertilizer_owner", app = "foliar_fertilizer_app";
if (!e.FACTORY_DB_OWNER_PASSWORD || e.NODE_ENV === "production" ||
    e.FACTORY_DB_HOST !== "127.0.0.1" || e.FACTORY_DB_PORT !== "5433" ||
    e.FACTORY_DB_NAME !== "production" || e.FACTORY_DB_SCHEMA !== schema || e.FACTORY_DB_USER !== app) {
  throw new Error("Unexpected local proxy configuration; no changes made");
}
const client = new pg.Client({ host:"127.0.0.1", port:5433, database:"production", user:owner,
  password:e.FACTORY_DB_OWNER_PASSWORD, ssl:false, application_name:"nan-material-issues-document-numbers",
  connectionTimeoutMillis:5000, statement_timeout:30000 });
const numberTables = ["document_number_settings", "document_number_counters", "document_number_reservations"];
const types = ["material_issues"];
const tables = [...numberTables,"m_material_issues","settings_masters","app_modules","app_users"];
async function preflight() {
  const {rows:[target]} = await client.query(`SELECT current_database() AS db, current_user AS role,
    EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=$1 AND pg_get_userbyid(nspowner)=current_user) AS owner`,[schema]);
  if(target.db !== "production" || target.role !== owner || !target.owner) throw new Error("Unexpected database target");
  const {rows:actual} = await client.query(`SELECT c.relname AS name, pg_get_userbyid(c.relowner) AS owner,
    has_table_privilege($3,c.oid,'SELECT') AS readable, has_table_privilege($3,c.oid,'INSERT') AS insertable,
    has_table_privilege($3,c.oid,'UPDATE') AS writable
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) AND c.relkind='r'`,[schema,tables,app]);
  if(actual.length!==tables.length || actual.some(row=>row.owner!==owner || !row.readable ||
    ((numberTables.includes(row.name)||["m_material_issues"].includes(row.name)) && (!row.insertable||!row.writable)))) {
    throw new Error("Missing table or unexpected application permissions");
  }
  const {rows:columns} = await client.query(`SELECT table_name,column_name,data_type FROM information_schema.columns
    WHERE table_schema=$1 AND table_name=ANY($2::text[])`,[schema,[...numberTables,"m_material_issues"]]);
  const expected = [
    ["document_number_settings","year_format","text"],["document_number_settings","sequence_digits","integer"],
    ["document_number_settings","use_warehouse_code","boolean"],["document_number_reservations","warehouse_code","text"],
    ["document_number_reservations","year_format","text"],["document_number_reservations","sequence_digits","integer"],
    ["document_number_reservations","used_document_id","uuid"],["document_number_counters","last_seq","integer"],
    ["m_material_issues","id","text"],["m_material_issues","document_number","text"],["m_material_issues","document_date","date"],["m_material_issues","archived_at","timestamp with time zone"]
  ];
  if(expected.some(([table,column,type])=>!columns.some(row=>row.table_name===table&&row.column_name===column&&row.data_type===type))) throw new Error("Migrations 0007 or 0016-0018 are not ready");
  const {rows:modules} = await client.query("SELECT module_key,is_active FROM foliar_fertilizer.app_modules WHERE module_key=ANY($1::text[])",[types]);
  if(modules.length!==1 || modules.some(row=>!row.is_active)) throw new Error("Material Issues module missing/inactive");
  const {rows:prior} = await client.query("SELECT document_type FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('wip_receiving_issuing')");
  if(prior.length!==1) throw new Error("Migration 0022 not verified");
  const {rows:settings} = await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[])",[types]);
  console.log("Verified target:",target,"Existing Material Issues settings:",settings);
  return settings.length===1;
}
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const ready=await preflight();
  await client.query("COMMIT");
  if(!apply) console.log(ready?"Material Issues settings already present. No changes made.":"Preflight passed; Material Issues settings can be registered. No changes made.");
  else {
    if(!ready) await client.query(await readFile(new URL("../migrations/0023_material_issues_document_numbers.up.sql",import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    if(!await preflight()) throw new Error("Material Issues registration verification failed");
    await client.query("COMMIT");
    console.log("Material Issues document number registration verified.");
  }
} catch(error) {
  await client.query("ROLLBACK").catch(()=>undefined);
  console.error(error instanceof Error?error.message:"Migration failed");
  process.exitCode=1;
} finally { await client.end().catch(()=>undefined); }
