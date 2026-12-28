import "server-only";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import { requireFactoryModule, type AuthenticatedFactoryUser } from "./auth/auth-service.ts";
import { consumeNumber } from "./document-number/service.ts";
import { saveReport, validDate, validDecimal, type PackagingReport } from "../features/packaging-reports/packaging-domain.ts";

import type {
  PackingItem,
  PackingReportOption,
  PackingStockProductOption, // [เพิ่ม]
  PackingSummary,
  PackingSummaryData,
} from "../features/packing-summary/packing-summary-domain.ts";
import {
  isStockProductsUnitReference,
  type StockProductsUnitReference,
} from "../features/stock_products/stock_products_domain.ts";

export type PackagingKind = "packaging_report" | "packing_summary";
type Database = Pick<PoolClient, "query">;
export class PackagingError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function bad(message = "ข้อมูลเอกสารไม่ตรงกับแบบฟอร์ม"): never { throw new PackagingError(400, message); }
function conflict(message: string): never { throw new PackagingError(409, message); }
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) bad();
  return value as Record<string, unknown>;
}
function fields<K extends string>(input: Record<string, unknown>, keys: readonly K[]): Record<K, string> {
  return Object.fromEntries(keys.map((key) => {
    const value = input[key];
    if (typeof value !== "string" || value.length > 4000) bad();
    return [key, value];
  })) as Record<K, string>;
}
function rows<T>(value: unknown, read: (input: Record<string, unknown>) => T, max = 200): T[] {
  if (!Array.isArray(value) || value.length > max) bad();
  return value.map((item) => read(obj(item)));
}
function triState(value: unknown) {
  if (value !== null && typeof value !== "boolean") bad();
  return value;
}
const uuid = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

function optionalStockItemId(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{0,18}$/.test(value) ||
    (value.length === 19 && value > "9223372036854775807")
  ) {
    bad("รหัสอ้างอิงสินค้าสต็อกไม่ถูกต้อง");
  }
  return value;
}

function optionalStockPeriod(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-01$/.test(value) || !validDate(value)) {
    bad("งวดเดือนของสต็อกสินค้าไม่ถูกต้อง");
  }
  return value;
}

function optionalProductCode(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.includes("\0") || value.length > 100) {
    bad("รหัสสินค้าอ้างอิงไม่ถูกต้อง");
  }
  return value.trim() || undefined;
}

function optionalUnitRef(value: unknown, unit: string): StockProductsUnitReference | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isStockProductsUnitReference(value) || value.value !== unit) {
    bad("ข้อมูลอ้างอิงหน่วยนับไม่ตรงกับหน่วยนับของรายการ");
  }
  return value;
}

function sameUnitReference(
  left: StockProductsUnitReference | null | undefined,
  right: StockProductsUnitReference | null | undefined,
): boolean {
  if (!left || !right) return (left ?? undefined) === (right ?? undefined);
  return (
    left.kind === right.kind &&
    left.id === right.id &&
    left.code === right.code &&
    left.name === right.name &&
    left.value === right.value
  );
}

function canKeepPreviousStockRef(item: PackingItem, prev: PackingItem | undefined): boolean {
  if (!prev) return false;
  return (
    prev.stockItemId === item.stockItemId &&
    prev.stockPeriod === item.stockPeriod &&
    prev.productName.trim() === item.productName.trim() &&
    (prev.productCode ?? undefined) === (item.productCode ?? undefined) &&
    (!item.unitRef || (prev.unit === item.unit && sameUnitReference(prev.unitRef, item.unitRef)))
  );
}

type VerifiedStockRow = {
  id: string;
  period_date: string;
  code: string | null;
  name: string;
  unit: string | null;
  unit_ref: unknown;
};

async function verifyPackingStockReferences(
  client: PoolClient,
  items: readonly PackingItem[],
  previousItems?: readonly PackingItem[],
): Promise<PackingItem[]> {
  const previousById = new Map((previousItems ?? []).map((item) => [item.id, item]));
  const needsCheck = new Set<string>();
  const itemIds: string[] = [];
  const periodDates: string[] = [];

  for (const item of items) {
    if (!item.stockItemId || !item.stockPeriod) continue;
    if (canKeepPreviousStockRef(item, previousById.get(item.id))) continue;

    const key = `${item.stockPeriod}:${item.stockItemId}`;
    if (!needsCheck.has(key)) {
      needsCheck.add(key);
      itemIds.push(item.stockItemId);
      periodDates.push(item.stockPeriod);
    }
  }

  if (itemIds.length === 0) return [...items];

  const result = await client.query<VerifiedStockRow>(
    `SELECT
       i.id::text AS id,
       to_char(d.document_date, 'YYYY-MM-DD') AS period_date,
       i.item_code AS code,
       i.name,
       NULLIF(i.stock_unit, '') AS unit,
       l.source_data->'unit_ref' AS unit_ref
     FROM unnest($1::bigint[], $2::date[]) AS req(item_id, period_date)
     JOIN foliar_fertilizer.m_stock_items i
       ON i.id = req.item_id
     JOIN foliar_fertilizer.r_stock_document_lines l
       ON l.item_id = i.id
     JOIN foliar_fertilizer.m_stock_documents d
       ON d.id = l.document_id
      AND d.document_date = req.period_date
     WHERE i.item_type = 'FG'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
       AND d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED'`,
    [itemIds, periodDates],
  );

  const byKey = new Map<string, { code: string | null; name: string; unit: string | null; unitRef?: StockProductsUnitReference }>();
  for (const row of result.rows) {
    const key = `${row.period_date}:${row.id}`;
    if (byKey.has(key)) {
      conflict("พบข้อมูลสต็อกสินค้าซ้ำในงวดที่เลือก กรุณาตรวจสอบหน้าสต็อกสินค้า");
    }

    let unitRef: StockProductsUnitReference | undefined;
    if (row.unit_ref !== undefined && row.unit_ref !== null) {
      if (!isStockProductsUnitReference(row.unit_ref) || row.unit_ref.value !== row.unit) {
        conflict("ข้อมูลอ้างอิงหน่วยนับในสต็อกไม่ถูกต้อง กรุณาตรวจสอบหน้าสต็อกสินค้า");
      }
      unitRef = row.unit_ref;
    }

    byKey.set(key, { code: row.code, name: row.name, unit: row.unit, unitRef });
  }

  return items.map((item, index) => {
    if (!item.stockItemId || !item.stockPeriod) return item;
    if (canKeepPreviousStockRef(item, previousById.get(item.id))) return item;

    const matched = byKey.get(`${item.stockPeriod}:${item.stockItemId}`);
    if (!matched) {
      conflict(`รายการที่ ${index + 1} ไม่พบสินค้าในสต๊อกสินค้าของงวดที่เลือกแล้ว กรุณาเลือกสินค้าใหม่`);
    }

    if (item.productName.trim() !== matched.name.trim()) {
      conflict(`รายการที่ ${index + 1} ชื่อสินค้าไม่ตรงกับข้อมูลสต๊อกสินค้า กรุณาเลือกสินค้าใหม่`);
    }

    if (item.unitRef && (item.unit !== matched.unit || !sameUnitReference(item.unitRef, matched.unitRef))) {
      conflict(`รายการที่ ${index + 1} ข้อมูลหน่วยนับไม่ตรงกับสต๊อกสินค้า กรุณาเลือกสินค้าใหม่`);
    }

    const productCode = matched.code?.trim() || undefined;
    return {
      id: item.id,
      productName: item.productName,
      sizeKg: item.sizeKg,
      ...(item.sizeUnit === undefined ? {} : { sizeUnit: item.sizeUnit }),
      quantity: item.quantity,
      unit: item.unit,
      remark: item.remark,
      stockItemId: item.stockItemId,
      stockPeriod: item.stockPeriod,
      ...(productCode ? { productCode } : {}),
      ...(item.unitRef ? { unitRef: item.unitRef } : {}),
    };
  });
}

function parseReport(input: unknown): PackagingReport {
  const raw = obj(input);
  const { profileId, status, disposition } = raw;
  if ((profileId !== "ITECH" && profileId !== "IFOAM") ||
      (status !== "DRAFT" && status !== "RECORDED") || disposition !== "NOT_EVALUATED") bad();
  return {
    ...fields(raw, ["id", "documentNumber", "location", "documentDate", "remarks", "updatedAt"]),
    profileId, status, disposition, createdAt: "",
    signers: rows(raw.signers, (row) => fields(row, ["role", "name", "date"]), 4),
    sets: rows(raw.sets, (set) => {
      const { setNo } = set;
      if (typeof setNo !== "number" || !Number.isSafeInteger(setNo)) bad();
      return {
        ...fields(set, ["id", "remarks"]), setNo,
        contexts: rows(set.contexts, (row) => fields(row, ["id", "fertilizerName", "productionDate", "packageType", "packageWeight", "packageUnit", "quantity", "lotCode"])),
        inspections: rows(set.inspections, (row) => ({
          ...fields(row, ["id", "contextId", "packingTime", "hourlySamplingTime", "bagWeight1", "bagWeight2", "moisture", "waterSolubility", "dust"]),
          physicalCondition: triState(row.physicalCondition), bagCodeMarking: triState(row.bagCodeMarking), bagSealing: triState(row.bagSealing),
        })),
        loadCells: rows(set.loadCells, (row) => fields(row, ["id", "time", "weight"])),
        comparisons: rows(set.comparisons, (row) => fields(row, ["id", "time", "qcWeight", "masterWeight"])),
      };
    }, 50),
  };
}

function parseSummary(input: unknown): PackingSummary {
  const raw = obj(input);
  const head = fields(raw, ["id", "documentNo", "location", "date", "updatedAt"]);
  const location = head.location.trim();
  if (!location || !validDate(head.date) || !head.documentNo.trim()) {
    bad("กรุณาระบุสถานที่ วันที่ และเลขที่เอกสาร IT ตามด้วยตัวเลข");
  }
  const items = rows(raw.items, (row): PackingItem => {
    const base = fields(row, ["id", "productName", "sizeKg", "quantity", "unit", "remark"]);
    const sizeUnit = row.sizeUnit === undefined ? undefined : fields(row, ["sizeUnit"]).sizeUnit.trim();
    const stockItemId = optionalStockItemId(row.stockItemId);
    const stockPeriod = optionalStockPeriod(row.stockPeriod);
    const productCode = optionalProductCode(row.productCode);
    const unitRef = optionalUnitRef(row.unitRef, base.unit);

    if ((stockItemId && !stockPeriod) || (!stockItemId && stockPeriod)) {
      bad("ข้อมูลอ้างอิงสินค้าสต็อกไม่ครบถ้วน");
    }
    if (!stockItemId && productCode) {
      bad("ข้อมูลรหัสสินค้าอ้างอิงไม่ถูกต้อง");
    }

    return {
      ...base,
      ...(sizeUnit === undefined ? {} : { sizeUnit }),
      ...(stockItemId && stockPeriod ? { stockItemId, stockPeriod } : {}),
      ...(stockItemId && productCode ? { productCode } : {}),
      ...(unitRef ? { unitRef } : {}),
    };
  });
  if (!items.length || new Set(items.map((row) => row.id)).size !== items.length) bad("กรุณาเพิ่มรายการสินค้า");
  items.forEach((row, index) => {
    if (!row.id || !row.productName.trim() || !row.unit.trim() || !validDecimal(row.quantity, true) ||
        (row.sizeKg && !validDecimal(row.sizeKg))) {
      bad(`รายการที่ ${index + 1} ต้องมีชื่อสินค้า จำนวนมากกว่า 0 และหน่วยนับ ขนาดต้องเป็นตัวเลขที่ไม่ติดลบ`);
    }
  });
  items.forEach((row, index) => {
    if (row.sizeKg && row.sizeUnit === "") bad(`รายการที่ ${index + 1} กรอกขนาดแล้ว กรุณาเลือกหน่วยนับ(ขนาด)`);
  });
  if (!Array.isArray(raw.reportIds) || raw.reportIds.length > 200 || !raw.reportIds.every(uuid) ||
      new Set(raw.reportIds).size !== raw.reportIds.length) bad("ข้อมูลรายงานอ้างอิงไม่ถูกต้อง");
  return {
    ...head, location, items, reportIds: raw.reportIds,
    signers: fields(obj(raw.signers), ["packer", "supervisor", "packingHead", "approver"]),
    createdAt: "",
  };
}

export async function readPackaging(user: AuthenticatedFactoryUser, kind: PackagingKind, db: Database = getFactoryDatabasePool()) {
  requireFactoryModule(user, kind);
  if (kind === "packaging_report") {
    const { rows } = await db.query<{ payload: PackagingReport }>(
      "SELECT payload FROM foliar_fertilizer.packaging_reports WHERE deleted_at IS NULL ORDER BY payload->>'updatedAt' DESC",
    );
    return { records: rows.map((row) => row.payload) };
  }
  // Summary lookup exposes only the report identity and display fields.
  const { rows: [data] } = await db.query<PackingSummaryData>(
    `SELECT
       (SELECT COALESCE(jsonb_agg(payload ORDER BY payload->>'updatedAt' DESC), '[]') FROM foliar_fertilizer.packing_summaries WHERE NOT payload ? 'deletedAt') AS records,
       (SELECT COALESCE(jsonb_agg(jsonb_build_object(
         'id', r.id, 'documentNumber', r.document_no, 'documentDate', r.payload->>'documentDate',
         'status', r.payload->>'status', 'linkedSummaryId', ref.summary_id
       ) ORDER BY r.document_no), '[]')
        FROM foliar_fertilizer.packaging_reports r LEFT JOIN foliar_fertilizer.packing_summary_reports ref ON ref.report_id=r.id
        WHERE r.profile_id='ITECH' AND r.document_no<>'' AND r.deleted_at IS NULL) AS reports`,
  );
  return data;
}

type PickerQueryRow = {
  id: string;
  period_date: string;
  code: string | null;
  name: string;
  group: string | null;
  unit: string | null;
  remark: string;
  unit_ref: unknown;
  remaining_quantity: string | null;
};

export async function readPackingSummaryStockProducts(
  user: AuthenticatedFactoryUser,
  db: Database = getFactoryDatabasePool(),
): Promise<{ rows: PackingStockProductOption[] }> {
  // ตรวจเฉพาะสิทธิ์หน้า packing_summary ไม่บังคับสิทธิ์ stock_products
  requireFactoryModule(user, "packing_summary");

  const { rows: records } = await db.query<PickerQueryRow>(
    `SELECT
       i.id::text AS id,
       to_char(d.document_date, 'YYYY-MM-DD') AS period_date,
       i.item_code AS code,
       i.name,
       i.item_group AS "group",
       NULLIF(i.stock_unit, '') AS unit,
       COALESCE(l.note, '') AS remark,
       l.source_data->'unit_ref' AS unit_ref,
       l.source_data->>'remaining_quantity' AS remaining_quantity
     FROM foliar_fertilizer.m_stock_items i
     JOIN foliar_fertilizer.r_stock_document_lines l
       ON l.item_id = i.id
     JOIN foliar_fertilizer.m_stock_documents d
       ON d.id = l.document_id
     WHERE i.item_type = 'FG'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
       AND d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED'
     ORDER BY d.document_date DESC, i.item_code NULLS LAST, i.name, i.id, l.id`,
  );

  const seen = new Set<string>();
  const rows: PackingStockProductOption[] = records.map((record) => {
    const {
      id,
      period_date: periodDate,
      code,
      name,
      group,
      unit,
      remark,
      unit_ref: rawUnitRef,
      remaining_quantity: rawRemainingQuantity,
    } = record;

    if (
      typeof id !== "string" ||
      !/^[1-9]\d*$/.test(id) ||
      typeof periodDate !== "string" ||
      !/^\d{4}-\d{2}-01$/.test(periodDate) ||
      !validDate(periodDate) ||
      (code !== null && typeof code !== "string") ||
      typeof name !== "string" ||
      !name.trim() ||
      (group !== null && typeof group !== "string") ||
      (unit !== null && typeof unit !== "string") ||
      typeof remark !== "string"
    ) {
      throw new PackagingError(
        500,
        "ข้อมูลสต็อกสินค้าไม่ถูกต้อง กรุณาตรวจสอบหน้าสต็อกสินค้า",
      );
    }

    const key = `${periodDate}:${id}`;
    if (seen.has(key)) {
      conflict("พบข้อมูลสต็อกสินค้าซ้ำในงวดเดียวกัน กรุณาตรวจสอบหน้าสต็อกสินค้า");
    }
    seen.add(key);

    let unitRef: PackingStockProductOption["unitRef"];
    if (rawUnitRef !== undefined && rawUnitRef !== null) {
      if (
        !isStockProductsUnitReference(rawUnitRef) ||
        rawUnitRef.value !== unit
      ) {
        throw new PackagingError(
          500,
          "ข้อมูลอ้างอิงหน่วยนับในสต็อกไม่ถูกต้อง กรุณาตรวจสอบหน้าสต็อกสินค้า",
        );
      }
      unitRef = rawUnitRef;
    }

    const period = {
      year_be: Number(periodDate.slice(0, 4)) + 543,
      month: Number(periodDate.slice(5, 7)),
    };

    return {
      itemId: id,
      code,
      name,
      group,
      unit,
      ...(unitRef ? { unitRef } : {}),
      remainingQuantity:
        typeof rawRemainingQuantity === "string" ? rawRemainingQuantity : "",
      period,
      periodDate,
      remark,
    };
  });

  return { rows };
}

function versioned<T extends { id: string; updatedAt: string }>(input: { id: string; updatedAt: string }, records: readonly T[]) {
  const old = records.find((row) => row.id === input.id);
  if (input.id && !uuid(input.id)) bad();
  if (input.id && (!old || old.updatedAt !== input.updatedAt)) conflict("เอกสารถูกแก้ไขหรือลบแล้ว กรุณาโหลดประวัติใหม่");
  return old;
}

async function savePackagingReport(client: PoolClient, user: AuthenticatedFactoryUser, command: Record<string, unknown>) {
  const actor = user.id;
  if (command.action === "delete") {
    const { id, updatedAt } = fields(command, ["id", "updatedAt"]);
    if (!uuid(id)) bad();
    const { rows } = await client.query<{ payload: PackagingReport }>(
      "SELECT payload FROM foliar_fertilizer.packaging_reports WHERE id=$1 AND deleted_at IS NULL", [id],
    );
    versioned({ id, updatedAt }, rows.map((row) => row.payload));
    const linked = await client.query("SELECT 1 FROM foliar_fertilizer.packing_summary_reports WHERE report_id=$1", [id]);
    if (linked.rowCount) conflict("รายงานนี้ผูกกับใบแจ้งสั่งแพ็คแล้ว กรุณายกเลิกการผูกก่อนลบ");
    await client.query("UPDATE foliar_fertilizer.packaging_reports SET deleted_at=now(), actor_id=$2 WHERE id=$1", [id, actor]);
    return null;
  }
  const input = parseReport(command.document);
  if (input.id && !uuid(input.id)) bad();
  const { rows } = await client.query<{ payload: PackagingReport }>(
    `SELECT payload FROM foliar_fertilizer.packaging_reports WHERE deleted_at IS NULL
     AND (id=$1 OR (profile_id=$2 AND document_no<>'' AND lower(document_no)=lower($3)))`,
    [input.id || null, input.profileId, input.documentNumber.trim()],
  );
  const records = rows.map((row) => row.payload);
  const old = versioned(input, records);
  if (old && !input.documentNumber.trim()) {
    const linked = await client.query("SELECT 1 FROM foliar_fertilizer.packing_summary_reports WHERE report_id=$1", [old.id]);
    if (linked.rowCount) conflict("กรุณาคงเลขที่รายงานไว้ระหว่างที่มีใบแจ้งสั่งแพ็คอ้างอิง");
  }
  const updatedAt = new Date(Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0)).toISOString();
  let saved: PackagingReport;
  try { saved = saveReport(records, input, crypto.randomUUID(), updatedAt).record; }
  catch (error) { bad(error instanceof Error ? error.message : "บันทึกรายงานไม่สำเร็จ"); }
  if (old && saved.documentNumber !== old.documentNumber) conflict("Document numbers cannot be changed after issuance.");
  if (!old) await consumeNumber(client,user,"packaging_report",{
    reservationId: command.numberReservationId, documentNo: saved.documentNumber,
    date: saved.documentDate, documentId: saved.id,
  });
  await client.query(
    `INSERT INTO foliar_fertilizer.packaging_reports (id,profile_id,document_no,payload,actor_id)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO UPDATE
     SET document_no=EXCLUDED.document_no,payload=EXCLUDED.payload,actor_id=EXCLUDED.actor_id`,
    [saved.id, saved.profileId, saved.documentNumber, JSON.stringify(saved), actor],
  );
  return saved;
}

/** The row stays so its issued number is never reused; the bumped updatedAt rejects stale edits. */
async function deletePackingSummary(client: PoolClient, user: AuthenticatedFactoryUser, command: Record<string, unknown>) {
  const { id, updatedAt } = fields(command, ["id", "updatedAt"]);
  if (!uuid(id)) bad();
  const { rows } = await client.query<{ payload: PackingSummary }>(
    "SELECT payload FROM foliar_fertilizer.packing_summaries WHERE id=$1 AND NOT payload ? 'deletedAt'", [id],
  );
  const old = versioned({ id, updatedAt }, rows.map((row) => row.payload));
  const deletedAt = new Date(Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0)).toISOString();
  await client.query("DELETE FROM foliar_fertilizer.packing_summary_reports WHERE summary_id=$1", [id]);
  await client.query(
    "UPDATE foliar_fertilizer.packing_summaries SET payload=payload || $2::jsonb, actor_id=$3 WHERE id=$1",
    [id, JSON.stringify({ deletedAt, updatedAt: deletedAt }), user.id],
  );
  return null;
}

async function savePackingSummary(client: PoolClient, user: AuthenticatedFactoryUser, command: Record<string, unknown>, input: PackingSummary) {
  const actor = user.id;
  if (input.id && !uuid(input.id)) bad();
  const { rows } = await client.query<{ payload: PackingSummary }>(
    "SELECT payload FROM foliar_fertilizer.packing_summaries WHERE id=$1 OR document_no=$2",
    [input.id || null, input.documentNo],
  );
  const old = versioned(input, rows.map((row) => row.payload));
  if (rows.some(({ payload }) => payload.id !== input.id && payload.documentNo === input.documentNo)) conflict("เลขที่ใบแจ้งสั่งแพ็คซ้ำ");
  const reportRefs = await client.query<Pick<PackingReportOption, "id" | "linkedSummaryId">>(
    `SELECT r.id, ref.summary_id AS "linkedSummaryId" FROM foliar_fertilizer.packaging_reports r
     LEFT JOIN foliar_fertilizer.packing_summary_reports ref ON ref.report_id=r.id
     WHERE r.id=ANY($1::uuid[]) AND r.profile_id='ITECH' AND r.document_no<>'' AND r.deleted_at IS NULL`,
    [input.reportIds],
  );
  if (reportRefs.rowCount !== input.reportIds.length) conflict("มีรายงานที่เลือกถูกลบหรือใช้เป็นเอกสารอ้างอิงไม่ได้");
  if (reportRefs.rows.some((row) => row.linkedSummaryId && row.linkedSummaryId !== input.id)) {
    conflict("รายงานที่เลือกถูกผูกกับใบแจ้งสั่งแพ็คอื่นแล้ว");
  }
  const verifiedItems = await verifyPackingStockReferences(client, input.items, old?.items);
  const updatedAt = new Date(Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0)).toISOString();
  const saved = { ...input, items: verifiedItems, id: old?.id ?? crypto.randomUUID(), createdAt: old?.createdAt ?? updatedAt, updatedAt };
  if (old && saved.documentNo !== old.documentNo) conflict("Document numbers cannot be changed after issuance.");
  if (!old) await consumeNumber(client,user,"packing_summary",{
    reservationId: command.numberReservationId, documentNo: saved.documentNo,
    date: saved.date, documentId: saved.id,
  });
  await client.query(
    `INSERT INTO foliar_fertilizer.packing_summaries (id,document_no,payload,actor_id)
     VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO UPDATE
     SET document_no=EXCLUDED.document_no,payload=EXCLUDED.payload,actor_id=EXCLUDED.actor_id`,
    [saved.id, saved.documentNo, JSON.stringify(saved), actor],
  );
  await client.query("DELETE FROM foliar_fertilizer.packing_summary_reports WHERE summary_id=$1", [saved.id]);
  await client.query(
    "INSERT INTO foliar_fertilizer.packing_summary_reports (summary_id,report_id) SELECT $1, unnest($2::uuid[])",
    [saved.id, saved.reportIds],
  );
  return saved;
}

export async function writePackaging(
  user: AuthenticatedFactoryUser,
  kind: PackagingKind,
  body: unknown,
  connect = () => getFactoryDatabasePool().connect(),
) {
  requireFactoryModule(user, kind);

  const command = obj(body);

  if (command.action !== "save" && command.action !== "delete") {
    bad();
  }

  const client = await connect();
  let broken = false;

  try {
    await client.query("BEGIN");

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock_shared(20261125, 1)",
    );

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261127, 1)",
    );

    const result =
      kind === "packaging_report"
        ? await savePackagingReport(client, user, command)
        : command.action === "delete"
          ? await deletePackingSummary(client, user, command)
          : await savePackingSummary(
              client,
              user,
              command,
              parseSummary(command.document),
            );

    await client.query("COMMIT");

    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }

    throw error;
  } finally {
    client.release(broken);
  }
}