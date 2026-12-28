import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import type { MaterialIssueQueries } from "../material-issues/material-issue-database";
import type { WriteQueries } from "../database/database.ts";
import {
  requireFactoryModule,
  requireFactoryRole,
  type AuthenticatedFactoryUser,
} from "../auth/auth-service.ts";
import {
  documentNumberTypes,
  isOrganicNumberType,
  purchasingNumberKind,
  documentPeriod,
  formatDocumentNumber,
  matchesReservedNumber,
  numberStem,
  parseNumberFormat,
  normalizeNumberPrefix,
  normalizeWarehouseCode,
  selectNextNumber,
  validDocumentDate,
  type DocumentNumberType,
  type NumberReservation,
  type NumberState,
  type NumberPreview,
  type NumberFormat,
  type NumberSettings,
  type YearFormat,
  type SequenceDigits,
} from "../../lib/document-number/contract.ts";

export class DocumentNumberError extends Error {
  readonly status: number;
  constructor(
    status: number,
    message: string,
  ) {
    super(message);
    this.status = status;
  }
}
type Database = Pick<PoolClient, "query">;
type ReservationRow = {
  id: string;
  document_no: string;
  document_date: string;
  expires_at: Date;
  sequence: number;
  prefix: string;
  period_key: string;
  scope_key: string;
  warehouse_code: string;
  active: boolean;
  year_format: YearFormat;
  sequence_digits: SequenceDigits;
  status: "reserved" | "used";
};
export function parseNumberType(value: unknown): DocumentNumberType {
  if (
    typeof value !== "string" ||
    !(documentNumberTypes as readonly string[]).includes(value)
  )
    throw new DocumentNumberError(
      404,
      "ยังไม่เปิดใช้งานระบบเลขเอกสารประเภทนี้",
    );
  return value as DocumentNumberType;
}
function authorizeNumberType(
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
) {
  requireFactoryModule(user, type);
  if (type === "qc_raw_material" || type === "material_issues")
    requireFactoryRole(user, "factory_admin");
}
function dateValue(value: unknown): string {
  if (typeof value !== "string" || !validDocumentDate(value))
    throw new DocumentNumberError(400, "กรุณาเลือกวันที่เอกสารให้ถูกต้อง");
  return value;
}
function prefixValue(value: unknown): string {
  const prefix = normalizeNumberPrefix(value);
  if (!prefix)
    throw new DocumentNumberError(
      400,
      "Prefix ใช้ A-Z, 0-9, /, _ และ - ได้ไม่เกิน 20 ตัวอักษร",
    );
  return prefix;
}
function toReservation(row: ReservationRow): NumberReservation {
  return {
    id: row.id,
    documentNo: row.document_no,
    documentDate: row.document_date,
    expiresAt: row.expires_at.toISOString(),
    warehouseCode: row.warehouse_code || "",
  };
}
// Match each persistence service lock so a reservation and document save cannot race.
async function lockType(
  client: Database,
  type: DocumentNumberType,
  date: string,
) {
  if (
    purchasingNumberKind(type) ||
    type === "production_reports" ||
    type === "product_production_orders_v1" ||
    type === "production_receipts_v1"
  ) {
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    return;
  }

  await client.query(
    "SELECT pg_catalog.pg_advisory_xact_lock_shared(20261125, 1)",
  );

  if (type === "packaging_report" || type === "packing_summary") {
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261127, 1)");
  } else if (type === "raw_material_receiving") {
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261127, pg_catalog.hashtext($1))",
      [date.slice(0, 7)],
    );
  } else if (isOrganicNumberType(type)) {
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261126, hashtext($1))",
      [type],
    );
  } else {
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
      [type],
    );
  }
}
async function storedSettings(
  client: Database,
  type: DocumentNumberType,
): Promise<NumberSettings> {
  const {
    rows: [row],
  } = await client.query<{
    prefix: string;
    year_format: YearFormat;
    sequence_digits: SequenceDigits;
    use_warehouse_code: boolean;
  }>(
    "SELECT prefix,year_format,sequence_digits,use_warehouse_code FROM foliar_fertilizer.document_number_settings WHERE document_type=$1",
    [type],
  );
  if (!row) throw new DocumentNumberError(503, "ยังไม่ได้ตั้งค่าระบบเลขเอกสาร");
  return {
    prefix: row.prefix,
    yearFormat: row.year_format,
    sequenceDigits: row.sequence_digits,
    useWarehouseCode: row.use_warehouse_code,
  };
}
type FormatInput = {
  yearFormat?: unknown;
  sequenceDigits?: unknown;
  useWarehouseCode?: unknown;
  warehouseCode?: unknown;
};
function requestedFormat(
  input: FormatInput | undefined,
  fallback: NumberFormat,
): NumberFormat {
  const result = parseNumberFormat(
    input?.yearFormat === undefined ? fallback.yearFormat : input.yearFormat,
    input?.sequenceDigits === undefined
      ? fallback.sequenceDigits
      : input.sequenceDigits,
  );
  if (!result)
    throw new DocumentNumberError(
      400,
      "รูปแบบปีหรือจำนวนหลักเลขเอกสารไม่ถูกต้อง",
    );
  return result;
}
function warehouseEnabled(
  input: FormatInput | undefined,
  fallback: NumberSettings,
): boolean {
  const value = input?.useWarehouseCode ?? fallback.useWarehouseCode;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new DocumentNumberError(400, "การตั้งค่ารหัสคลังไม่ถูกต้อง");
}
async function listWarehouses(client: Database) {
  const { rows } = await client.query<{
    code: string;
    name: string;
  }>(`SELECT upper(code) AS code,payload->>'name' AS name FROM foliar_fertilizer.settings_masters
    WHERE kind='warehouses' AND payload->'active'='true'::jsonb AND upper(code) ~ '^[A-Z0-9_-]{1,30}$' AND code ~ '[A-Za-z0-9_]' AND btrim(coalesce(payload->>'name',''))<>'' ORDER BY code`);
  return rows;
}
function numberFormatWithWarehouse(
  warehouses: NumberState["warehouses"],
  input: FormatInput | undefined,
  settings: NumberSettings,
): NumberFormat {
  const format = requestedFormat(input, settings);
  if (!warehouseEnabled(input, settings)) return format;
  const code = normalizeWarehouseCode(input?.warehouseCode);
  if (!code || !warehouses.some((row) => row.code === code))
    throw new DocumentNumberError(400, "กรุณาเลือกคลังสินค้าที่เปิดใช้งาน");
  return { ...format, warehouseCode: code };
}
async function activeReservations(
  client: Database,
  type: DocumentNumberType,
  userId: string,
) {
  const { rows } = await client.query<ReservationRow>(
    `SELECT id,document_no,document_date::text,expires_at,warehouse_code FROM foliar_fertilizer.document_number_reservations
    WHERE document_type=$1 AND reserved_by=$2 AND status='reserved' AND expires_at>clock_timestamp() ORDER BY expires_at,document_no`,
    [type, userId],
  );
  return rows.map(toReservation);
}
// Include archived/deleted documents so their numbers cannot be reissued.
async function nextNumber(
  client: Database,
  type: DocumentNumberType,
  date: string,
  prefix: string,
  format: NumberFormat,
): Promise<NumberPreview> {
  const period = documentPeriod(date);
  const {
    rows: [counter],
  } = await client.query<{ last_seq: number }>(
    "SELECT last_seq FROM foliar_fertilizer.document_number_counters WHERE document_type=$1 AND period_key=$2 AND scope_key=''",
    [type, period],
  );
  const stem = numberStem(prefix, date, format);
  const kind = purchasingNumberKind(type);
  const { rows: existing } =
    type === "qc_raw_material"
      ? await client.query<{ number: string }>(
          `SELECT upper(btrim(document_number)) AS number FROM foliar_fertilizer.m_qc_receiving_sheet
        WHERE left(upper(btrim(document_number)),length($1))=$1
        UNION ALL SELECT upper(btrim(document_number)) AS number FROM foliar_fertilizer.m_qc_raw_material
        WHERE left(upper(btrim(document_number)),length($1))=$1`,
          [stem],
        )
      : kind
        ? await client.query<{ number: string }>(
            `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.purchasing_documents
        WHERE kind=$1 AND left(upper(btrim(document_no)),length($2))=$2`,
            [kind, stem],
          )
        : type === "material_issues"
          ? await client.query<{ number: string }>(
              `SELECT upper(btrim(document_number)) AS number FROM foliar_fertilizer.m_material_issues
        WHERE left(upper(btrim(document_number)),length($1))=$1`,
              [stem],
            )
          : isOrganicNumberType(type)
            ? await client.query<{ number: string }>(
                `SELECT upper(btrim(payload->>'doc_no')) AS number FROM foliar_fertilizer.organic_documents
        WHERE kind=$1 AND left(upper(btrim(payload->>'doc_no')),length($2))=$2`,
                [type, stem],
              )
            : type === "production_reports"
              ? await client.query<{ number: string }>(
                  `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.production_v1_documents
        WHERE kind='report' AND left(upper(btrim(document_no)),length($1))=$1`,
                  [stem],
                )
              : type === "production_receipts_v1"
                ? await client.query<{ number: string }>(
                    `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.production_v1_documents
        WHERE kind='receipt' AND left(upper(btrim(document_no)),length($1))=$1`,
                    [stem],
                  )
                : type === "product_production_orders_v1"
                  ? await client.query<{ number: string }>(
                      `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.production_v1_documents
        WHERE kind='order' AND left(upper(btrim(document_no)),length($1))=$1`,
                      [stem],
                    )
                  : type === "raw_material_receiving"
                    ? await client.query<{ number: string }>(
                        `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.warehouse_receipts
        WHERE left(upper(btrim(document_no)),length($1))=$1`,
                        [stem],
                      )
                    : type === "material_requisitions"
                      ? await client.query<{ number: string }>(
                          `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.warehouse_requisitions
        WHERE left(upper(btrim(document_no)),length($1))=$1`,
                          [stem],
                        )
                      : type === "fertilizer_powder_mixing"
                        ? await client.query<{ number: string }>(
                            `SELECT upper(btrim(document_number)) AS number FROM foliar_fertilizer.m_fertilizer_powder_mixing
        WHERE left(upper(btrim(document_number)),length($1))=$1`,
                            [stem],
                          )
                        : type === "production_quality"
                          ? await client.query<{ number: string }>(
                              `SELECT upper(btrim(document_number)) AS number FROM foliar_fertilizer.m_production_quality
        WHERE left(upper(btrim(document_number)),length($1))=$1`,
                              [stem],
                            )
                          : type === "packaging_report"
                            ? await client.query<{ number: string }>(
                                `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.packaging_reports
        WHERE left(upper(btrim(document_no)),length($1))=$1`,
                                [stem],
                              )
                            : type === "finished_goods_orders"
                              ? await client.query<{ number: string }>(
                                  `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.finished_goods_orders
        WHERE left(upper(btrim(document_no)),length($1))=$1`,
                                  [stem],
                                )
                              : type === "finished_goods_movements"
                                ? await client.query<{ number: string }>(
                                    `SELECT document_no AS number FROM foliar_fertilizer.finished_goods_movement_reports
        WHERE left(document_no,length($1))=$1`,
                                    [stem],
                                  )
                              : type === "packing_summary"
                                ? await client.query<{ number: string }>(
                                    `SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.packing_summaries
        WHERE left(upper(btrim(document_no)),length($1))=$1`,
                                    [stem],
                                  )
                                : type === "material_receiving_inspection"
                                  ? await client.query<{ number: string }>(
                                      `SELECT upper(btrim(payload->>'document_no')) AS number FROM foliar_fertilizer.qc_documents
        WHERE kind=$1 AND left(upper(btrim(payload->>'document_no')),length($2))=$2`,
                                      [type, stem],
                                    )
                                : await client.query<{ number: string }>(
                                    `SELECT upper(btrim(payload->>'doc_no')) AS number FROM foliar_fertilizer.qc_documents
        WHERE kind=$1 AND left(upper(btrim(payload->>'doc_no')),length($2))=$2`,
                                    [type, stem],
                                  );
  const { rows: reservations } = await client.query<ReservationRow>(
    `SELECT id,document_no,sequence,prefix,period_key,scope_key,warehouse_code,year_format,sequence_digits,status,expires_at>clock_timestamp() AS active
    FROM foliar_fertilizer.document_number_reservations WHERE document_type=$1 AND (period_key=$2 OR left(document_no,length($3))=$3)`,
    [type, period, stem],
  );
  const legacyReservations =
    type === "product_production_orders_v1"
      ? (
          await client.query<{ document_no: string }>(
            `SELECT doc_no AS document_no FROM foliar_fertilizer.production_order_doc_no_reservations WHERE status='reserved' AND expires_at>clock_timestamp()`,
          )
        ).rows.map((row) => row.document_no)
      : type === "raw_material_receiving"
        ? (
            await client.query<{ document_no: string }>(
              `SELECT document_no FROM foliar_fertilizer.warehouse_receipts WHERE payload IS NULL AND expires_at>clock_timestamp()`,
            )
          ).rows.map((row) => row.document_no)
        : [];
  // Legacy allocations share the monthly sequence, even when the prefix changes.
  // INB has a UNIQUE(period, sequence) constraint on its receipt table.
  const legacySequences =
    type === "raw_material_receiving"
      ? (
          await client.query<{ sequence: number }>(
            "SELECT sequence FROM foliar_fertilizer.warehouse_receipts WHERE period=$1",
            [date.slice(0, 7)],
          )
        ).rows.map((row) => row.sequence)
      : [];
  const legacySequenceSet = new Set(legacySequences);
  const inboundHighWater = legacySequences.reduce(
    (max, sequence) => Math.max(max, sequence),
    0,
  );
  const prdHighWater =
    type === "product_production_orders_v1"
      ? ((
          await client.query<{ last_seq: number }>(
            `SELECT greatest(
        coalesce((SELECT max(last_seq) FROM foliar_fertilizer.production_order_doc_no_counters WHERE prefix='PRD' AND yy=$1 AND mm=$2),0),
        coalesce((SELECT max(seq) FROM foliar_fertilizer.production_order_doc_no_reservations WHERE prefix='PRD' AND yy=$1 AND mm=$2),0)
      )::integer AS last_seq`,
            [date.slice(2, 4), date.slice(5, 7)],
          )
        ).rows[0]?.last_seq ?? 0)
      : 0;
  const expired = reservations.filter(
    (row) =>
      row.status === "reserved" &&
      !row.active &&
      !legacySequenceSet.has(row.sequence) &&
      row.sequence > prdHighWater &&
      row.prefix === prefix &&
      row.period_key === period &&
      row.scope_key === "" &&
      row.warehouse_code === (format.warehouseCode ?? "") &&
      row.year_format === format.yearFormat &&
      row.sequence_digits === format.sequenceDigits &&
      row.document_no ===
        formatDocumentNumber(prefix, date, row.sequence, format),
  );
  const expiredIds = new Set(expired.map((row) => row.id));
  const occupied = [
    ...existing.map((row) => row.number),
    ...reservations
      .filter((row) => !expiredIds.has(row.id))
      .map((row) => row.document_no),
    ...legacyReservations,
  ];
  const unavailable = reservations.map((row) => row.document_no);
  return selectNextNumber(
    prefix,
    date,
    Math.max(counter?.last_seq ?? 0, inboundHighWater, prdHighWater),
    occupied,
    expired.map((row) => row.sequence),
    unavailable,
    format,
  );
}
export async function readNumberState(
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  dateInput?: string,
  prefixInput?: string,
  database: Database = getFactoryDatabasePool(),
  formatInput?: FormatInput,
): Promise<NumberState> {
  authorizeNumberType(user, type);
  const settings = await storedSettings(database, type);
  const warehouses = await listWarehouses(database);
  const preview = dateInput
    ? await nextNumber(
        database,
        type,
        dateValue(dateInput),
        prefixInput === undefined ? settings.prefix : prefixValue(prefixInput),
        numberFormatWithWarehouse(warehouses, formatInput, settings),
      )
    : null;
  return {
    settings,
    warehouses,
    reservations: await activeReservations(database, type, user.id),
    canSaveSettings: user.roles.includes("factory_admin"),
    preview,
  };
}
// Allocation is private so only the existing server-side PR copy command can
// omit the expected preview. The HTTP reservation always checks it.
async function allocateNumber(
  client: Database,
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  date: string,
  prefix: string,
  format: NumberFormat,
  candidate: NumberPreview,
): Promise<NumberReservation> {
  const period = documentPeriod(date);
  await client.query(
    `INSERT INTO foliar_fertilizer.document_number_counters(document_type,period_key,scope_key,last_seq) VALUES($1,$2,'',$3)
    ON CONFLICT(document_type,period_key,scope_key) DO UPDATE SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq)`,
    [type, period, candidate.sequence],
  );
  const {
    rows: [row],
  } = await client.query<ReservationRow>(
    `INSERT INTO foliar_fertilizer.document_number_reservations(id,document_type,period_key,scope_key,prefix,document_no,document_date,sequence,reserved_by,reserved_at,expires_at,year_format,sequence_digits,warehouse_code)
    VALUES($1,$2,$3,'',$4,$5,$6,$7,$8,clock_timestamp(),clock_timestamp()+interval '10 minutes',$9,$10,$11)
    ON CONFLICT(document_type,document_no) DO UPDATE SET id=EXCLUDED.id,document_date=EXCLUDED.document_date,reserved_by=EXCLUDED.reserved_by,reserved_at=EXCLUDED.reserved_at,expires_at=EXCLUDED.expires_at
    WHERE document_number_reservations.status='reserved' AND document_number_reservations.expires_at<=clock_timestamp()
      AND document_number_reservations.period_key=EXCLUDED.period_key AND document_number_reservations.scope_key=EXCLUDED.scope_key
      AND document_number_reservations.prefix=EXCLUDED.prefix AND document_number_reservations.sequence=EXCLUDED.sequence
      AND document_number_reservations.warehouse_code=EXCLUDED.warehouse_code
      AND document_number_reservations.year_format=EXCLUDED.year_format AND document_number_reservations.sequence_digits=EXCLUDED.sequence_digits
    RETURNING id,document_no,document_date::text,expires_at,warehouse_code`,
    [
      randomUUID(),
      type,
      period,
      prefix,
      candidate.documentNo,
      date,
      candidate.sequence,
      user.id,
      format.yearFormat,
      format.sequenceDigits,
      format.warehouseCode ?? "",
    ],
  );
  if (!row)
    throw new DocumentNumberError(409, "เลขนี้ถูกจองแล้ว กรุณาสร้างใหม่");
  return toReservation(row);
}
// Purchasing already holds its transaction lock; copy preserves its immediate
// draft-creation workflow without opening another transaction or bypassing numbering.
export async function reserveNumberForPRCopy(
  client: Database,
  user: AuthenticatedFactoryUser,
  dateInput: string,
  warehouseCode: string,
): Promise<NumberReservation> {
  requireFactoryModule(user, "pr");
  const date = dateValue(dateInput),
    settings = await storedSettings(client, "pr");
  const prefix = prefixValue(settings.prefix);
  // Old PR drafts may legitimately have no warehouse. For a copy of such a draft,
  // omit the warehouse segment rather than guessing a warehouse or blocking the copy.
  const format = numberFormatWithWarehouse(
    await listWarehouses(client),
    {
      warehouseCode,
      useWarehouseCode: settings.useWarehouseCode && Boolean(warehouseCode),
    },
    settings,
  );
  const candidate = await nextNumber(client, "pr", date, prefix, format);
  return allocateNumber(client, user, "pr", date, prefix, format, candidate);
}
export async function reserveNumber(
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  input: { date: unknown; prefix: unknown; expected: unknown } & FormatInput,
  connect = () => getFactoryDatabasePool().connect(),
): Promise<NumberReservation> {
  authorizeNumberType(user, type);
  const date = dateValue(input.date),
    prefix = prefixValue(input.prefix);
  const client = await connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    await lockType(client, type, date);
    const format = numberFormatWithWarehouse(
      await listWarehouses(client),
      input,
      await storedSettings(client, type),
    );
    const candidate = await nextNumber(client, type, date, prefix, format);
    if (input.expected !== candidate.documentNo)
      throw new DocumentNumberError(
        409,
        "เลขตัวอย่างเปลี่ยนแล้ว กรุณาโหลดเลขล่าสุดและยืนยันใหม่",
      );
    const reservation = await allocateNumber(
      client,
      user,
      type,
      date,
      prefix,
      format,
      candidate,
    );
    await client.query("COMMIT");
    return reservation;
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
export async function saveNumberSettings(
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  value: unknown,
  database: Database = getFactoryDatabasePool(),
  formatInput?: FormatInput,
) {
  authorizeNumberType(user, type);
  requireFactoryRole(user, "factory_admin");
  const prefix = prefixValue(value);
  const settings = await storedSettings(database, type);
  const format = requestedFormat(formatInput, settings);
  const useWarehouseCode = warehouseEnabled(formatInput, settings);
  const result = await database.query(
    "UPDATE foliar_fertilizer.document_number_settings SET prefix=$2,updated_by=$3,updated_at=clock_timestamp(),year_format=$4,sequence_digits=$5,use_warehouse_code=$6 WHERE document_type=$1",
    [
      type,
      prefix,
      user.id,
      format.yearFormat,
      format.sequenceDigits,
      useWarehouseCode,
    ],
  );
  if (!result.rowCount)
    throw new DocumentNumberError(503, "ยังไม่ได้ตั้งค่าระบบเลขเอกสาร");
  return { prefix, ...format, useWarehouseCode };
}
// Caller must hold lockType and execute inside the same transaction as the document write.
type ConsumptionInput = {
  reservationId: unknown;
  documentNo: unknown;
  date: unknown;
  documentId: string;
  warehouseCode?: string;
};
type ConsumptionQuery = (
  sql: string,
  values: string[],
) => Promise<Record<string, unknown>[]>;
export async function consumeNumber(
  client: Database,
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  input: ConsumptionInput,
): Promise<number> {
  return consumeNumberRows(
    (sql, values) => client.query(sql, values).then((result) => result.rows),
    user,
    type,
    input,
  );
}
// Database repositories use row-array queries instead of pg QueryResult; keep
// reservation consumption on their existing transaction and numbering lock.
export async function consumeWriteNumber(
  tx: WriteQueries,
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  input: ConsumptionInput,
) {
  authorizeNumberType(user, type);
  const date = dateValue(input.date);
  if (
    purchasingNumberKind(type) ||
    type === "production_reports" ||
    type === "product_production_orders_v1" ||
    type === "production_receipts_v1"
  )
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
  else if (type === "packaging_report" || type === "packing_summary")
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock(20261127, 1)");
  else if (type === "raw_material_receiving")
    await tx.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261127, pg_catalog.hashtext($1))",
      [date.slice(0, 7)],
    );
  else if (isOrganicNumberType(type))
    await tx.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261126, hashtext($1))",
      [type],
    );
  else
    await tx.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
      [type],
    );
  await consumeNumberRows(
    (sql, values) => tx.query(sql, values),
    user,
    type,
    input,
  );
}
// Use the existing QC paper transaction, including its verified application role.
export async function consumePaperNumber(
  tx: WriteQueries,
  user: AuthenticatedFactoryUser,
  input: ConsumptionInput,
) {
  authorizeNumberType(user, "qc_raw_material");
  await tx.query(
    "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
    ["qc_raw_material"],
  );
  await consumeNumberRows(
    (sql, values) => tx.query(sql, values),
    user,
    "qc_raw_material",
    input,
  );
}
export async function consumeMaterialIssueNumber(
  tx: MaterialIssueQueries,
  user: AuthenticatedFactoryUser,
  input: ConsumptionInput,
) {
  authorizeNumberType(user, "material_issues");
  await tx.query(
    "SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext($1))",
    ["material_issues"],
  );
  await consumeNumberRows(
    (sql, values) => tx.query(sql, values).then((result) => result.rows),
    user,
    "material_issues",
    input,
  );
}
async function consumeNumberRows(
  query: ConsumptionQuery,
  user: AuthenticatedFactoryUser,
  type: DocumentNumberType,
  input: ConsumptionInput,
) {
  authorizeNumberType(user, type);
  if (
    typeof input.reservationId !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
      input.reservationId,
    ) ||
    typeof input.documentNo !== "string"
  )
    throw new DocumentNumberError(409, "กรุณาจองเลขเอกสารก่อนบันทึก");
  const date = dateValue(input.date);
  const [reservationRow] = await query(
    `SELECT id,document_no,document_date::text,prefix,sequence,expires_at,status,year_format,sequence_digits,warehouse_code FROM foliar_fertilizer.document_number_reservations
    WHERE id=$1 AND document_type=$2 AND reserved_by=$3 AND document_no=$4 AND document_date=$5 AND status='reserved' AND expires_at>clock_timestamp() FOR UPDATE`,
    [input.reservationId, type, user.id, input.documentNo, date],
  );
  const reservation = reservationRow as ReservationRow | undefined;
  if (
    !reservation ||
    !matchesReservedNumber(
      input.documentNo,
      reservation.prefix,
      date,
      reservation.sequence,
      {
        yearFormat: reservation.year_format,
        sequenceDigits: reservation.sequence_digits,
        warehouseCode: reservation.warehouse_code,
      },
    )
  )
    throw new DocumentNumberError(
      409,
      "เลขเอกสารไม่ได้จองด้วยบัญชีนี้หรือหมดอายุ กรุณาจองใหม่",
    );
  const kind = purchasingNumberKind(type);
  if (
    kind &&
    reservation.warehouse_code &&
    reservation.warehouse_code !== input.warehouseCode
  )
    throw new DocumentNumberError(
      409,
      "คลังสินค้าไม่ตรงกับเลขที่จอง กรุณาจองเลขใหม่",
    );
  const collision =
    type === "qc_raw_material"
      ? await query(
          "SELECT 1 FROM foliar_fertilizer.m_qc_receiving_sheet WHERE upper(btrim(document_number))=$1 UNION ALL SELECT 1 FROM foliar_fertilizer.m_qc_raw_material WHERE upper(btrim(document_number))=$1 LIMIT 1",
          [input.documentNo],
        )
      : kind
        ? await query(
            "SELECT 1 FROM foliar_fertilizer.purchasing_documents WHERE kind=$1 AND upper(btrim(document_no))=$2 LIMIT 1",
            [kind, input.documentNo],
          )
        : type === "material_issues"
          ? await query(
              "SELECT 1 FROM foliar_fertilizer.m_material_issues WHERE upper(btrim(document_number))=$1 LIMIT 1",
              [input.documentNo],
            )
          : isOrganicNumberType(type)
            ? await query(
                "SELECT 1 FROM foliar_fertilizer.organic_documents WHERE kind=$1 AND upper(btrim(payload->>'doc_no'))=$2 LIMIT 1",
                [type, input.documentNo],
              )
            : type === "production_reports"
              ? await query(
                  "SELECT 1 FROM foliar_fertilizer.production_v1_documents WHERE kind='report' AND upper(btrim(document_no))=$1 LIMIT 1",
                  [input.documentNo],
                )
              : type === "production_receipts_v1"
                ? await query(
                    "SELECT 1 FROM foliar_fertilizer.production_v1_documents WHERE kind='receipt' AND upper(btrim(document_no))=$1 LIMIT 1",
                    [input.documentNo],
                  )
                : type === "product_production_orders_v1"
                  ? await query(
                      "SELECT 1 FROM foliar_fertilizer.production_v1_documents WHERE kind='order' AND upper(btrim(document_no))=$1 LIMIT 1",
                      [input.documentNo],
                    )
                  : type === "raw_material_receiving"
                    ? await query(
                        "SELECT 1 FROM foliar_fertilizer.warehouse_receipts WHERE upper(btrim(document_no))=$1 LIMIT 1",
                        [input.documentNo],
                      )
                    : type === "material_requisitions"
                      ? await query(
                          "SELECT 1 FROM foliar_fertilizer.warehouse_requisitions WHERE upper(btrim(document_no))=$1 LIMIT 1",
                          [input.documentNo],
                        )
                      : type === "fertilizer_powder_mixing"
                        ? await query(
                            "SELECT 1 FROM foliar_fertilizer.m_fertilizer_powder_mixing WHERE upper(btrim(document_number))=$1 LIMIT 1",
                            [input.documentNo],
                          )
                        : type === "production_quality"
                          ? await query(
                              "SELECT 1 FROM foliar_fertilizer.m_production_quality WHERE upper(btrim(document_number))=$1 LIMIT 1",
                              [input.documentNo],
                            )
                          : type === "packaging_report"
                            ? await query(
                                "SELECT 1 FROM foliar_fertilizer.packaging_reports WHERE upper(btrim(document_no))=$1 LIMIT 1",
                                [input.documentNo],
                              )
                            : type === "finished_goods_orders"
                              ? await query(
                                  "SELECT 1 FROM foliar_fertilizer.finished_goods_orders WHERE upper(btrim(document_no))=$1 LIMIT 1",
                                  [input.documentNo],
                                )
                              : type === "finished_goods_movements"
                                ? await query(
                                    "SELECT 1 FROM foliar_fertilizer.finished_goods_movement_reports WHERE document_no=$1 LIMIT 1",
                                    [input.documentNo],
                                  )
                              : type === "packing_summary"
                                ? await query(
                                    "SELECT 1 FROM foliar_fertilizer.packing_summaries WHERE upper(btrim(document_no))=$1 LIMIT 1",
                                    [input.documentNo],
                                  )
                                : type === "material_receiving_inspection"
                                  ? await query(
                                      "SELECT 1 FROM foliar_fertilizer.qc_documents WHERE kind=$1 AND upper(btrim(payload->>'document_no'))=$2 LIMIT 1",
                                      [type, input.documentNo],
                                    )
                                : await query(
                                    "SELECT 1 FROM foliar_fertilizer.qc_documents WHERE kind=$1 AND upper(btrim(payload->>'doc_no'))=$2 LIMIT 1",
                                    [type, input.documentNo],
                                  );
  if (collision.length)
    throw new DocumentNumberError(409, "เลขเอกสารนี้ถูกใช้แล้ว");
  const updated = await query(
    "UPDATE foliar_fertilizer.document_number_reservations SET status='used',used_at=clock_timestamp(),used_document_id=$2 WHERE id=$1 AND status='reserved' AND expires_at>clock_timestamp() RETURNING id",
    [input.reservationId, input.documentId],
  );
  if (!updated.length)
    throw new DocumentNumberError(409, "เลขเอกสารหมดอายุ กรุณาจองใหม่");
  return reservation.sequence;
}
