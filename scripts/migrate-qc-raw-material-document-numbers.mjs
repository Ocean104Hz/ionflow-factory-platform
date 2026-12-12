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
  password:e.FACTORY_DB_OWNER_PASSWORD, ssl:false, application_name:"nan-qc-raw-material-document-numbers",
  connectionTimeoutMillis:5000, statement_timeout:30000 });
const numberTables = ["document_number_settings", "document_number_counters", "document_number_reservations"];
const tables = [...numberTables,"m_qc_receiving_sheet","m_qc_raw_material","r_qc_receiving_sheet_lines","r_qc_receiving_sheet_history","settings_masters","app_modules","app_users"];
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
    ((numberTables.includes(row.name)||row.name==="m_qc_receiving_sheet") && (!row.insertable||!row.writable)) ||
    ((row.name==="r_qc_receiving_sheet_lines"||row.name==="r_qc_receiving_sheet_history") && !row.insertable))) {
    throw new Error("Missing table or unexpected application permissions");
  }
  const {rows:columns} = await client.query(`SELECT table_name,column_name,data_type FROM information_schema.columns
    WHERE table_schema=$1 AND table_name=ANY($2::text[])`,[schema,[...numberTables,"m_qc_receiving_sheet","m_qc_raw_material"]]);
  const expected = [
    ["document_number_settings","year_format","text"],["document_number_settings","sequence_digits","integer"],
    ["document_number_settings","use_warehouse_code","boolean"],["document_number_reservations","warehouse_code","text"],
    ["document_number_reservations","year_format","text"],["document_number_reservations","sequence_digits","integer"],
    ["document_number_reservations","used_document_id","uuid"],["document_number_counters","last_seq","integer"],
    ...["m_qc_receiving_sheet","m_qc_raw_material"].flatMap(t=>[[t,"id","uuid"],[t,"document_number","text"],[t,"document_date","date"]])
  ];
  if(expected.some(([table,column,type])=>!columns.some(row=>row.table_name===table&&row.column_name===column&&row.data_type===type))) throw new Error("Migrations 0011 or 0016-0018 are not ready");
  const {rows:triggers} = await client.query(`SELECT c.relname AS relation,t.tgname AS name,t.tgenabled AS enabled,p.proname AS fn,p.prosecdef AS definer
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname=$1 AND NOT t.tgisinternal
    AND t.tgname IN ('qc_receiving_reserve_legacy_number','qc_receiving_reserve_paper_number')`,[schema]);
  if(![["m_qc_raw_material","qc_receiving_reserve_legacy_number"],["m_qc_receiving_sheet","qc_receiving_reserve_paper_number"]].every(([relation,name])=>triggers.some(row=>row.relation===relation&&row.name===name&&row.enabled==="O"&&row.fn==="qc_receiving_reserve_number"&&row.definer))) throw new Error("Existing QC number registry triggers are not ready");
  const {rows:[module]} = await client.query("SELECT is_active FROM foliar_fertilizer.app_modules WHERE module_key=$1",["qc_raw_material"]);
  if(!module?.is_active) throw new Error("QC module missing/inactive");
  const {rows:settings} = await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=$1",["qc_raw_material"]);
  console.log("Verified target:",target,"Existing QC settings:",settings);
  return settings.length===1;
}
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const ready=await preflight();
  await client.query("COMMIT");
  if(!apply) console.log(ready?"QC settings already present. No changes made.":"Preflight passed; QC settings can be registered. No changes made.");
  else {
    if(!ready) await client.query(await readFile(new URL("../migrations/0020_qc_raw_material_document_numbers.up.sql",import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    if(!await preflight()) throw new Error("QC registration verification failed");
    await client.query("COMMIT");
    console.log("QC raw material document number registration verified.");
  }
} catch(error) {
  await client.query("ROLLBACK").catch(()=>undefined);
  console.error(error instanceof Error?error.message:"Migration failed");
  process.exitCode=1;
} finally { await client.end().catch(()=>undefined); }
