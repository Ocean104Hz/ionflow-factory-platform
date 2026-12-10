import { pathToFileURL } from "node:url";

// Source: Donlawat129/ionflow-icon@597d9db82005656732b90abe7e2ec6c540f7cda6
// migrations/20260910010000_seed_warehouses.sql (seed snapshot, not live data).
export const sourceWarehouses = [
  ["สถานที่", "CE001", "ก่อสร้าง-กฤษดา"],
  ["สถานที่", "W2-BI", "คลัง - BIO"],
  ["สถานที่", "W2-FF", "คลัง - FF"],
  ["สถานที่", "W1-IC", "คลัง - iCON"],
  ["สถานที่", "W3-IF", "คลัง - iFoam"],
  ["สถานที่", "W1-IT", "คลัง - iTech"],
  ["สถานที่", "AI-CE", "คลัง Aiport center"],
  ["สถานที่", "AI-BK", "คลัง Aiport บางแค"],
  ["สถานที่", "WC", "คลังกลาง"],
  ["สถานที่", "K2", "คลังกาญจน์ 2"],
  ["สถานที่", "W3-AI", "คลังอัยย์โค่"],
  ["สถานที่", "M2-BI", "ซ่อมบำรุง-สวัสดิการ -อื่นๆ - Bio"],
  ["สถานที่", "M2-FF", "ซ่อมบำรุง-สวัสดิการ -อื่นๆ - FF"],
  ["สถานที่", "M1-IC", "ซ่อมบำรุง-สวัสดิการ -อื่นๆ - iCON"],
  ["สถานที่", "M3-IF", "ซ่อมบำรุง-สวัสดิการ -อื่นๆ - iFoam"],
  ["สถานที่", "M1-IT", "ซ่อมบำรุง-สวัสดิการ -อื่นๆ - iTech"],
  ["โรงงาน", "C2-BI", "โรงงานบรรจุ - Bio"],
  ["โรงงาน", "C2-FF", "โรงงานบรรจุ - FF"],
  ["โรงงาน", "C1-IC", "โรงงานบรรจุ - iCON"],
  ["โรงงาน", "C3-IF", "โรงงานบรรจุ - iFoam"],
  ["โรงงาน", "C1-IT", "โรงงานบรรจุ - iTech"],
  ["โรงงาน", "P2-BI", "โรงงานผลิต WIP - BIO (วัตถุดิบ)"],
  ["โรงงาน", "P2-B2", "โรงงานผลิต WIP - BIO (วัตถุดิบ) ขั้น 2"],
  ["โรงงาน", "P2-FF", "โรงงานผลิต WIP - FF (วัตถุดิบ)"],
  ["โรงงาน", "P2-F2", "โรงงานผลิต WIP - FF (วัตถุดิบ) ขั้น 2"],
  ["โรงงาน", "P2-F3", "โรงงานผลิต WIP - FF (วัตถุดิบ) ขั้น 3"],
  ["โรงงาน", "P1-IC", "โรงงานผลิต WIP - iCON (วัตถุดิบ)"],
  ["โรงงาน", "P3-IF", "โรงงานผลิต WIP - iFoam (วัตถุดิบ)"],
  ["โรงงาน", "P1-IT", "โรงงานผลิต WIP - iTech (วัตถุดิบ)"],
  ["สถานที่", "AI-P2", "ส่งโดย : Ai-port"],
  ["สถานที่", "AI-P9", "ส่งโดย : Flash EX (aiport)"],
  ["สถานที่", "AI-P3", "ส่งโดย : Flashhome"],
  ["สถานที่", "AI-P4", "ส่งโดย : iShip"],
  ["สถานที่", "AI-P6", "ส่งโดย : Lazada"],
  ["สถานที่", "AI-P5", "ส่งโดย : Myorder"],
  ["สถานที่", "AI-P1", "ส่งโดย : Shopee"],
  ["สถานที่", "AI-P7", "ส่งโดย : Tiktok"],
  ["สถานที่", "AI-PS", "ส่งโดย : ขนส่งร่วม"],
  ["สถานที่", "AI-P8", "ส่งโดย : ขนส่งอื่นๆ"],
  ["สถานที่", "AI-P0", "ส่งโดยช่องทาง อื่นๆ"],
  ["สถานที่", "HO-WH", "ออฟฟิศ"],
];

const norm = (value) => value.trim().toLocaleLowerCase("th");
const sourceId = (code) => `icon-warehouse-${code}`;

export function buildImportPlan(existing, validateMaster, source = sourceWarehouses) {
  const planned = [];
  const skipped = [];
  const state = { rows: existing.map(({ payload }) => payload), personnel: [], used: [] };
  const ids = new Set();
  const codes = new Set();
  const names = new Set();
  for (const row of existing) {
    if (!row.payload || row.id !== row.payload.id || row.kind !== row.payload.kind || row.code !== row.payload.code || typeof row.payload.name !== "string" || !Array.isArray(row.payload.aliases) || row.payload.aliases.some((alias) => typeof alias !== "string")) {
      throw new Error("EXISTING_MASTER_INVALID");
    }
  }
  for (const [type, code, name] of source) {
    if (!/^[A-Z0-9_-]{1,30}$/.test(code) || !/[A-Z0-9_]/.test(code) || !name.trim() || name.length > 100 || ids.has(sourceId(code)) || codes.has(norm(code)) || names.has(norm(name))) throw new Error("SOURCE_INVALID_OR_DUPLICATE");
    ids.add(sourceId(code)); codes.add(norm(code)); names.add(norm(name));
    const matchingCode = state.rows.find((row) => row.kind === "warehouses" && norm(row.code) === norm(code));
    if (matchingCode) {
      skipped.push({ code, name, reason: "existing code", existingCode: matchingCode.code, existingName: matchingCode.name, active: matchingCode.active });
      continue;
    }
    if (state.rows.some((row) => row.id === sourceId(code))) throw new Error(`MASTER_ID_COLLISION: ${code}`);
    const matchingName = state.rows.find((row) => row.kind === "warehouses" && [row.name, ...row.aliases].some((value) => norm(value) === norm(name)));
    if (matchingName) {
      skipped.push({ code, name, reason: "existing name or alias", existingCode: matchingName.code, existingName: matchingName.name, active: matchingName.active });
      continue;
    }
    // Use Nan MasterRow shape; no guessed parent site or typeId reference.
    const row = { id: sourceId(code), kind: "warehouses", code, name, active: true, type, parentId: "", typeId: "", start: "", end: "", contact: "", phone: "", aliases: [] };
    const error = validateMaster(state, row);
    if (error) throw new Error(`MASTER_VALIDATION_FAILED: ${code}: ${error}`);
    planned.push(row);
    state.rows.push(row);
  }
  return { planned, skipped };
}

export function validateTarget(env, args) {
  if (args.length !== 1 || !["--check", "--apply"].includes(args[0])) throw new Error("Use --check or --apply");
  if (env.NODE_ENV === "production" || env.FACTORY_DB_ENABLED !== "true" || env.FACTORY_DB_HOST !== "127.0.0.1" || env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" || env.FACTORY_DB_USER !== "foliar_fertilizer_app" || !env.FACTORY_DB_PASSWORD || (env.FACTORY_DB_INSTANCE_CONNECTION_NAME && env.FACTORY_DB_INSTANCE_CONNECTION_NAME !== "ionflow-data-prod:asia-southeast3:ionflow-central-postgres")) throw new Error("Unexpected Nan local proxy configuration. No changes made.");
  return { host: "127.0.0.1", port: 5433, database: "production", user: "foliar_fertilizer_app", password: env.FACTORY_DB_PASSWORD, ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000, application_name: "nan-icon-warehouse-import" };
}

const load = (client) => client.query(`SELECT id, kind, code, payload FROM foliar_fertilizer.settings_masters WHERE kind='warehouses' OR id=ANY($1::text[]) ORDER BY kind, code`, [sourceWarehouses.map(([, code]) => sourceId(code))]);

export async function runImport(client, mode, validateMaster, logger = console) {
  if (!["--check", "--apply"].includes(mode)) throw new Error("Invalid import mode");
  let inTransaction = false;
  try {
    await client.query(mode === "--check" ? "BEGIN READ ONLY" : "BEGIN");
    inTransaction = true;
    const { rows: [target] } = await client.query(`SELECT current_database() AS db, current_user AS role, to_regclass('foliar_fertilizer.settings_masters') IS NOT NULL AS master_table, has_table_privilege(current_user,to_regclass('foliar_fertilizer.settings_masters'),'SELECT') AS readable, has_table_privilege(current_user,to_regclass('foliar_fertilizer.settings_masters'),'INSERT') AS insertable`);
    if (target?.db !== "production" || target.role !== "foliar_fertilizer_app" || !target.master_table || !target.readable || !target.insertable) throw new Error("Unexpected target identity or master table permissions");
    logger.log("Verified target:", target);
    // Same lock as Nan saveFactoryMaster; serialize with settings edits.
    if (mode === "--apply") await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const before = (await load(client)).rows;
    const { planned, skipped } = buildImportPlan(before, validateMaster);
    logger.table(planned.map(({ code, name, type }) => ({ code, name, type, action: "insert" })));
    if (skipped.length) logger.table(skipped);
    if (mode === "--apply") {
      for (const row of planned) {
        const result = await client.query(`INSERT INTO foliar_fertilizer.settings_masters (id,kind,code,payload) VALUES ($1,$2,$3,$4::jsonb) RETURNING id`, [row.id, row.kind, row.code, JSON.stringify(row)]);
        if (result.rowCount !== 1 || result.rows[0]?.id !== row.id) throw new Error("INSERT_VERIFICATION_FAILED");
      }
      const after = (await load(client)).rows;
      const byId = new Map(after.map((row) => [row.id, row]));
      // pg jsonb returns a stable canonical order for old payloads, but not for new JS objects.
      for (const old of before) {
        if (JSON.stringify(byId.get(old.id)) !== JSON.stringify(old)) throw new Error("EXISTING_MASTER_CHANGED");
      }
      for (const row of planned) {
        const saved = byId.get(row.id);
        if (!saved || saved.kind !== row.kind || saved.code !== row.code || Object.keys(saved.payload).length !== Object.keys(row).length || Object.keys(row).some((key) => JSON.stringify(saved.payload[key]) !== JSON.stringify(row[key]))) throw new Error("IMPORT_READBACK_FAILED");
      }
      if (after.length !== before.length + planned.length) throw new Error("IMPORT_COUNT_MISMATCH");
    }
    await client.query("COMMIT");
    inTransaction = false;
    const result = { source: sourceWarehouses.length, existingWarehouses: before.filter((row) => row.kind === "warehouses").length, toInsert: planned.length, skipped: skipped.length, inserted: mode === "--apply" ? planned.length : 0 };
    logger.log(result);
    logger.log(mode === "--apply" ? "Warehouse import committed and verified in transaction." : "Preflight complete. No changes made.");
    return result;
  } catch (error) {
    if (inTransaction) await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const config = validateTarget(process.env, args);
  const { masterError } = await import("../src/features/master-data/master-domain.ts");
  const { default: pg } = await import("pg");
  const client = new pg.Client(config);
  try {
    await client.connect();
    await runImport(client, args[0], masterError);
  } finally { await client.end(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error("Warehouse import failed:", error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  });
}
