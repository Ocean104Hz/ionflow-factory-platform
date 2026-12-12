import { readFile } from "node:fs/promises";
import pg from "pg";
const mode=process.argv[2];
if(process.argv.length!==3||!["--check","--confirm-target"].includes(mode))throw new Error("Use --check first; --confirm-target only after verifying proxy instance and backup");
if(!process.env.FACTORY_DB_OWNER_PASSWORD||process.env.NODE_ENV==="production"||process.env.FACTORY_DB_HOST!=="127.0.0.1"||process.env.FACTORY_DB_PORT!=="5433"||process.env.FACTORY_DB_NAME!=="production"||process.env.FACTORY_DB_SCHEMA!=="foliar_fertilizer"||process.env.FACTORY_DB_USER!=="foliar_fertilizer_app") throw new Error("Unexpected local proxy configuration; no changes made");
const names=["document_number_settings","document_number_counters","document_number_reservations"];
const client=new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",password:process.env.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:"nan-document-number-formats-migration",connectionTimeoutMillis:5000});
async function preflight(){
  const {rows:[target]}=await client.query(`SELECT current_database() AS db,current_user AS role,
    EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner,
    to_regclass('foliar_fertilizer.qc_documents') IS NOT NULL AS qc,
    to_regclass('foliar_fertilizer.app_modules') IS NOT NULL AS modules,
    to_regclass('foliar_fertilizer.app_users') IS NOT NULL AS users`);
  if(target.db!=="production"||target.role!=="foliar_fertilizer_owner"||!target.owner||!target.qc||!target.modules||!target.users)throw new Error("Unexpected database target");
  const {rows:[module]}=await client.query("SELECT EXISTS(SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='nc_reports' AND is_active) AS ready");
  if(!module.ready)throw new Error("NC module missing or inactive");
  const {rows}=await client.query(`SELECT c.relname AS name,pg_get_userbyid(c.relowner) AS owner,
    has_table_privilege('foliar_fertilizer_app',c.oid,'SELECT') AND has_table_privilege('foliar_fertilizer_app',c.oid,'INSERT') AND has_table_privilege('foliar_fertilizer_app',c.oid,'UPDATE') AS permissions
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='foliar_fertilizer' AND c.relname=ANY($1::text[]) AND c.relkind='r'`,[names]);
  console.log("Document number migration target:",target,"Tables:",rows);
  if(rows.length!==0&&rows.length!==3)throw new Error("Partial migration; stop and inspect");
  if(rows.length===3){
    if(rows.some(row=>row.owner!=="foliar_fertilizer_owner"||!row.permissions))throw new Error("Unexpected table ownership or permissions");
    const {rows:constraints}=await client.query(`SELECT c.relname AS name,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='foliar_fertilizer' AND c.relname=ANY($1::text[]) AND k.contype IN ('p','u') AND k.convalidated`,[names]);
    for(const [name,definition] of [[names[0],"PRIMARY KEY (document_type)"],[names[1],"PRIMARY KEY (document_type, period_key, scope_key)"],[names[2],"UNIQUE (document_type, document_no)"],[names[2],"UNIQUE (document_type, period_key, scope_key, sequence)"]])if(!constraints.some(c=>c.name===name&&c.definition===definition))throw new Error("Missing numbering constraint: "+definition);
    const {rows:[settings]}=await client.query("SELECT EXISTS(SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='nc_reports') AS ready");
    if(!settings.ready)throw new Error("NC settings missing");
  }
  if(rows.length!==3)throw new Error("Migration 0016 must be applied first");
  const {rows:columns}=await client.query(`SELECT table_name,column_name,data_type,is_nullable,column_default
    FROM information_schema.columns WHERE table_schema='foliar_fertilizer'
      AND table_name=ANY($1::text[]) AND column_name IN ('year_format','sequence_digits')`,[[names[0],names[2]]]);
  if(columns.length!==0&&columns.length!==4)throw new Error("Partial format migration; stop and inspect");
  if(columns.length===4){
    for(const table of [names[0],names[2]]){
      const year=columns.find(c=>c.table_name===table&&c.column_name==='year_format');
      const digits=columns.find(c=>c.table_name===table&&c.column_name==='sequence_digits');
      if(year?.data_type!=='text'||year.is_nullable!=='NO'||year.column_default!=="'YY'::text"||digits?.data_type!=='integer'||digits.is_nullable!=='NO'||digits.column_default!=='3')throw new Error("Unexpected format column definition");
    }
    const {rows:checks}=await client.query(`SELECT c.relname AS name,k.conname FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='foliar_fertilizer' AND c.relname=ANY($1::text[]) AND k.contype='c' AND k.convalidated`,[[names[0],names[2]]]);
    for(const table of [names[0],names[2]])for(const column of ['year_format','sequence_digits'])if(!checks.some(c=>c.name===table&&c.conname===table+'_'+column+'_check'))throw new Error("Missing format constraint");
  }
  console.log("Document number format columns:",columns);
  return columns.length===4;
}
try{
  await client.connect(); const applied=await preflight();
  if(mode==="--check")console.log(applied?"Format columns already present; no changes made.":"Preflight passed; format columns absent. No changes made.");
  else{if(!applied)await client.query(await readFile(new URL("../migrations/0017_document_number_formats.up.sql",import.meta.url),"utf8"));if(!await preflight())throw new Error("Migration verification failed");console.log("Document number format migration verified.");}
}finally{await client.end();}
