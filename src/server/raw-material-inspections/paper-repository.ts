import "server-only";
import { randomUUID } from "node:crypto";
import { consumePaperNumber } from "../document-number/service.ts";
import type { AuthenticatedFactoryUser } from "../auth/auth-service.ts";
import {
  getDevelopmentDatabase,
  type DatabaseRow,
  type ReadOnlyQueries,
  type WriteQueries,
} from "@/src/server/database/database";
import {
  validatePaperInput,
  validatePaperMaterialSelection,
  PaperConflictError,
  type PaperInput,
  type PaperRawMaterial,
  type PaperRecord,
} from "@/src/features/raw-material-inspections/paper-domain";

const HEADER = "foliar_fertilizer.m_qc_receiving_sheet";
const LINES = "foliar_fertilizer.r_qc_receiving_sheet_lines";
const HISTORY = "foliar_fertilizer.r_qc_receiving_sheet_history";
const RAW_MATERIALS = "foliar_fertilizer.m_stock_raw_material_codes";

type Actor = { id: string; displayName: string };

const selection = `h.id::text, h.version::text, h.document_number AS number, h.document_date::text AS date,
  (SELECT COALESCE(jsonb_agg(jsonb_build_object('lineNo',l.line_no,'materialCode',l.material_code,'materialName',l.material_name,'supplierCode',l.supplier_code,'quantity',l.quantity::text,'unit',l.unit,'weight',l.weight,'contamination',l.contamination,'physical',l.physical,'color',l.color,'note',l.note) ORDER BY l.line_no),'[]'::jsonb) FROM ${LINES} l WHERE l.sheet_id=h.id) AS lines`;

function map(row: DatabaseRow): PaperRecord {
  // Validate DB data too. Never silently drop an invalid or missing line.
  try {
    return {
      ...validatePaperInput(row),
      id: String(row.id),
      version: String(row.version),
    };
  } catch {
    throw new Error("QC_PAPER_DATA_INVALID");
  }
}

async function queryRawMaterials(
  tx: ReadOnlyQueries,
): Promise<PaperRawMaterial[]> {
  const rows = await tx.query(
    `SELECT code, name, category_code, category_name
     FROM ${RAW_MATERIALS}
     WHERE is_active = true
     ORDER BY category_code, code`,
  );
  return rows
    .map((row) => ({
      code: row.code == null ? "" : String(row.code).trim(),
      name: row.name == null ? "" : String(row.name).trim(),
      categoryCode:
        row.category_code == null ? "" : String(row.category_code).trim(),
      categoryName:
        row.category_name == null ? "" : String(row.category_name).trim(),
    }))
    .filter((row) => row.code && row.name);
}

export async function listPaperRawMaterials(): Promise<PaperRawMaterial[]> {
  return getDevelopmentDatabase().readOnly(queryRawMaterials);
}

async function get(tx: ReadOnlyQueries, id: string): Promise<PaperRecord> {
  const rows = await tx.query(
    `SELECT ${selection} FROM ${HEADER} h WHERE h.id=$1 AND h.archived_at IS NULL`,
    [id],
  );
  if (!rows[0]) throw new PaperConflictError("ไม่พบเอกสาร กรุณาโหลดใหม่");
  return map(rows[0]);
}

export async function listPaperRecords(): Promise<PaperRecord[]> {
  return getDevelopmentDatabase().readOnly(async (tx) =>
    (
      await tx.query(
        `SELECT ${selection} FROM ${HEADER} h WHERE h.archived_at IS NULL ORDER BY h.document_date DESC,h.id DESC`,
      )
    ).map(map),
  );
}

async function saveLines(tx: WriteQueries, id: string, input: PaperInput) {
  for (const l of input.lines) {
    await tx.query(
      `INSERT INTO ${LINES}(sheet_id,line_no,material_code,material_name,supplier_code,quantity,unit,weight,contamination,physical,color,note) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        l.lineNo,
        l.materialCode,
        l.materialName,
        l.supplierCode,
        l.quantity,
        l.unit,
        l.weight,
        l.contamination,
        l.physical,
        l.color,
        l.note,
      ],
    );
  }
}

async function audit(
  tx: WriteQueries,
  id: string,
  version: string,
  action: "created" | "updated" | "archived",
  actor: Actor,
  before: PaperRecord | null,
  after: PaperRecord | null,
) {
  await tx.query(
    `INSERT INTO ${HISTORY}(id,sheet_id,record_version,action,actor_id,actor_display_name,changes) VALUES ($1,$2,$3::bigint,$4,$5,$6,$7::jsonb)`,
    [
      randomUUID(),
      id,
      version,
      action,
      actor.id,
      actor.displayName,
      JSON.stringify({ before, after }),
    ],
  );
}

export async function createPaperRecord(
  input: PaperInput,
  actor: AuthenticatedFactoryUser,
  numberReservationId: unknown,
): Promise<PaperRecord> {
  return getDevelopmentDatabase().write(async (tx) => {
    // Coordinate with Settings Master Data changes.
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const validated = validatePaperMaterialSelection(
      input,
      null,
      await queryRawMaterials(tx),
    );
    const id = randomUUID();
    await consumePaperNumber(tx, actor, {
      reservationId: numberReservationId,
      documentNo: validated.number,
      date: validated.date,
      documentId: id,
    });
    await tx.query(
      `INSERT INTO ${HEADER}(id,document_number,document_date,created_by) VALUES ($1,$2,$3::date,$4)`,
      [id, validated.number, validated.date, actor.id],
    );
    await saveLines(tx, id, validated);
    const saved = await get(tx, id);
    await audit(tx, id, saved.version, "created", actor, null, saved);
    return saved;
  });
}

async function lock(tx: WriteQueries, id: string, version: string) {
  const rows = await tx.query(
    `SELECT id FROM ${HEADER} WHERE id=$1 AND version=$2::bigint AND archived_at IS NULL FOR UPDATE`,
    [id, version],
  );
  if (!rows[0])
    throw new PaperConflictError("เอกสารมีการเปลี่ยนแปลง กรุณาโหลดใหม่");
  return get(tx, id);
}

export async function updatePaperRecord(
  id: string,
  version: string,
  input: PaperInput,
  actor: Actor,
): Promise<PaperRecord> {
  return getDevelopmentDatabase().write(async (tx) => {
    // Coordinate with Settings Master Data changes.
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const before = await lock(tx, id, version);
    if (input.number !== before.number)
      throw new PaperConflictError("ไม่สามารถเปลี่ยนเลขเอกสารเดิมได้");
    const validated = validatePaperMaterialSelection(
      input,
      before,
      await queryRawMaterials(tx),
    );
    await tx.query(
      `UPDATE ${HEADER} SET document_date=$1::date,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=$2`,
      [validated.date, id],
    );
    await tx.query(`DELETE FROM ${LINES} WHERE sheet_id=$1`, [id]);
    await saveLines(tx, id, validated);
    const saved = await get(tx, id);
    await audit(tx, id, saved.version, "updated", actor, before, saved);
    return saved;
  });
}

export async function archivePaperRecord(
  id: string,
  version: string,
  actor: Actor,
) {
  return getDevelopmentDatabase().write(async (tx) => {
    // Coordinate with Settings Master Data changes.
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const before = await lock(tx, id, version);
    const rows = await tx.query(
      `UPDATE ${HEADER} SET archived_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=$1 RETURNING version::text`,
      [id],
    );
    if (!rows[0]) throw new PaperConflictError("ไม่พบเอกสาร");
    await audit(
      tx,
      id,
      String(rows[0].version),
      "archived",
      actor,
      before,
      null,
    );
  });
}