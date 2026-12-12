import { readFile } from "node:fs/promises";
import pg from "pg";

const flags = new Set(process.argv.slice(2));
const check = flags.size === 1 && flags.has("--check");
const apply = flags.has("--confirm-target") && flags.has("--backup-verified") && flags.has("--prefix-confirmed") && flags.has("--cutover-verified");
if (!check && !(apply && flags.size === 4)) throw new Error("Use --check; apply requires --confirm-target --backup-verified --prefix-confirmed --cutover-verified");
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected local proxy configuration; no queries or changes made");
const client = new pg.Client({host:"127.0.0.1",port:5433,database:"production",user:"foliar_fertilizer_owner",password:env.FACTORY_DB_OWNER_PASSWORD,
  ssl:false,application_name:"nan-remaining-production-document-numbers",connectionTimeoutMillis:5000,statement_timeout:45000});
const types = ["fertilizer_powder_mixing","production_quality","packaging_report","packing_summary"];
const expectedSettings = new Map([
  ["fertilizer_powder_mixing",["MIX-","YY",3,false]], ["production_quality",["PQ-","YY",3,false]],
  ["packaging_report",["PKG-","YY",3,false]], ["packing_summary",["IT-","YY",3,false]],
]);
const prerequisites = new Map([
  ["production_reports","RP-"],["sample_submissions","SS-"],["qc_organic_fertilizer","QC-OF-"],
  ["material_requisitions","ST-"],
]);

async function target() {
  const {rows:[row]} = await client.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=$1 AND pg_get_userbyid(nspowner)=current_user) AS owner",["foliar_fertilizer"]);
  console.log("Verified database target",row);
  if (row.db!=="production" || row.role!=="foliar_fertilizer_owner" || !row.owner) throw new Error("Unexpected target; no document profile queries made");
}
async function preflight() {
  const {rows:profile} = await client.query(`SELECT 'fertilizer_powder_mixing' AS document_type,count(*)::int AS total,
    count(*) FILTER(WHERE archived_at IS NOT NULL)::int AS archived,
    count(*) FILTER(WHERE btrim(document_number) ~ '^[0-9]{1,9}$')::int AS legacy_numeric,
    count(*) FILTER(WHERE btrim(document_number) !~ '^[0-9]{1,9}$')::int AS outside_backfill_pattern,
    (SELECT count(*)::int FROM (SELECT lower(btrim(document_number)) n FROM foliar_fertilizer.m_fertilizer_powder_mixing GROUP BY 1 HAVING count(*)>1) d) AS duplicate_groups
      FROM foliar_fertilizer.m_fertilizer_powder_mixing
    UNION ALL SELECT 'production_quality',count(*)::int,count(*) FILTER(WHERE archived_at IS NOT NULL)::int,
      count(*) FILTER(WHERE document_number ~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      count(*) FILTER(WHERE btrim(document_number)<>'' AND document_number !~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      (SELECT count(*)::int FROM (SELECT lower(btrim(document_number)) n FROM foliar_fertilizer.m_production_quality WHERE btrim(document_number)<>'' GROUP BY 1 HAVING count(*)>1) d)
      FROM foliar_fertilizer.m_production_quality
    UNION ALL SELECT 'packaging_report',count(*)::int,count(*) FILTER(WHERE deleted_at IS NOT NULL)::int,
      count(*) FILTER(WHERE document_no ~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      count(*) FILTER(WHERE btrim(document_no)<>'' AND document_no !~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      (SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) n FROM foliar_fertilizer.packaging_reports WHERE btrim(document_no)<>'' GROUP BY 1 HAVING count(*)>1) d)
      FROM foliar_fertilizer.packaging_reports
    UNION ALL SELECT 'packing_summary',count(*)::int,0,
      count(*) FILTER(WHERE document_no ~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      count(*) FILTER(WHERE btrim(document_no)<>'' AND document_no !~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$')::int,
      (SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) n FROM foliar_fertilizer.packing_summaries GROUP BY 1 HAVING count(*)>1) d)
      FROM foliar_fertilizer.packing_summaries ORDER BY document_type`);
  console.log("Read-only document/counter-backfill profile",profile);
  const {rows:mismatches} = await client.query(`SELECT 'production_quality' AS document_type,count(*)::int AS number_date_mismatches FROM foliar_fertilizer.m_production_quality
    WHERE document_number ~* '^PQ-[0-9]{4}[0-9]{3,}$' AND substring(document_number from 4 for 4)<>to_char(inspection_date,'YYMM')
    UNION ALL SELECT 'packaging_report',count(*)::int FROM foliar_fertilizer.packaging_reports
    WHERE document_no ~* '^PKG-[0-9]{4}[0-9]{3,}$' AND substring(document_no from 5 for 4)<>to_char((payload->>'documentDate')::date,'YYMM')
    UNION ALL SELECT 'packing_summary',count(*)::int FROM foliar_fertilizer.packing_summaries
    WHERE document_no ~* '^IT-[0-9]{4}[0-9]{3,}$' AND substring(document_no from 4 for 4)<>to_char((payload->>'date')::date,'YYMM')`);
  console.log("Read-only embedded YYMM vs document date",mismatches);
  const {rows:backfill} = await client.query(`WITH legacy AS (
    SELECT 'fertilizer_powder_mixing'::text AS document_type,to_char(report_date,'YYYYMM') AS period_key,max(btrim(document_number)::integer) AS last_seq
      FROM foliar_fertilizer.m_fertilizer_powder_mixing WHERE btrim(document_number) ~ '^[0-9]{1,9}$' GROUP BY 2
    UNION ALL SELECT 'production_quality','20'||substring(document_number from 4 for 4),max(substring(document_number from 8)::integer)
      FROM foliar_fertilizer.m_production_quality WHERE document_number ~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
    UNION ALL SELECT 'packaging_report','20'||substring(document_no from 5 for 4),max(substring(document_no from 9)::integer)
      FROM foliar_fertilizer.packaging_reports WHERE document_no ~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
    UNION ALL SELECT 'packing_summary','20'||substring(document_no from 4 for 4),max(substring(document_no from 8)::integer)
      FROM foliar_fertilizer.packing_summaries WHERE document_no ~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2)
    SELECT document_type,period_key,last_seq FROM legacy ORDER BY document_type,period_key`);
  console.log("Counter backfill rows that 0028 would upsert",backfill);
  const {rows:settings} = await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[]) ORDER BY document_type",[[...prerequisites.keys(),...types]]);
  console.log("Existing and prerequisite settings",settings);
  const byType = new Map(settings.map(row=>[row.document_type,row]));
  const missingPrerequisites=[...prerequisites].filter(([type,prefix])=>byType.get(type)?.prefix!==prefix).map(([type])=>type);
  const conflicting=types.filter(type=>{const row=byType.get(type);const [prefix,year,digits,warehouse]=expectedSettings.get(type);return row&&(row.prefix!==prefix||row.year_format!==year||row.sequence_digits!==digits||row.use_warehouse_code!==warehouse);});
  const duplicateGroups=profile.reduce((sum,row)=>sum+row.duplicate_groups,0);
  if (conflicting.length) throw new Error(`Existing 0028 settings conflict for ${conflicting.join(",")}; no changes made`);
  return {profile,missingPrerequisites,duplicateGroups,documentCounts:Object.fromEntries(profile.map(row=>[row.document_type,row.total]))};
}
async function postflight(expected) {
  const {rows:settings}=await client.query("SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=ANY($1::text[]) ORDER BY document_type",[types]);
  for (const row of settings) { const [prefix,year,digits,warehouse]=expectedSettings.get(row.document_type); if(row.prefix!==prefix||row.year_format!==year||row.sequence_digits!==digits||row.use_warehouse_code!==warehouse) throw new Error(`Postflight setting mismatch: ${row.document_type}`); }
  if(settings.length!==types.length) throw new Error("Postflight settings are incomplete");
  const {rows:actual}=await client.query(`SELECT 'fertilizer_powder_mixing' document_type,count(*)::int total,(SELECT count(*)::int FROM (SELECT lower(btrim(document_number)) n FROM foliar_fertilizer.m_fertilizer_powder_mixing GROUP BY 1 HAVING count(*)>1) d) duplicates FROM foliar_fertilizer.m_fertilizer_powder_mixing
    UNION ALL SELECT 'production_quality',count(*)::int,(SELECT count(*)::int FROM (SELECT lower(btrim(document_number)) n FROM foliar_fertilizer.m_production_quality WHERE btrim(document_number)<>'' GROUP BY 1 HAVING count(*)>1) d) FROM foliar_fertilizer.m_production_quality
    UNION ALL SELECT 'packaging_report',count(*)::int,(SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) n FROM foliar_fertilizer.packaging_reports WHERE btrim(document_no)<>'' GROUP BY 1 HAVING count(*)>1) d) FROM foliar_fertilizer.packaging_reports
    UNION ALL SELECT 'packing_summary',count(*)::int,(SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) n FROM foliar_fertilizer.packing_summaries GROUP BY 1 HAVING count(*)>1) d) FROM foliar_fertilizer.packing_summaries`);
  if(actual.some(row=>row.total!==expected.documentCounts[row.document_type]||row.duplicates!==0)) throw new Error("Postflight document count or uniqueness verification failed");
  const {rows:indexes}=await client.query("SELECT to_regclass('foliar_fertilizer.production_quality_document_number_all') IS NOT NULL AND to_regclass('foliar_fertilizer.packaging_reports_document_no_all') IS NOT NULL AND to_regclass('foliar_fertilizer.packing_summaries_document_no_all') IS NOT NULL AS present");
  if(!indexes[0]?.present) throw new Error("Postflight uniqueness indexes are missing");
  const {rows:missingCounters}=await client.query(`WITH expected AS (
    SELECT 'fertilizer_powder_mixing'::text document_type,to_char(report_date,'YYYYMM') period_key,max(btrim(document_number)::integer) last_seq FROM foliar_fertilizer.m_fertilizer_powder_mixing WHERE btrim(document_number) ~ '^[0-9]{1,9}$' GROUP BY 2
    UNION ALL SELECT 'production_quality','20'||substring(document_number from 4 for 4),max(substring(document_number from 8)::integer) FROM foliar_fertilizer.m_production_quality WHERE document_number ~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
    UNION ALL SELECT 'packaging_report','20'||substring(document_no from 5 for 4),max(substring(document_no from 9)::integer) FROM foliar_fertilizer.packaging_reports WHERE document_no ~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
    UNION ALL SELECT 'packing_summary','20'||substring(document_no from 4 for 4),max(substring(document_no from 8)::integer) FROM foliar_fertilizer.packing_summaries WHERE document_no ~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2)
    SELECT e.document_type,e.period_key FROM expected e LEFT JOIN foliar_fertilizer.document_number_counters c ON c.document_type=e.document_type AND c.period_key=e.period_key AND c.scope_key='' WHERE c.last_seq IS NULL OR c.last_seq<e.last_seq`);
  if(missingCounters.length) throw new Error("Postflight counter backfill verification failed");
  console.log("Postflight verified settings, preserved counts, uniqueness indexes, duplicates, and counters",{settings,actual,indexes});
}

try {
  await client.connect();
  await target();
  await client.query("BEGIN READ ONLY");
  const result=await preflight();
  await client.query("COMMIT");
  if (!apply) {
    console.log("Preflight complete; no changes made.");
    if(result.missingPrerequisites.length) { console.log("Blocked by pending migration settings:",result.missingPrerequisites); process.exitCode=1; }
    if(result.duplicateGroups) { console.log("Duplicate groups must be reviewed; no document numbers will be changed."); process.exitCode=1; }
  } else {
    if(result.missingPrerequisites.length) throw new Error(`Cannot skip prerequisite settings: ${result.missingPrerequisites.join(",")}`);
    if(result.duplicateGroups) throw new Error("Duplicate document numbers exist; no changes made");
    await client.query(await readFile(new URL("../migrations/0028_remaining_production_document_numbers.up.sql",import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    await postflight(result);
    await client.query("COMMIT");
  }
} catch(error) {
  await client.query("ROLLBACK").catch(()=>undefined);
  console.error(error instanceof Error?error.message:"Migration failed");
  process.exitCode=1;
} finally { await client.end().catch(()=>undefined); }
