import { readFile } from "node:fs/promises";
import pg from "pg";

const args = new Set(process.argv.slice(2));
const apply = args.has("--confirm-target") && args.has("--backup-verified") && args.has("--prefix-confirmed") && args.has("--cutover-verified");
if (!(args.size === 1 && args.has("--check")) && !(apply && args.size === 4)) {
  throw new Error("Use --check; Apply requires --confirm-target --backup-verified --prefix-confirmed --cutover-verified after verifying every gate");
}
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected local proxy configuration; no changes made");
const client = new pg.Client({ host:"127.0.0.1", port:5433, database:"production", user:"foliar_fertilizer_owner",
  password:env.FACTORY_DB_OWNER_PASSWORD, ssl:false, application_name:"nan-material-requisition-document-numbers", connectionTimeoutMillis:5000, statement_timeout:30000 });

async function preflight() {
  const { rows:[target] } = await client.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner");
  if (target.db !== "production" || target.role !== "foliar_fertilizer_owner" || !target.owner) throw new Error("Unexpected database target");
  console.log("Verified target:",target);
  const { rows:[profile] } = await client.query(`SELECT count(*)::int AS documents,
    count(*) FILTER (WHERE deleted_at IS NOT NULL)::int AS archived_documents,
    count(*) FILTER (WHERE document_no ~* '^ST-')::int AS st_prefixed,
    count(*) FILTER (WHERE document_no ~* '^ST-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$')::int AS canonical_st_numbers,
    count(*) FILTER (WHERE document_no !~* '^ST-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$')::int AS noncanonical_numbers,
    (SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) FROM foliar_fertilizer.warehouse_requisitions GROUP BY lower(btrim(document_no)) HAVING count(*)>1) d) AS duplicate_groups,
    (SELECT count(*)::int FROM foliar_fertilizer.document_number_reservations WHERE document_type='material_requisitions' AND status='reserved' AND expires_at>clock_timestamp()) AS active_central_reservations,
    (SELECT string_agg(period_key||':'||last_seq::text,',' ORDER BY period_key) FROM foliar_fertilizer.document_number_counters WHERE document_type='material_requisitions') AS central_counters
    FROM foliar_fertilizer.warehouse_requisitions`);
  console.log("Read-only requisition/counter profile:",profile);
  const { rows:settings } = await client.query(`SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings
    WHERE document_type IN ('production_reports','sample_submissions','qc_organic_fertilizer','material_requisitions') ORDER BY document_type`);
  console.log("Migration prerequisite settings:",settings);
  const map = new Map(settings.map(row => [row.document_type,row]));
  const predecessors = [["production_reports","RP-"],["sample_submissions","SS-"],["qc_organic_fertilizer","QC-OF-"]];
  if (predecessors.some(([type,prefix]) => map.get(type)?.prefix !== prefix)) throw new Error("Migration 0024/0025 prerequisites are incomplete or settings differ; no changes made");
  if (profile.duplicate_groups > 0) throw new Error("Duplicate requisition numbers exist; resolve by review without rewriting history");
  if (profile.noncanonical_numbers > 0) console.log("Existing noncanonical ST document numbers will be preserved and are excluded from numeric counter backfill.");
  const { rows:[module] } = await client.query("SELECT is_active FROM foliar_fertilizer.app_modules WHERE module_key='material_requisitions'");
  if (!module?.is_active) throw new Error("Material requisitions module is inactive or missing");
  const { rows:[current] } = await client.query("SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type='material_requisitions'");
  if (current && (current.prefix !== "ST-" || current.year_format !== "YY" || current.sequence_digits !== 3 || current.use_warehouse_code)) throw new Error("Existing requisition settings conflict with the observed source format");
  return { profile, current };
}

async function postflight(expectedDocuments) {
  const { rows:[setting] } = await client.query("SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type='material_requisitions'");
  if (!setting || setting.prefix !== "ST-" || setting.year_format !== "YY" || setting.sequence_digits !== 3 || setting.use_warehouse_code) throw new Error("Postflight settings verification failed");
  const { rows:[actual] } = await client.query("SELECT count(*)::int AS documents,(SELECT count(*)::int FROM (SELECT lower(btrim(document_no)) FROM foliar_fertilizer.warehouse_requisitions GROUP BY lower(btrim(document_no)) HAVING count(*)>1) d) AS duplicates FROM foliar_fertilizer.warehouse_requisitions");
  if (actual.documents !== expectedDocuments || actual.duplicates !== 0) throw new Error("Postflight data integrity check failed");
  const { rows:[index] } = await client.query("SELECT to_regclass('foliar_fertilizer.warehouse_requisition_number_all') IS NOT NULL AS present");
  if (!index?.present) throw new Error("Postflight global uniqueness index verification failed");
  const { rows:mismatches } = await client.query(`WITH expected AS (
    SELECT '20'||substring(document_no from 4 for 4) AS period_key,max(substring(document_no from 8)::integer)::integer AS last_seq
    FROM foliar_fertilizer.warehouse_requisitions WHERE document_no ~* '^ST-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$'
    GROUP BY '20'||substring(document_no from 4 for 4))
    SELECT e.period_key FROM expected e LEFT JOIN foliar_fertilizer.document_number_counters c
      ON c.document_type='material_requisitions' AND c.period_key=e.period_key AND c.scope_key=''
    WHERE c.last_seq IS NULL OR c.last_seq<e.last_seq`);
  if (mismatches.length) throw new Error("Postflight counter backfill verification failed");
  console.log("Postflight verified settings, preserved document count, uniqueness, and counter backfill:",setting,actual,index);
}

try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const result = await preflight();
  await client.query("COMMIT");
  if (!apply) console.log("Preflight complete; no changes made.");
  else {
    await client.query(await readFile(new URL("../migrations/0027_material_requisition_document_numbers.up.sql",import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    await postflight(result.profile.documents);
    await client.query("COMMIT");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
