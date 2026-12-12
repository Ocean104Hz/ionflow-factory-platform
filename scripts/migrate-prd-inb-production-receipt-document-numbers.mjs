import { readFile } from "node:fs/promises";
import pg from "pg";

const mode = process.argv[2];
const apply = mode === "--confirm-target" && process.argv.includes("--backup-verified") && process.argv.includes("--cutover-verified");
if (!(mode === "--check" && process.argv.length === 3) && !(apply && process.argv.length === 5)) {
  throw new Error("Use --check; Apply requires --confirm-target --backup-verified --cutover-verified after verifying target, backup/PITR, migration 0025, and draining legacy PRD/INB writers");
}
const env = process.env;
if (!env.FACTORY_DB_OWNER_PASSWORD || env.NODE_ENV === "production" || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
    env.FACTORY_DB_USER !== "foliar_fertilizer_app") throw new Error("Unexpected local proxy configuration; no changes made");
const client = new pg.Client({ host:"127.0.0.1", port:5433, database:"production", user:"foliar_fertilizer_owner",
  password:env.FACTORY_DB_OWNER_PASSWORD, ssl:false, application_name:"nan-prd-inb-receipt-document-numbers", connectionTimeoutMillis:5000, statement_timeout:30000 });

async function preflight() {
  const { rows:[target] } = await client.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) AS owner");
  if (target.db !== "production" || target.role !== "foliar_fertilizer_owner" || !target.owner) throw new Error("Unexpected database target");
  console.log("Verified database target:",target);
  const { rows:[legacy] } = await client.query(`SELECT
    (SELECT count(*)::int FROM foliar_fertilizer.production_v1_documents WHERE kind='order') AS prd_documents,
    (SELECT count(*)::int FROM foliar_fertilizer.production_order_doc_no_counters) AS prd_counters,
    (SELECT count(*)::int FROM foliar_fertilizer.production_order_doc_no_reservations WHERE status='reserved' AND expires_at>clock_timestamp()) AS prd_active_reservations,
    (SELECT count(*)::int FROM foliar_fertilizer.production_order_doc_no_reservations WHERE status='reserved' AND expires_at<=clock_timestamp()) AS prd_expired_reservations,
    (SELECT count(*)::int FROM foliar_fertilizer.production_order_doc_no_reservations WHERE status='used') AS prd_used_reservations,
    (SELECT string_agg(yy||mm||':'||last_seq::text,',' ORDER BY yy,mm) FROM foliar_fertilizer.production_order_doc_no_counters) AS prd_counter_by_month,
    (SELECT count(*)::int FROM foliar_fertilizer.production_v1_documents WHERE kind='receipt') AS prv_documents,
    (SELECT count(*)::int FROM foliar_fertilizer.warehouse_receipts) AS inb_rows,
    (SELECT count(*)::int FROM foliar_fertilizer.warehouse_receipts WHERE payload IS NULL AND expires_at>clock_timestamp()) AS inb_active_reservations,
    (SELECT count(*)::int FROM foliar_fertilizer.warehouse_receipts WHERE payload IS NOT NULL) AS inb_saved_documents,
    (SELECT count(*)::int FROM foliar_fertilizer.production_v1_documents WHERE kind='order' AND document_no !~ '^PRD-[0-9]{4}[0-9]{3,}$') AS prd_nonstandard_numbers,
    (SELECT count(*)::int FROM foliar_fertilizer.production_v1_documents WHERE kind='receipt' AND document_no !~ '^PRV-[0-9]{4}[0-9]{3,}$') AS prv_nonstandard_numbers,
    (SELECT count(*)::int FROM foliar_fertilizer.warehouse_receipts WHERE document_no !~ '^INB-[0-9]{4}[0-9]{3,}$') AS inb_nonstandard_numbers`);
  console.log("Legacy counters/reservations/document counts (read-only):",legacy);
  const { rows:settings } = await client.query(`SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings
    WHERE document_type IN ('production_reports','sample_submissions','qc_organic_fertilizer','product_production_orders_v1','raw_material_receiving','production_receipts_v1') ORDER BY document_type`);
  console.log("Current relevant settings:",settings);
  const existing = new Map(settings.map(row => [row.document_type,row]));
  if (existing.get("production_reports")?.prefix !== "RP-" || existing.get("sample_submissions")?.prefix !== "SS-" || existing.get("qc_organic_fertilizer")?.prefix !== "QC-OF-") {
    throw new Error("Required settings from migrations 0024 and 0025 are absent or differ; no changes made");
  }
  const { rows:modules } = await client.query(`SELECT module_key FROM foliar_fertilizer.app_modules WHERE is_active AND module_key IN
    ('product_production_orders_v1','raw_material_receiving','production_receipts_v1')`);
  if (modules.length !== 3) throw new Error("A target application module is inactive or missing");
  for (const [type,prefix] of [["product_production_orders_v1","PRD-"],["raw_material_receiving","INB-"],["production_receipts_v1","PRV-"]]) {
    const old = existing.get(type);
    if (old && (old.prefix !== prefix || old.year_format !== "YY" || old.sequence_digits !== 3 || old.use_warehouse_code)) throw new Error(`Existing ${type} settings conflict with the legacy format`);
  }
  return existing;
}

async function postflight() {
  const { rows:settings } = await client.query(`SELECT document_type,prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings
    WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1') ORDER BY document_type`);
  const expectedSettings = new Map([["product_production_orders_v1","PRD-"],["raw_material_receiving","INB-"],["production_receipts_v1","PRV-"]]);
  if (settings.length !== 3 || settings.some(row => row.prefix !== expectedSettings.get(row.document_type) || row.year_format !== "YY" || row.sequence_digits !== 3 || row.use_warehouse_code)) throw new Error("Postflight settings verification failed");
  const { rows:mismatches } = await client.query(`WITH expected AS (
    SELECT 'product_production_orders_v1'::text AS document_type,'20'||substring(document_no from 5 for 2)||substring(document_no from 7 for 2) AS period_key,max(substring(document_no from 9)::integer)::integer AS last_seq
      FROM foliar_fertilizer.production_v1_documents WHERE kind='order' AND document_no ~ '^PRD-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$' GROUP BY 2
    UNION ALL SELECT 'product_production_orders_v1','20'||yy||mm,max(last_seq) FROM foliar_fertilizer.production_order_doc_no_counters GROUP BY yy,mm
    UNION ALL SELECT 'raw_material_receiving',replace(period,'-',''),max(sequence)::integer FROM foliar_fertilizer.warehouse_receipts GROUP BY period
    UNION ALL SELECT 'production_receipts_v1','20'||substring(document_no from 5 for 2)||substring(document_no from 7 for 2),max(substring(document_no from 9)::integer)::integer
      FROM foliar_fertilizer.production_v1_documents WHERE kind='receipt' AND document_no ~ '^PRV-[0-9]{4}[0-9]{3,}$' GROUP BY 2
  ), maximums AS (SELECT document_type,period_key,max(last_seq) AS last_seq FROM expected GROUP BY document_type,period_key)
  SELECT e.document_type,e.period_key FROM maximums e LEFT JOIN foliar_fertilizer.document_number_counters c
    ON c.document_type=e.document_type AND c.period_key=e.period_key AND c.scope_key=''
  WHERE c.last_seq IS NULL OR c.last_seq<e.last_seq`);
  if (mismatches.length) throw new Error("Postflight counter backfill verification failed");
  console.log("Postflight verified settings and legacy counters:",settings);
}

try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  await preflight();
  await client.query("COMMIT");
  if (!apply) console.log("Preflight passed; no changes made.");
  else {
    await client.query(await readFile(new URL("../migrations/0026_prd_inb_production_receipt_document_numbers.up.sql",import.meta.url),"utf8"));
    await client.query("BEGIN READ ONLY");
    await postflight();
    await client.query("COMMIT");
    console.log("PRD/INB/PRV document-number postflight verified.");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(error instanceof Error ? error.message : "Migration failed");
  process.exitCode = 1;
} finally { await client.end().catch(() => undefined); }
