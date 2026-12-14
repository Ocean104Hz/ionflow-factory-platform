import { createHash } from "node:crypto";
import type { StockWriteQueries } from "../../../app/api/stock/_lib/stock-write-database.ts";
import { rowIdentity, soGroup, stockGroup, validPeriod, type PreviewRow, type StoredDocument } from "../../features/stock_products_bio/stock_products_bio_domain.ts";
import { parseStoredRows } from "../../features/stock_products_bio/stock_products_bio_client.ts";
import { draftCells, validDraftRow, type DraftChanges } from "../../features/stock_products_bio/stock_products_bio_draft.ts";
import { BioImportError } from "./import-service.ts";

export function draftRevision(rows: readonly StoredDocument[], period: string, actor: string): string {
  return createHash("sha256").update(JSON.stringify(["bio-draft-v1", period, actor, rows])).digest("hex");
}
function object(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
export function parseDraftRequest(value: unknown): { period: string; revision: string; changes: DraftChanges } {
  if (!object(value) || Object.keys(value).sort().join(",") !== "changes,period,revision" || typeof value.period !== "string" || !validPeriod(value.period) || typeof value.revision !== "string" || !/^[a-f0-9]{64}$/.test(value.revision) || !object(value.changes) || Object.keys(value.changes).sort().join(",") !== "remove,upsert") throw new BioImportError("BIO_INVALID_DRAFT");
  const upsert: unknown = value.changes.upsert; const remove: unknown = value.changes.remove;
  if (!Array.isArray(upsert) || !Array.isArray(remove) || upsert.length + remove.length === 0 || upsert.length + remove.length > 2000) throw new BioImportError("BIO_INVALID_DRAFT");
  const rows: unknown[] = upsert; const keys: unknown[] = remove;
  if (!rows.every(validDraftRow) || !keys.every((key): key is string => typeof key === "string" && key.length <= 200)) throw new BioImportError("BIO_INVALID_DRAFT");
  const all = [...rows.map(rowIdentity), ...keys];
  if (new Set(all).size !== all.length) throw new BioImportError("BIO_INVALID_DRAFT");
  return { period: value.period, revision: value.revision, changes: { upsert: rows, remove: keys } };
}
function rowScope(row: PreviewRow, period: string) {
  return { type: row.kind === "stock" ? "SNAPSHOT" : "SO", group: row.kind === "stock" ? stockGroup(period) : soGroup(period, row.source_sheet_name), date: row.kind === "stock" ? `${period}-01` : null, no: row.kind === "stock" ? null : row.values.so_number.text, note: row.kind === "stock" ? row.remark.text : null };
}
// Each BIO header has precisely one line. Never touch a header that fails ownership/scope checks.
const scopedHeader = `d.id=$1::bigint AND d.source_group_code=$2 AND d.document_type=$3 AND d.document_date IS NOT DISTINCT FROM $4::date AND d.status='CONFIRMED' AND d.customer_id IS NULL AND d.reference_document_id IS NULL AND (SELECT count(*) FROM foliar_fertilizer.r_stock_document_lines a WHERE a.document_id=d.id)=1 AND EXISTS (SELECT 1 FROM foliar_fertilizer.r_stock_document_lines a WHERE a.document_id=d.id AND a.line_no=1 AND a.item_id IS NULL AND a.owner_kind='UNKNOWN' AND a.owner_customer_id IS NULL AND a.source_sheet_name=$5)`;
export async function saveBioDraft(db: StockWriteQueries, request: ReturnType<typeof parseDraftRequest>, actor: string, read: (db: StockWriteQueries, period: string) => Promise<StoredDocument[]>) {
  const input = parseDraftRequest(request);
  const { period, revision, changes } = input;
  await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  const target = await db.query("SELECT current_database()='production' AND current_user='foliar_fertilizer_app' AS valid");
  if (target.length !== 1 || target[0].valid !== true) throw new BioImportError("BIO_DB_TARGET_MISMATCH", 503);
  // Same lock used by first-import so draft saves and imports cannot race.
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)", ["stock_products_bio", Number(period.replace("-", ""))]);
  const stored = await read(db, period);
  const rows = parseStoredRows({ ok: true, rows: stored }, period);
  if (stored.some(r => !/^\d+$/.test(r.id)) || new Set(stored.map(r => r.id)).size !== stored.length) throw new BioImportError("BIO_INVALID_DRAFT", 409);
  if (draftRevision(stored, period, actor) !== revision) throw new BioImportError("BIO_DRAFT_STALE", 409);
  const before = new Map(rows.map((row, i) => [rowIdentity(row), { row, id: stored[i].id }]));
  for (const key of changes.remove) if (!before.has(key)) throw new BioImportError("BIO_INVALID_DRAFT", 409);
  for (const row of changes.upsert) {
    const existing = before.get(rowIdentity(row));
    if (existing) {
      const previous = draftCells(existing.row);
      if (draftCells(row).some((cell, index) => cell.formula !== undefined && (cell.formula !== previous[index]?.formula || cell.text !== previous[index]?.text))) throw new BioImportError("BIO_INVALID_DRAFT", 409);
    }
    if (existing ? existing.row.kind !== row.kind || existing.row.origin !== row.origin || JSON.stringify(existing.row.unmapped) !== JSON.stringify(row.unmapped) : row.origin !== "manual" || row.unmapped.some(c => c.cell.text !== "" || c.cell.formula !== undefined)) throw new BioImportError("BIO_INVALID_DRAFT", 409);
  }
  for (const row of changes.upsert) {
    const scope = rowScope(row, period); const existing = before.get(rowIdentity(row));
    const saved = existing ? await db.query(`WITH changed AS (UPDATE foliar_fertilizer.m_stock_documents d SET document_no=$6,updated_at=now() WHERE ${scopedHeader} RETURNING id) UPDATE foliar_fertilizer.r_stock_document_lines l SET source_data=$7::json,note=$8,updated_at=now() FROM changed WHERE l.document_id=changed.id AND l.line_no=1 RETURNING l.id::text AS id`, [existing.id, scope.group, scope.type, scope.date, row.source_sheet_name, scope.no, JSON.stringify(row), scope.note]) : await db.query(`WITH added AS (INSERT INTO foliar_fertilizer.m_stock_documents(document_type,document_no,document_date,source_group_code,status) VALUES($1,$2,$3::date,$4,'CONFIRMED') RETURNING id) INSERT INTO foliar_fertilizer.r_stock_document_lines(document_id,line_no,item_id,owner_kind,owner_customer_id,source_sheet_name,source_data,note) SELECT id,1,NULL,'UNKNOWN',NULL,$5,$6::json,$7 FROM added RETURNING id::text AS id`, [scope.type, scope.no, scope.date, scope.group, row.source_sheet_name, JSON.stringify(row), scope.note]);
    if (saved.length !== 1 || typeof saved[0].id !== "string") throw new BioImportError("BIO_DRAFT_WRITE_MISMATCH", 503);
  }
  for (const key of changes.remove) {
    const existing = before.get(key);
    if (!existing) throw new BioImportError("BIO_INVALID_DRAFT", 409);
    const scope = rowScope(existing.row, period);
    const result = await db.query(`UPDATE foliar_fertilizer.m_stock_documents d SET status='CANCELLED',updated_at=now() WHERE ${scopedHeader} RETURNING id::text AS id`, [existing.id, scope.group, scope.type, scope.date, existing.row.source_sheet_name]);
    if (result.length !== 1 || typeof result[0].id !== "string") throw new BioImportError("BIO_DRAFT_WRITE_MISMATCH", 503);
  }
  return { saved: changes.upsert.length, cancelled: changes.remove.length };
}
