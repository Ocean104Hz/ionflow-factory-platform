import "server-only";
import type { PoolClient } from "pg";
import {
  consumeNumber,
  DocumentNumberError,
} from "./document-number/service.ts";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import {
  requireFactoryModule,
  type AuthenticatedFactoryUser,
} from "./auth/auth-service.ts";
import {
  WIP_ADDITIONAL_ISSUE_FIELDS,
  WIP_LEGACY_MASTER_ITEMS,
  WIP_PREVIOUS_MASTER_ITEMS,
  blankWipSheet,
  calculateWipClosingBalance,
  isValidWipQuantity,
  readWipDocumentMasterItems,
  readWipRegistryMasterItems,
  saveWipSheet,
  validateWipSheet,
  type WipReceivingIssuingRow,
  type WipReceivingIssuingSheet,
  type WipRegisteredMasterItem,
  type WipSheetLayout,
} from "../features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import {
  blankOrganicRawMaterialSheet,
  saveOrganicRawMaterialSheet,
  validateOrganicRawMaterialSheet,
} from "../features/organic_raw_material_receiving/organic_raw_material_receiving_domain.ts";
import {
  blankOrganicExtractionSheet,
  saveOrganicExtractionSheet,
  validateOrganicExtractionSheet,
} from "../features/organic_extraction_temperature/organic_extraction_temperature_domain.ts";
import {
  blankOrganicExtractionMaterialLedgerSheet,
  saveOrganicExtractionMaterialLedgerSheet,
  validateOrganicExtractionMaterialLedgerSheet,
} from "../features/organic_extraction_material_ledger/organic_extraction_material_ledger_domain.ts";
import {
  EFFERVESCENT_MATERIAL_QUANTITY_FIELDS,
  type EffervescentMaterialLedgerSheet,
} from "../features/effervescent_material_ledger/effervescent_material_ledger_domain.ts";
import { createBlankEffervescentMaterialLedgerSheet } from "../features/effervescent_material_ledger/effervescent_material_ledger_domain.ts";
import { validDay } from "../features/purchase-orders/po-domain.ts";
import type { ReadOnlyQueries, WriteQueries } from "./database/database.ts";
import {
  calculateWipRunningBalance,
  ensureWipStockOpening,
  readWipStockDailyMovements,
  readWipStockDocumentOpeningProjection,
  readWipStockDatabaseOpening,
  syncWipStockMovements,
  type WipStockDatabaseOpening,
  type WipStockDailyMovement,
} from "./stock/wip-stock-service.ts";
import { WipRegistryError } from "./stock/wip-stock-registry.ts";

export class OrganicDocumentError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type SheetIdentity = {
  id: string;
  created_at: string;
  updated_at: string;
  doc_no?: string;
};
type SaveSheet<T> = (
  records: T[],
  draft: T,
  id: string,
  savedAt: string,
) => { saved: T };

function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new OrganicDocumentError(400, "โครงสร้างเอกสารไม่ถูกต้อง");
  }
  return input as Record<string, unknown>;
}

function parseFields(template: unknown, input: unknown): unknown {
  if (Array.isArray(template)) {
    if (Array.isArray(input) && input.length === template.length)
      return template.map((item, index) => parseFields(item, input[index]));
  } else if (template !== null && typeof template === "object") {
    const data = object(input);
    return Object.fromEntries(
      Object.entries(template).map(([key, value]) => [
        key,
        parseFields(value, data[key]),
      ]),
    );
  } else if (
    typeof template === "string" &&
    typeof input === "string" &&
    input.length <= 2000
  ) {
    return input;
  } else if (
    typeof template === "number" &&
    typeof input === "number" &&
    Number.isSafeInteger(input)
  ) {
    return input;
  }
  throw new OrganicDocumentError(
    400,
    "ช่องข้อมูลหรือตารางในเอกสารไม่ตรงกับแบบฟอร์ม",
  );
}

function defineSheet<T extends SheetIdentity>(
  blank: () => T,
  validate: (draft: T) => Record<string, string>,
  save: SaveSheet<T>,
) {
  return {
    parse(input: unknown): T {
      return parseFields(blank(), input) as T;
    },
    save(
      records: SheetIdentity[],
      draft: SheetIdentity,
      id: string,
      savedAt: string,
    ): T {
      const errors = Object.values(validate(draft as T));
      if (errors.length) throw new OrganicDocumentError(400, errors[0]);
      try {
        return save(records as T[], draft as T, id, savedAt).saved;
      } catch (error) {
        throw new OrganicDocumentError(
          409,
          error instanceof Error ? error.message : "ไม่สามารถบันทึกเอกสารได้",
        );
      }
    },
  };
}

const blankEffervescent = () =>
  createBlankEffervescentMaterialLedgerSheet("template");
function validateEffervescent(
  draft: EffervescentMaterialLedgerSheet,
): Record<string, string> {
  if (!validDay(draft.record_date))
    return { date: "กรุณาระบุวันที่บันทึกให้ถูกต้อง" };
  const { rows } = blankEffervescent();
  for (const [index, row] of draft.rows.entries()) {
    const fixed = rows[index];
    if (
      row.no !== fixed.no ||
      row.code !== fixed.code ||
      row.material_name !== fixed.material_name ||
      row.unit !== fixed.unit
    ) {
      return { rows: "รายการวัตถุดิบไม่ตรงกับแบบฟอร์มเม็ดฟู่" };
    }
    for (const field of EFFERVESCENT_MATERIAL_QUANTITY_FIELDS) {
      const value = row[field].trim();
      const number = Number(value);
      if (
        value &&
        (!/^-?\d+(?:\.\d+)?$/.test(value) ||
          !Number.isFinite(number) ||
          (number < 0 && field !== "adjustment"))
      ) {
        return {
          quantity: `ตรวจสอบยอดวัตถุดิบแถวที่ ${row.no} ช่องปรับค่าใช้จำนวนติดลบได้`,
        };
      }
    }
  }
  return {};
}

/** Preserve optional WIP movement fields without changing other document kinds.
 * Historical documents may omit the fields entirely. Never assign their
 * undifferentiated transferred_out amount to a destination.
 */
function parseWipAdditionalIssues(
  parsed: WipReceivingIssuingSheet,
  sourceRows: unknown,
): WipReceivingIssuingSheet {
  if (!Array.isArray(sourceRows) || sourceRows.length !== parsed.rows.length) {
    throw new OrganicDocumentError(400, "รายการ WIP ไม่ตรงกับแบบฟอร์ม");
  }
  return {
    ...parsed,
    rows: parsed.rows.map((row, index) => {
      const source = object(sourceRows[index]);
      const result: WipReceivingIssuingRow = { ...row };
      for (const field of WIP_ADDITIONAL_ISSUE_FIELDS) {
        if (!Object.hasOwn(source, field)) continue;
        const value = source[field];
        if (
          typeof value !== "string" ||
          value.length > 2000 ||
          !isValidWipQuantity(value)
        ) {
          throw new OrganicDocumentError(
            400,
            `จำนวนรับ-จ่าย WIP แถวที่ ${index + 1} ช่อง ${field} ไม่ถูกต้อง`,
          );
        }
        result[field] = value;
      }
      return result;
    }),
  };
}

/** Protect stored transfer history and reject edits from older clients that
 * silently omit a previously entered detailed movement. Explicitly supplied
 * blank amounts remain valid edits and are reconciled by the ledger sync.
 */
function assertWipSaveMovementIntegrity(
  draft: WipReceivingIssuingSheet,
  previous?: WipReceivingIssuingSheet,
): void {
  if (!previous) {
    if (
      !draft.id &&
      draft.rows.some((row) => /[1-9]/.test(row.transferred_out))
    ) {
      throw new OrganicDocumentError(
        400,
        "เอกสารใหม่กรุณาระบุยอดโอนตามปลายทาง",
      );
    }
    return;
  }

  const previousById = new Map(previous.rows.map((row) => [row.item_id, row]));
  for (const row of draft.rows) {
    const stored = previousById.get(row.item_id);
    if (!stored) continue; // The domain rejects changes to the original layout.
    if (row.transferred_out.trim() !== stored.transferred_out.trim()) {
      throw new OrganicDocumentError(
        409,
        "ไม่สามารถแก้ไขยอดโอนเดิมที่ไม่ระบุปลายทางได้",
      );
    }
    for (const field of WIP_ADDITIONAL_ISSUE_FIELDS) {
      if (stored[field]?.trim() && !Object.hasOwn(row, field)) {
        throw new OrganicDocumentError(
          409,
          "ข้อมูลรับ-จ่าย WIP ไม่ครบ กรุณาโหลดเอกสารใหม่ก่อนบันทึก",
        );
      }
    }
  }
}

/** Parse the frozen registry metadata separately from the fixed legacy template.
 * This is only structural validation. New document identities are checked
 * against the authoritative stock registry under the transaction lock below.
 */
function parseWipSheet(input: unknown): WipReceivingIssuingSheet {
  const source = object(input);
  // Older documents predate generated document numbers. Do not reject their
  // edit/delete simply because doc_no is absent.
  const data = Object.hasOwn(source, "doc_no")
    ? source
    : { ...source, doc_no: "" };

  if (Object.hasOwn(data, "master_items")) {
    let masterItems: WipRegisteredMasterItem[];
    try {
      masterItems = readWipDocumentMasterItems(data.master_items);
    } catch {
      throw new OrganicDocumentError(
        400,
        "ข้อมูลทะเบียน WIP ในเอกสารไม่ถูกต้อง",
      );
    }
    if (masterItems.length === 0) {
      throw new OrganicDocumentError(
        400,
        "เอกสารต้องมีรายการ WIP อย่างน้อยหนึ่งรายการ",
      );
    }
    const template = blankWipSheet();
    const parsed = parseFields(
      {
        ...template,
        rows: masterItems.map((item) => ({
          ...template.rows[0],
          item_id: item.id,
        })),
      },
      data,
    ) as WipReceivingIssuingSheet;
    return parseWipAdditionalIssues(
      { ...parsed, master_items: masterItems },
      data.rows,
    );
  }

  // Historical documents retain the original template. The domain also
  // validates the exact item identities and order, not just the row count.
  let layout: WipSheetLayout = "current";
  if (
    typeof data.id === "string" &&
    data.id.length > 0 &&
    Array.isArray(data.rows)
  ) {
    if (data.rows.length === WIP_LEGACY_MASTER_ITEMS.length) {
      layout = "legacy";
    } else if (data.rows.length === WIP_PREVIOUS_MASTER_ITEMS.length) {
      layout = "previous";
    }
  }
  const parsed = parseFields(
    blankWipSheet(layout),
    data,
  ) as WipReceivingIssuingSheet;
  return parseWipAdditionalIssues(parsed, data.rows);
}

/** Keep the existing organicSheets interface, with an extra trusted argument
 * for WIP saves. A browser-provided master_items list is never authoritative.
 */
function saveParsedWipSheet(
  records: SheetIdentity[],
  draft: SheetIdentity,
  id: string,
  savedAt: string,
  expectedMasterItems?: readonly WipRegisteredMasterItem[],
): WipReceivingIssuingSheet {
  const parsed = parseWipSheet(draft);
  const errors = Object.values(validateWipSheet(parsed, expectedMasterItems));
  if (errors.length) throw new OrganicDocumentError(400, errors[0]);
  try {
    const parsedRecords = records.map(parseWipSheet);
    const previous = parsedRecords.find((record) => record.id === parsed.id);
    assertWipSaveMovementIntegrity(parsed, previous);
    return saveWipSheet(parsedRecords, parsed, id, savedAt, expectedMasterItems)
      .saved;
  } catch (error) {
    if (error instanceof OrganicDocumentError) throw error;
    throw new OrganicDocumentError(
      409,
      error instanceof Error ? error.message : "ไม่สามารถบันทึกเอกสาร WIP ได้",
    );
  }
}

const wipSheetDefinition = { parse: parseWipSheet, save: saveParsedWipSheet };

export const organicSheets = {
  wip_receiving_issuing: wipSheetDefinition,
  organic_raw_material_receiving: defineSheet(
    blankOrganicRawMaterialSheet,
    validateOrganicRawMaterialSheet,
    saveOrganicRawMaterialSheet,
  ),
  organic_extraction_temperature: defineSheet(
    blankOrganicExtractionSheet,
    validateOrganicExtractionSheet,
    saveOrganicExtractionSheet,
  ),
  organic_extraction_material_ledger: defineSheet(
    blankOrganicExtractionMaterialLedgerSheet,
    validateOrganicExtractionMaterialLedgerSheet,
    saveOrganicExtractionMaterialLedgerSheet,
  ),
  effervescent_material_ledger: defineSheet(
    blankEffervescent,
    validateEffervescent,
    (records, draft, id, savedAt) => ({
      saved: {
        ...draft,
        id: draft.id || id,
        created_at:
          records.find((row) => row.id === draft.id)?.created_at || savedAt,
        updated_at: savedAt,
      },
    }),
  ),
};
export type OrganicKind = keyof typeof organicSheets;

const validId = (value: string) =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const stale = () =>
  new OrganicDocumentError(
    409,
    "เอกสารถูกแก้ไขหรือลบแล้ว กรุณาเปิดประวัติอีกครั้ง",
  );

/** The fixed, approved balance immediately BEFORE opening_date movements. */
export type WipStockOpening = WipStockDatabaseOpening;

/**
 * Dedicated opening group for the aggregate WIP receiving/issuing ledger.
 * This is a proposed application-level group identifier, NOT a quantity or
 * date. Confirm the existing database group's identity/storage contract before
 * activation. Do not select a different group or a mutable Excel snapshot
 * automatically. All callers must use this same identifier.
 */
export const WIP_STOCK_OPENING_GROUP_CODE = "stock_wip_ff_opening";

/**
 * Database-only opening reader retained for existing stock API callers.
 * A missing opening is reported as null, without creating database rows.
 * WIP writes use ensureWipStockOpening instead and fail closed on setup errors.
 * Opening rows remain fixed after activation; writers use the WIP lock.
 */
export async function readConfiguredWipStockOpening(
  db: ReadOnlyQueries,
): Promise<WipStockOpening | null> {
  try {
    return await readWipStockDatabaseOpening(db, WIP_STOCK_OPENING_GROUP_CODE);
  } catch (error) {
    if (
      error instanceof WipRegistryError ||
      (error instanceof Error && error.message.startsWith("WIP_STOCK_"))
    ) {
      throw new OrganicDocumentError(
        503,
        "ข้อมูลยอดตั้งต้น WIP ในฐานข้อมูลไม่ถูกต้อง กรุณาแจ้งผู้ดูแลระบบ",
      );
    }
    throw error;
  }
}

/** Share the organic document transaction for all stock reads and writes. */
function wipStockQueries(client: PoolClient): WriteQueries {
  return {
    async query(sql, values) {
      const result = await client.query<Record<string, unknown>>(
        sql,
        values ? [...values] : [],
      );
      return result.rows;
    },
  };
}

function assertWipStockChangeDate(
  opening: WipStockOpening,
  date: string,
): void {
  if (date < opening.opening_date) {
    throw new OrganicDocumentError(
      409,
      "ไม่สามารถแก้ไขหรือลบเอกสารก่อนวันเริ่มนับสต๊อก WIP ได้",
    );
  }
}

/** Resolve the expected identity list inside the locked stock transaction.
 * A new document must use the full registry effective on its document date.
 * An existing document retains its historical identities and frozen metadata.
 */
function expectedWipSaveMasterItems(
  draft: WipReceivingIssuingSheet,
  previous: WipReceivingIssuingSheet | undefined,
  opening: WipStockOpening,
): readonly WipRegisteredMasterItem[] | undefined {
  const registry = opening.registry;
  if (!registry?.length) {
    throw new OrganicDocumentError(
      503,
      "ไม่พบทะเบียน WIP ที่ยืนยันจากฐานข้อมูล",
    );
  }
  const itemsForDate = (date: string) => {
    try {
      return readWipRegistryMasterItems(registry, date);
    } catch {
      throw new OrganicDocumentError(
        503,
        "ข้อมูลทะเบียน WIP ในฐานข้อมูลไม่ถูกต้อง",
      );
    }
  };
  const active = itemsForDate(draft.document_date);
  if (!active.length) {
    throw new OrganicDocumentError(
      409,
      "ไม่มีรายการ WIP ที่เปิดใช้งานในวันที่เอกสาร",
    );
  }

  if (previous) {
    if (
      (previous.master_items === undefined) !==
      (draft.master_items === undefined)
    ) {
      throw new OrganicDocumentError(
        409,
        "ไม่สามารถเปลี่ยนรูปแบบทะเบียนของเอกสารเดิมได้ กรุณาเปิดเอกสารจากประวัติใหม่",
      );
    }
    // Moving a historical document across an item activation date would
    // change the intended set of products. Do not silently add/drop rows.
    if (previous.document_date !== draft.document_date) {
      const before = itemsForDate(previous.document_date);
      if (
        before.length !== active.length ||
        before.some((item, index) => item.id !== active[index]?.id)
      ) {
        throw new OrganicDocumentError(
          409,
          "ไม่สามารถเปลี่ยนวันที่ข้ามช่วงที่รายการทะเบียน WIP เปลี่ยนแปลงได้",
        );
      }
    }
    return previous.master_items;
  }

  // New forms must use the complete date-effective database registry.
  // Fixed layouts remain supported only when editing existing documents.
  if (draft.master_items === undefined) {
    throw new OrganicDocumentError(
      409,
      "กรุณาโหลดรายการสินค้า WIP จากฐานข้อมูลก่อนสร้างใบใหม่",
    );
  }
  return active;
}

/** Match the service's canonical, immutable same-day creation order. */
function wipCreationTime(value: string | undefined): number {
  const time = value === undefined ? Number.NaN : Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) {
    throw new OrganicDocumentError(
      409,
      "ไม่สามารถยืนยันลำดับเอกสาร WIP ในวันเดียวกันได้ กรุณาแจ้งผู้ดูแลระบบ",
    );
  }
  return time;
}

/** Only a new WIP document gets a new posting position. The SELECT above
 * the save runs under the WIP lock and includes every active document for
 * the target date. Do not trust a timestamp supplied by the browser, or use
 * updated_at or the document number's reservation order as posting order.
 */
function nextWipDocumentSaveTime(
  records: readonly SheetIdentity[],
  documentDate: string,
  now: number,
): string {
  let latest = now;
  const seen = new Set<number>();
  for (const record of records) {
    const sheet = parseWipSheet(record);
    if (sheet.document_date !== documentDate) {
      throw new OrganicDocumentError(
        409,
        "วันที่เอกสาร WIP ในฐานข้อมูลไม่ตรงกัน",
      );
    }
    const time = wipCreationTime(sheet.created_at);
    if (seen.has(time)) {
      throw new OrganicDocumentError(
        409,
        "พบลำดับเอกสาร WIP ซ้ำกัน กรุณาแจ้งผู้ดูแลระบบ",
      );
    }
    seen.add(time);
    latest = Math.max(latest, time + 1);
  }
  const date = new Date(latest);
  if (!Number.isFinite(date.getTime())) {
    throw new OrganicDocumentError(
      409,
      "ไม่สามารถสร้างลำดับเอกสาร WIP ใหม่ได้",
    );
  }
  return date.toISOString();
}

/** Net movement of a source document, not its submitted opening. A negative
 * net is valid here (issues exceed receipts); the ledger validates actual
 * running balances independently. Use the existing exact decimal formula.
 */
function wipDocumentNetAmounts(
  sheet: WipReceivingIssuingSheet | undefined,
): ReadonlyMap<string, string> {
  const amounts = new Map<string, string>();
  for (const row of sheet?.rows ?? []) {
    const net = calculateWipClosingBalance({ ...row, opening_balance: "0" });
    if (net === null || amounts.has(row.item_id)) {
      throw new OrganicDocumentError(409, "ข้อมูลรับ-จ่าย WIP ไม่ถูกต้อง");
    }
    amounts.set(row.item_id, net);
  }
  return amounts;
}

function wipDocumentPrecedes(
  sheet: WipReceivingIssuingSheet | undefined,
  other: WipStockDailyMovement,
): boolean {
  if (!sheet) return false;
  if (sheet.document_date !== other.document_date) {
    return sheet.document_date < other.document_date;
  }
  const left = wipCreationTime(sheet.created_at);
  const right = wipCreationTime(other.created_at);
  if (left === right) {
    throw new OrganicDocumentError(
      409,
      "พบลำดับเอกสาร WIP ซ้ำกัน กรุณาแจ้งผู้ดูแลระบบ",
    );
  }
  return left < right;
}

/** Interim fail-closed policy: do not rewrite previously saved openings or
 * silently leave a later document with a changed opening. If a new, edited,
 * moved or deleted document changes the net contribution before another
 * document containing the affected item, reject the change. The operator can
 * still edit notes or other changes with unchanged contributions, and the
 * last document can still be edited/deleted subject to full ledger checks.
 * Call before mutation under the same WIP lock. Other document kinds do not
 * use this check. A future approved historical-correction flow can replace it.
 */
async function assertWipDownstreamOpeningsUnchanged(
  db: ReadOnlyQueries,
  opening: WipStockOpening,
  previous: WipReceivingIssuingSheet | undefined,
  saved: WipReceivingIssuingSheet | undefined,
): Promise<void> {
  const oldAmounts = wipDocumentNetAmounts(previous);
  const newAmounts = wipDocumentNetAmounts(saved);
  const affected = new Set([...oldAmounts.keys(), ...newAmounts.keys()]);
  const hasNonzero = [...affected].some(
    (id) =>
      (oldAmounts.get(id) ?? "0") !== "0" ||
      (newAmounts.get(id) ?? "0") !== "0",
  );
  if (!hasNonzero) return;
  if (
    previous &&
    saved &&
    previous.document_date === saved.document_date &&
    previous.created_at === saved.created_at &&
    [...affected].every(
      (id) => (oldAmounts.get(id) ?? "0") === (newAmounts.get(id) ?? "0"),
    )
  ) {
    return;
  }

  const documents = await readWipStockDailyMovements(db, {
    ...opening,
    through_date: "9999-12-31",
  });
  for (const document of documents) {
    if (
      document.document_id === previous?.id ||
      document.document_id === saved?.id
    )
      continue;
    const oldBefore = wipDocumentPrecedes(previous, document);
    const newBefore = wipDocumentPrecedes(saved, document);
    if (!oldBefore && !newBefore) continue;
    const changesOpening = document.rows.some(
      ({ item_id: id }) =>
        (oldBefore ? (oldAmounts.get(id) ?? "0") : "0") !==
        (newBefore ? (newAmounts.get(id) ?? "0") : "0"),
    );
    if (changesOpening) {
      throw new OrganicDocumentError(
        409,
        `รายการนี้จะทำให้ยอดยกมาของเอกสาร WIP ที่บันทึกภายหลัง (${document.document_date}) เปลี่ยนแปลง ระบบยังไม่ปรับยอดในเอกสารเดิมอัตโนมัติ กรุณาตรวจสอบประวัติก่อนแก้ไข`,
      );
    }
  }
}

/**
 * Run after syncWipStockMovements, before COMMIT, under the shared WIP lock.
 * Sync validates the entire tentative timeline (including later documents).
 * Read the same verified pre-document projection as balances/route.ts:
 * include same-day registry postings and every earlier organic document,
 * but exclude the selected document and all subsequent documents.
 * A stale opening throws and rolls back the document, ledger and number together.
 */
async function validateWipDocumentOpening(
  db: ReadOnlyQueries,
  opening: WipStockOpening,
  saved: WipReceivingIssuingSheet,
): Promise<void> {
  try {
    const before = await readWipStockDocumentOpeningProjection(
      db,
      {
        ...opening,
        through_date: saved.document_date,
      },
      saved.id,
    );
    const expectedBalances = new Map<string, (typeof before.balances)[number]>(
      before.balances.map((balance) => [balance.wip_item_id, balance]),
    );
    for (const row of saved.rows) {
      const expected = expectedBalances.get(row.item_id);
      if (!expected) {
        if (saved.master_items !== undefined) {
          throw new OrganicDocumentError(
            409,
            "ไม่พบยอดยกมาของรายการ WIP ในวันที่เอกสาร กรุณาโหลดทะเบียนใหม่",
          );
        }
        // Historical placeholders may be absent before their activation.
        // Never invent a zero or accept a nonblank opening for such an item.
        const registered = opening.registry?.find(
          (item) => item.wip_item_id === row.item_id,
        );
        if (
          registered &&
          registered.opening_date > saved.document_date &&
          row.opening_balance.trim() !== ""
        ) {
          throw new OrganicDocumentError(
            409,
            `ยังไม่ถึงวันเริ่มนับสต๊อก ${registered.name}`,
          );
        }
        continue;
      }
      if (expected.closing_balance === null) {
        if (row.opening_balance.trim() !== "") {
          throw new OrganicDocumentError(
            409,
            `ยังไม่ได้ยืนยันยอดตั้งต้น ${expected.wip_name}`,
          );
        }
        continue;
      }
      const submitted =
        row.opening_balance.trim() === ""
          ? null
          : calculateWipRunningBalance(row.item_id, row.opening_balance, []);
      if (submitted !== expected.closing_balance) {
        throw new OrganicDocumentError(
          409,
          `ยอดยกมา ${expected.wip_name} ไม่ตรงกับยอดสต๊อกตามวันที่เอกสาร (ยอดที่ถูกต้อง ${expected.closing_balance}) กรุณาโหลดยอดใหม่`,
        );
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "WIP_STOCK_NEGATIVE_BALANCE"
    ) {
      throw new OrganicDocumentError(
        409,
        "การเปลี่ยนแปลงนี้ทำให้ยอดสต๊อก WIP ติดลบ กรุณาตรวจสอบเอกสารรับ-จ่าย",
      );
    }
    if (
      error instanceof Error &&
      error.message === "WIP_STOCK_MOVEMENT_BEFORE_ITEM_OPENING"
    ) {
      throw new OrganicDocumentError(
        409,
        "ไม่สามารถบันทึกรับ-จ่ายก่อนวันเริ่มนับสต๊อกของสินค้าได้",
      );
    }
    if (error instanceof Error && error.message.startsWith("WIP_STOCK_")) {
      throw new OrganicDocumentError(
        409,
        "ข้อมูล WIP ที่ใช้คำนวณยอดไม่สอดคล้องกัน กรุณาแจ้งผู้ดูแลระบบ",
      );
    }
    throw error;
  }
}

export async function readOrganicDocuments(
  user: AuthenticatedFactoryUser,
  kind: OrganicKind,
  database = getFactoryDatabasePool(),
) {
  requireFactoryModule(user, kind);
  const result = await database.query(
    `SELECT payload FROM foliar_fertilizer.organic_documents
     WHERE kind=$1 AND deleted_at IS NULL
     ORDER BY document_date DESC,
       CASE WHEN kind = 'wip_receiving_issuing' THEN payload->>'created_at' END DESC NULLS LAST,
       updated_at DESC, id`,
    [kind],
  );
  return result.rows.map((row) => row.payload);
}

export async function writeOrganicDocument(
  user: AuthenticatedFactoryUser,
  kind: OrganicKind,
  input: unknown,
  connect: () => Promise<PoolClient> = () => getFactoryDatabasePool().connect(),
) {
  requireFactoryModule(user, kind);
  const command = object(input);
  const definition = organicSheets[kind];
  const draft =
    command.action === "save" ? definition.parse(command.document) : null;
  const id = draft?.id ?? command.id;
  const version = draft?.updated_at ?? command.updated_at;
  if (
    (command.action !== "save" && command.action !== "delete") ||
    typeof id !== "string" ||
    ((command.action === "delete" || id) && !validId(id)) ||
    typeof version !== "string"
  ) {
    throw new OrganicDocumentError(400, "รหัสหรือรุ่นของเอกสารไม่ถูกต้อง");
  }
  const client = await connect();
  let broken = false;
  try {
    await client.query("BEGIN");

    // Coordinate document writes with Settings Master Data changes.
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");

    // Preserve the existing document and WIP transaction lock.
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261126, hashtext($1))",
      [kind],
    );
    const documentDate = draft
      ? ("document_date" in draft
          ? draft.document_date
          : draft.record_date
        ).trim()
      : "";
    if (draft && !validDay(documentDate))
      throw new OrganicDocumentError(400, "กรุณาระบุวันที่เอกสารให้ถูกต้อง");
    const result = await client.query<{ payload: SheetIdentity }>(
      `SELECT payload FROM foliar_fertilizer.organic_documents
       WHERE kind=$1 AND deleted_at IS NULL AND (id=$2 OR document_date=$3)`,
      [kind, id || null, documentDate || null],
    );
    const records = result.rows.map((row) => row.payload);
    const previous = records.find((row) => row.id === id);
    if (id && (!previous || previous.updated_at !== version)) throw stale();
    const previousWip =
      kind === "wip_receiving_issuing" && previous
        ? parseWipSheet(previous)
        : undefined;
    // Initialize from the approved persisted source BEFORE it can be edited
    // or deleted. A missing/invalid opening must not allow document-only saves.
    // All stock writes use this same transaction client and advisory lock.
    const stockQueries = wipStockQueries(client);
    const stockOpening =
      kind === "wip_receiving_issuing"
        ? await ensureWipStockOpening(stockQueries)
        : null;
    if (stockOpening) {
      if (previousWip)
        assertWipStockChangeDate(stockOpening, previousWip.document_date);
      if (draft) assertWipStockChangeDate(stockOpening, documentDate);
    }
    if (!draft) {
      if (stockOpening && previousWip) {
        await assertWipDownstreamOpeningsUnchanged(
          stockQueries,
          stockOpening,
          previousWip,
          undefined,
        );
      }
      await client.query(
        "UPDATE foliar_fertilizer.organic_documents SET deleted_at=clock_timestamp(), actor_id=$2 WHERE id=$1",
        [id, user.id],
      );
      if (stockOpening) {
        // Sync checks the entire timeline before cancelling/reposting organic ledger rows.
        // Registry-origin postings remain untouched.
        await syncWipStockMovements(stockQueries, stockOpening);
      }
      await client.query("COMMIT");
      return null;
    }
    const savedAt =
      stockOpening && !previous
        ? nextWipDocumentSaveTime(records, documentDate, Date.now())
        : new Date(
            Math.max(
              Date.now(),
              previous ? Date.parse(previous.updated_at) + 1 : 0,
            ),
          ).toISOString();
    const newId = crypto.randomUUID();
    const saved = stockOpening
      ? (() => {
          const wipDraft = parseWipSheet(draft);
          const expected = expectedWipSaveMasterItems(
            wipDraft,
            previousWip,
            stockOpening,
          );
          return saveParsedWipSheet(
            records,
            wipDraft,
            newId,
            savedAt,
            expected,
          );
        })()
      : definition.save(records, draft, newId, savedAt);
    const savedWip = stockOpening ? parseWipSheet(saved) : undefined;
    if (stockOpening && savedWip) {
      await assertWipDownstreamOpeningsUnchanged(
        stockQueries,
        stockOpening,
        previousWip,
        savedWip,
      );
    }
    if (kind === "wip_receiving_issuing") {
      const documentNo = "doc_no" in saved ? saved.doc_no : undefined;
      if (previous) {
        if ((documentNo ?? "") !== (previous.doc_no ?? ""))
          throw new OrganicDocumentError(
            409,
            "ไม่สามารถเปลี่ยนเลขเอกสารเดิมได้",
          );
      } else {
        try {
          await consumeNumber(client, user, kind, {
            reservationId: command.numberReservationId,
            documentNo,
            date: documentDate,
            documentId: saved.id,
          });
        } catch (error) {
          if (error instanceof DocumentNumberError)
            throw new OrganicDocumentError(error.status, error.message);
          throw error;
        }
      }
    }
    await client.query(
      `INSERT INTO foliar_fertilizer.organic_documents (id,kind,document_date,payload,actor_id,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET document_date=EXCLUDED.document_date, payload=EXCLUDED.payload,
         actor_id=EXCLUDED.actor_id, updated_at=EXCLUDED.updated_at`,
      [saved.id, kind, documentDate, JSON.stringify(saved), user.id, savedAt],
    );
    if (stockOpening && savedWip) {
      // The verified opening reader requires the organic ledger to match the
      // tentative source document. Synchronize first, then verify before COMMIT.
      await syncWipStockMovements(stockQueries, stockOpening);
      await validateWipDocumentOpening(stockQueries, stockOpening, savedWip);
    }
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    if (kind === "wip_receiving_issuing" && error instanceof WipRegistryError) {
      throw new OrganicDocumentError(
        503,
        "ไม่สามารถยืนยันทะเบียน WIP จากฐานข้อมูลได้ กรุณาแจ้งผู้ดูแลระบบ",
      );
    }
    if (
      kind === "wip_receiving_issuing" &&
      error instanceof Error &&
      error.message.startsWith("WIP_STOCK_")
    ) {
      if (error.message === "WIP_STOCK_NEGATIVE_BALANCE") {
        throw new OrganicDocumentError(
          409,
          "การเปลี่ยนแปลงนี้ทำให้ยอดสต๊อก WIP ติดลบ กรุณาตรวจสอบเอกสารรับ-จ่าย",
        );
      }
      if (error.message === "WIP_STOCK_MOVEMENT_BEFORE_ITEM_OPENING") {
        throw new OrganicDocumentError(
          409,
          "ไม่สามารถบันทึกรับ-จ่ายก่อนวันเริ่มนับสต๊อกของสินค้าได้",
        );
      }
      if (error.message === "WIP_STOCK_OPENING_REQUIRED") {
        throw new OrganicDocumentError(
          409,
          "ยังไม่ได้ยืนยันยอดตั้งต้นของ WIP ที่มีรายการรับ-จ่าย",
        );
      }
      throw new OrganicDocumentError(
        409,
        "ไม่สามารถเชื่อมยอดสต๊อก WIP ได้ ข้อมูลยอดตั้งต้นหรือรายการเคลื่อนไหวไม่สอดคล้องกัน กรุณาแจ้งผู้ดูแลระบบ",
      );
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
