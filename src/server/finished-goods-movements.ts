import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import { requireFactoryModule, type AuthenticatedFactoryUser } from "./auth/auth-service.ts";
import { consumeNumber } from "./document-number/service.ts";
import { validDocumentDate } from "../lib/document-number/contract.ts";
import {
  isQuantity, lineError, maxLines, productTypes,
  type MovementReport, type MovementReportInput, type ProductOption, type ProductType,
} from "../features/finished-goods-movements/movement-report-domain.ts";

const moduleKey = "finished_goods_movements";
type Connect = () => Promise<PoolClient>;
const connectPool: Connect = () => getFactoryDatabasePool().connect();

export class MovementReportError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function bad(message = "ข้อมูลใบรายงานไม่ถูกต้อง"): never { throw new MovementReportError(400, message); }
function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) bad();
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) bad("ข้อความยาวเกินกำหนดหรือไม่ถูกต้อง");
  return value.trim();
}

export function parseMovementReport(input: unknown): MovementReportInput {
  const raw = object(input);
  const date = text(raw.date, 10), productType = text(raw.productType, 20);
  const documentNumber = text(raw.documentNumber, 65);
  if (!validDocumentDate(date)) bad("กรุณาระบุวันที่ให้ถูกต้อง");
  if (!/^[A-Z0-9/_-]{4,65}$/.test(documentNumber)) bad("กรุณาสร้างเลขที่เอกสาร");
  if (!Object.hasOwn(productTypes, productType)) bad("กรุณาเลือกสินค้าโรงงานหรือสินค้า ODM");
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > maxLines) bad(`ใบรายงานต้องมีสินค้า 1–${maxLines} รายการ`);
  const lines = raw.lines.map((entry, index) => {
    const row = object(entry);
    const line = {
      group: text(row.group, 200), groupCode: text(row.groupCode ?? "", 100), code: text(row.code, 100), name: text(row.name, 500), unit: text(row.unit, 100),
      opening: text(row.opening, 20), produced: text(row.produced, 20), issued: text(row.issued, 20), remark: text(row.remark, 1000),
    };
    const error = lineError(line, index + 1);
    if (error) bad(error);
    return line;
  });
  return { documentNumber, date, productType: productType as ProductType, preparedBy: text(raw.preparedBy, 200), checkedBy: text(raw.checkedBy, 200), lines };
}

function reportId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) bad("รหัสเอกสารไม่ถูกต้อง");
  return value;
}

async function transaction<T>(connect: Connect, mode: "READ ONLY" | "READ WRITE", work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await connect();
  let broken = false;
  try {
    await client.query(`BEGIN ${mode}`);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { broken = true; }
    const known = error as { code?: string; constraint?: string };
    if (known?.code === "23505" && known.constraint === "finished_goods_movement_reports_live_key")
      throw new MovementReportError(409, "มีใบรายงานของวันที่และประเภทสินค้านี้แล้ว กรุณาแก้ไขใบเดิม");
    throw error;
  } finally { client.release(broken); }
}

type StoredReport = {
  id: string; document_no: string; date: string; product_type: ProductType; prepared_by: string; checked_by: string; revision: number;
  lines: { group: string; groupCode: string; code: string; name: string; unit: string; opening: number | null; produced: number | null; issued: number | null; remaining: number | null; remark: string }[];
};

async function readReports(client: PoolClient, id: string | null = null): Promise<MovementReport[]> {
  const { rows } = await client.query<StoredReport>(`
    SELECT r.id, r.document_no, to_char(r.report_date,'YYYY-MM-DD') AS date, r.product_type, r.prepared_by, r.checked_by, r.revision,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'group',l.group_name,'groupCode',l.group_code,'code',l.product_code,'name',l.product_name,'unit',l.unit,'opening',l.opening_quantity,
        'produced',l.produced_quantity,'issued',l.issued_quantity,'remaining',l.remaining_quantity,'remark',l.remark) ORDER BY l.line_no)
        FROM foliar_fertilizer.finished_goods_movement_report_lines l WHERE l.report_id=r.id),'[]'::jsonb) AS lines
    FROM foliar_fertilizer.finished_goods_movement_reports r
    WHERE r.deleted_at IS NULL AND ($1::uuid IS NULL OR r.id=$1::uuid)
    ORDER BY r.report_date DESC, r.document_no DESC`, [id]);
  const quantity = (value: number | null) => value === null ? "" : String(value);
  return rows.map((row) => ({
    id: row.id, documentNumber: row.document_no, date: row.date, productType: row.product_type, preparedBy: row.prepared_by, checkedBy: row.checked_by, revision: row.revision,
    lines: row.lines.map((line) => ({ ...line, opening: quantity(line.opening), produced: quantity(line.produced), issued: quantity(line.issued), remaining: quantity(line.remaining) })),
  }));
}

export async function listMovementReports(user: AuthenticatedFactoryUser, connect: Connect = connectPool): Promise<MovementReport[]> {
  requireFactoryModule(user, moduleKey);
  return transaction(connect, "READ ONLY", (client) => readReports(client));
}

/** Names, codes, units and remaining quantities of the products on /stock_products; the newest snapshot of each product wins. */
export async function listMovementProducts(user: AuthenticatedFactoryUser, connect: Connect = connectPool): Promise<ProductOption[]> {
  requireFactoryModule(user, moduleKey);
  const products = await transaction(connect, "READ ONLY", async (client) => (await client.query<ProductOption>(`
    SELECT "group", code, name, unit, balance FROM (
      SELECT DISTINCT ON (upper(code), upper(name)) "group", code, name, unit, balance FROM (
        SELECT btrim(COALESCE(i.item_group,'')) AS "group", btrim(COALESCE(i.item_code,'')) AS code,
          btrim(i.name) AS name, btrim(COALESCE(i.stock_unit,'')) AS unit,
          btrim(COALESCE(l.source_data->>'remaining_quantity','')) AS balance, d.document_date, l.id
        FROM foliar_fertilizer.m_stock_documents d
        JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id=d.id
        JOIN foliar_fertilizer.m_stock_items i ON i.id=l.item_id
        WHERE d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND i.item_type='FG' AND i.is_active AND l.owner_kind='COMPANY'
      ) entries WHERE name <> ''
      ORDER BY upper(code), upper(name), document_date DESC NULLS LAST, id DESC
    ) products ORDER BY "group", code, name`)).rows);
  return products.map((item) => {
    const balance = item.balance.replaceAll(",", "");
    return { ...item, balance: isQuantity(balance, true) ? balance : "" };
  });
}

async function insertLines(client: PoolClient, id: string, lines: MovementReportInput["lines"]) {
  const rows = lines.map((line, index) => ({ ...line, line_no: index + 1,
    opening: line.opening || null, produced: line.produced || null, issued: line.issued || null }));
  await client.query(`INSERT INTO foliar_fertilizer.finished_goods_movement_report_lines
      (report_id,line_no,group_name,group_code,product_code,product_name,unit,opening_quantity,produced_quantity,issued_quantity,remark)
    SELECT $1::uuid,x.line_no,x."group",x."groupCode",x.code,x.name,x.unit,x.opening,x.produced,x.issued,x.remark
    FROM jsonb_to_recordset($2::jsonb) AS x(line_no integer,"group" text,"groupCode" text,code text,name text,unit text,opening numeric,produced numeric,issued numeric,remark text)`,
  [id, JSON.stringify(rows)]);
}

async function lockReport(client: PoolClient, id: string, revision: unknown) {
  const { rows } = await client.query<{ revision: number; document_no: string; date: string }>(
    "SELECT revision, document_no, to_char(report_date,'YYYY-MM-DD') AS date FROM foliar_fertilizer.finished_goods_movement_reports WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [id]);
  if (!rows[0]) throw new MovementReportError(404, "ไม่พบใบรายงานหรือถูกลบแล้ว");
  if (rows[0].revision !== revision) throw new MovementReportError(409, "ใบรายงานถูกแก้ไขแล้ว กรุณาเปิดใหม่อีกครั้ง");
  return rows[0];
}

export async function saveMovementReport(user: AuthenticatedFactoryUser, input: unknown, connect: Connect = connectPool): Promise<MovementReport> {
  requireFactoryModule(user, moduleKey);
  const command = object(input);
  const editing = command.id !== undefined;
  const id = editing ? reportId(command.id) : randomUUID();
  const report = parseMovementReport(command.report);
  return transaction(connect, "READ WRITE", async (client) => {
    const values = [id, report.productType, report.preparedBy, report.checkedBy, user.id];
    if (editing) {
      const current = await lockReport(client, id, command.revision);
      // The number carries the month of the date, so both stay as first issued.
      if (current.document_no !== report.documentNumber || current.date !== report.date) bad("ไม่สามารถเปลี่ยนเลขที่หรือวันที่ของใบรายงานที่บันทึกแล้ว");
      await client.query(`UPDATE foliar_fertilizer.finished_goods_movement_reports SET product_type=$2,prepared_by=$3,checked_by=$4,
        updated_by=$5,updated_at=clock_timestamp(),revision=revision+1 WHERE id=$1`, values);
      await client.query("DELETE FROM foliar_fertilizer.finished_goods_movement_report_lines WHERE report_id=$1", [id]);
    } else {
      // Same locks as number allocation, so a reservation and this save cannot race.
      await client.query("SELECT pg_catalog.pg_advisory_xact_lock_shared(20261125, 1)");
      await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))", [moduleKey]);
      await consumeNumber(client, user, moduleKey, {
        reservationId: command.numberReservationId, documentNo: report.documentNumber, date: report.date, documentId: id,
      });
      await client.query(`INSERT INTO foliar_fertilizer.finished_goods_movement_reports(id,product_type,prepared_by,checked_by,created_by,updated_by,report_date,document_no)
        VALUES($1,$2,$3,$4,$5,$5,$6,$7)`, [...values, report.date, report.documentNumber]);
    }
    await insertLines(client, id, report.lines);
    return (await readReports(client, id))[0];
  });
}

export async function deleteMovementReport(user: AuthenticatedFactoryUser, input: unknown, connect: Connect = connectPool): Promise<{ id: string }> {
  requireFactoryModule(user, moduleKey);
  const command = object(input);
  const id = reportId(command.id);
  return transaction(connect, "READ WRITE", async (client) => {
    await lockReport(client, id, command.revision);
    await client.query(`UPDATE foliar_fertilizer.finished_goods_movement_reports
      SET deleted_at=clock_timestamp(),updated_at=clock_timestamp(),updated_by=$2,revision=revision+1 WHERE id=$1`, [id, user.id]);
    return { id };
  });
}
