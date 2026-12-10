import { readFile } from "node:fs/promises";
import pg from "pg";
const mode=process.argv[2], apply=mode==="--confirm-target"&&process.argv[3]==="--backup-verified";
if(!(mode==="--check"&&process.argv.length===3)&&!(apply&&process.argv.length===4))throw new Error("Use --check; --confirm-target --backup-verified only after verifying target and backup");
const e=process.env;
if(!e.FACTORY_DB_OWNER_PASSWORD||e.NODE_ENV==="production"||e.FACTORY_DB_HOST!=="127.0.0.1"||e.FACTORY_DB_PORT!=="5433"||e.FACTORY_DB_NAME!=="production"||e.FACTORY_DB_SCHEMA!=="foliar_fertilizer"||e.FACTORY_DB_USER!=="foliar_fertilizer_app")throw new Error("Unexpected local proxy configuration; no changes made");
const client=new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",password:e.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:"nan-production-report-document-numbers",connectionTimeoutMillis:5000,statement_timeout:30000});
async function preflight(){
  const {rows:[target]}=await client.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner");
  if(target.db!=="production"||target.role!=="foliar_fertilizer_owner"||!target.owner)throw new Error("Unexpected database target");
  const {rows:mods}=await client.query("SELECT is_active FROM foliar_fertilizer.app_modules WHERE module_key='production_reports'");
  const {rows:prior}=await client.query("SELECT count(*)::int AS n FROM foliar_fertilizer.document_number_settings WHERE document_type='material_issues'");
  const {rows:settings}=await client.query("SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type='production_reports'");
  if(mods.length!==1||!mods[0].is_active||prior[0].n!==1)throw new Error("Production module inactive or migration 0023 not verified");
  console.log("Verified target:",target,"settings:",settings);
  return settings.length===1;
}
async function postflight(){
  const {rows:[settings]}=await client.query("SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type='production_reports'");
  if(!settings||settings.prefix!=="RP-"||settings.year_format!=="YY"||settings.sequence_digits!==3||settings.use_warehouse_code)throw new Error("Postflight settings verification failed");
  const {rows:mismatches}=await client.query(`WITH expected AS (
    SELECT '20'||substring(document_no from 4 for 2)||substring(document_no from 6 for 2) AS period_key,max(substring(document_no from 8)::integer)::integer AS last_seq
    FROM foliar_fertilizer.production_v1_documents WHERE kind='report' AND document_no ~ '^RP-[0-9]{4}[0-9]{3,}$'
    GROUP BY '20'||substring(document_no from 4 for 2)||substring(document_no from 6 for 2))
    SELECT e.period_key FROM expected e LEFT JOIN foliar_fertilizer.document_number_counters c
      ON c.document_type='production_reports' AND c.period_key=e.period_key AND c.scope_key=''
    WHERE c.last_seq IS NULL OR c.last_seq<e.last_seq`);
  if(mismatches.length)throw new Error("Postflight counter backfill verification failed");
  console.log("Postflight verified settings and legacy counters:",settings);
}
try{await client.connect();await client.query("BEGIN READ ONLY");const ready=await preflight();await client.query("COMMIT");if(!apply)console.log(ready?"Preflight passed; current registration found, postflight not run.":"Preflight passed; no changes made.");else{if(!ready)await client.query(await readFile(new URL("../migrations/0024_production_report_document_numbers.up.sql",import.meta.url),"utf8"));await client.query("BEGIN READ ONLY");await postflight();await client.query("COMMIT");console.log("Production Reports numbering postflight verified.");}}
catch(error){await client.query("ROLLBACK").catch(()=>undefined);console.error(error instanceof Error?error.message:"Migration failed");process.exitCode=1}
finally{await client.end().catch(()=>undefined)}
