import { readFile } from "node:fs/promises";
import pg from "pg";
const mode=process.argv[2], apply=mode==="--confirm-target"&&process.argv.includes("--backup-verified")&&process.argv.includes("--prefixes-confirmed");
if(!(mode==="--check"&&process.argv.length===3)&&!(apply&&process.argv.length===5))throw new Error("Use --check; apply requires --confirm-target --backup-verified --prefixes-confirmed");
const e=process.env;
if(!e.FACTORY_DB_OWNER_PASSWORD||e.NODE_ENV==="production"||e.FACTORY_DB_HOST!=="127.0.0.1"||e.FACTORY_DB_PORT!=="5433"||e.FACTORY_DB_NAME!=="production"||e.FACTORY_DB_SCHEMA!=="foliar_fertilizer"||e.FACTORY_DB_USER!=="foliar_fertilizer_app")throw new Error("Unexpected local proxy configuration; no changes made");
const client=new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",password:e.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:"nan-sample-organic-document-numbers",connectionTimeoutMillis:5000,statement_timeout:30000});
async function target(){
 const {rows:[row]}=await client.query("SELECT current_database() db,current_user role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) owner");
 if(row.db!=="production"||row.role!=="foliar_fertilizer_owner"||!row.owner)throw new Error("Unexpected target");
 const {rows:modules}=await client.query("SELECT module_key FROM foliar_fertilizer.app_modules WHERE module_key=ANY($1::text[]) AND is_active ORDER BY module_key",[["qc_organic_fertilizer","sample_submissions"]]);
 if(modules.length!==2)throw new Error("Required modules inactive");
 const {rows:preceding}=await client.query("SELECT prefix FROM foliar_fertilizer.document_number_settings WHERE document_type='production_reports'");
 if(preceding.length!==1)throw new Error("Migration 0024 not verified");
 const {rows:settings}=await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[]) ORDER BY document_type",[["qc_organic_fertilizer","sample_submissions"]]);
 const {rows:counts}=await client.query("SELECT document_type,count(*)::int n FROM foliar_fertilizer.document_number_counters WHERE document_type=ANY($1::text[]) GROUP BY document_type ORDER BY document_type",[["qc_organic_fertilizer","sample_submissions"]]);
 const {rows:res}=await client.query("SELECT document_type,count(*)::int n FROM foliar_fertilizer.document_number_reservations WHERE document_type=ANY($1::text[]) GROUP BY document_type ORDER BY document_type",[["qc_organic_fertilizer","sample_submissions"]]);
 const {rows:documents}=await client.query("SELECT kind,count(*)::int n FROM foliar_fertilizer.qc_documents WHERE kind=ANY($1::text[]) GROUP BY kind ORDER BY kind",[["qc_organic_fertilizer","sample_submissions"]]);
 const {rows:duplicates}=await client.query("SELECT kind,lower(btrim(payload->>'doc_no')) document_no,count(*)::int copies FROM foliar_fertilizer.qc_documents WHERE kind=ANY($1::text[]) AND btrim(payload->>'doc_no')<>'' GROUP BY kind,lower(btrim(payload->>'doc_no')) HAVING count(*)>1 ORDER BY kind,document_no",[["qc_organic_fertilizer","sample_submissions"]]);
 console.log("Verified target:",row,"existing settings:",settings,"counter history:",counts,"reservation history:",res,"document counts:",documents,"duplicate groups:",duplicates);
 if(duplicates.length)throw new Error("Duplicate historical sample/QC numbers; no migration changes made");
 return settings.length===2;
}
async function postflight(){
 const {rows:settings}=await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[]) ORDER BY document_type",[["qc_organic_fertilizer","sample_submissions"]]);
 if(settings.length!==2||settings.some(row=>row.year_format!=="YY"||row.sequence_digits!==3||row.use_warehouse_code||(row.document_type==="sample_submissions"&&row.prefix!=="SS-")||(row.document_type==="qc_organic_fertilizer"&&row.prefix!=="QC-OF-")))throw new Error("Postflight settings verification failed");
 const {rows:missing}=await client.query(`WITH docs AS (SELECT kind,payload->>'doc_no' doc_no,CASE kind WHEN 'sample_submissions' THEN payload->>'doc_date' ELSE payload->>'date' END doc_date,CASE kind WHEN 'sample_submissions' THEN 'SS-' ELSE 'QC-OF-' END prefix FROM foliar_fertilizer.qc_documents WHERE kind=ANY($1::text[])), expected AS (SELECT kind,'20'||substring(doc_no from length(prefix)+1 for 2)||substring(doc_no from length(prefix)+3 for 2) period_key,max(substring(doc_no from length(prefix)+5)::int) last_seq FROM docs WHERE left(doc_no,length(prefix))=prefix AND substring(doc_no from length(prefix)+1) ~ '^[0-9]{4}[0-9]{3,}$' GROUP BY kind,prefix,'20'||substring(doc_no from length(prefix)+1 for 2)||substring(doc_no from length(prefix)+3 for 2)) SELECT e.* FROM expected e LEFT JOIN foliar_fertilizer.document_number_counters c ON c.document_type=e.kind AND c.period_key=e.period_key AND c.scope_key='' WHERE c.last_seq IS NULL OR c.last_seq<e.last_seq`,[["qc_organic_fertilizer","sample_submissions"]]);
 if(missing.length)throw new Error("Postflight counter backfill verification failed");
 const {rows:index}=await client.query("SELECT to_regclass('foliar_fertilizer.qc_documents_sample_number_all') IS NOT NULL AS present");
 if(!index[0]?.present)throw new Error("Postflight uniqueness index verification failed");
 const {rows:duplicates}=await client.query("SELECT kind,lower(btrim(payload->>'doc_no')) FROM foliar_fertilizer.qc_documents WHERE kind=ANY($1::text[]) AND btrim(payload->>'doc_no')<>'' GROUP BY kind,lower(btrim(payload->>'doc_no')) HAVING count(*)>1",[["qc_organic_fertilizer","sample_submissions"]]);
 if(duplicates.length)throw new Error("Postflight duplicate number verification failed");
 console.log("Postflight verified settings, counters, uniqueness index, and duplicates:",settings,index);
}
try{await client.connect();await client.query("BEGIN READ ONLY");const exists=await target();await client.query("COMMIT");if(!apply){console.log(exists?"Preflight passed; settings already exist. No apply performed.":"Settings are absent; no changes made. Apply still requires explicit backup and confirmed-prefix gates.");}else{if(!exists)await client.query(await readFile(new URL("../migrations/0025_sample_and_organic_qc_document_numbers.up.sql",import.meta.url),"utf8"));await client.query("BEGIN READ ONLY");await postflight();await client.query("COMMIT");console.log("Postflight passed.");}}
catch(error){await client.query("ROLLBACK").catch(()=>undefined);console.error(error instanceof Error?error.message:"Migration failed");process.exitCode=1}
finally{await client.end().catch(()=>undefined)}
