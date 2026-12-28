"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/src/components/ui/button";

import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";

import {
  OrganicLoadStatus,
  useOrganicDocuments,
} from "../organic-documents/use-organic-documents";

import {
  canApplyNumberDate,
  type NumberReservation,
} from "@/src/lib/document-number/contract";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/src/components/ui/alert-dialog";

import {
  DocumentViewActions,
  PageHeader,
} from "@/src/components/factory/patterns";

import {
  blankWipAdditionalIssues,
  blankWipSheet,
  calculateWipClosingBalance,
  formatWipDate,
  getWipQuantityValue,
  isValidWipDate,
  readWipDocumentMasterItems,
  readWipRegistryMasterItems,
  validateWipSheet,
  WIP_ADDITIONAL_ISSUE_FIELDS,
  WIP_MASTER_ITEMS,
  wipSavedDateKey,
  getWipItemDisplayName,
  getWipSheetMasterItems,
  type WipErrors,
  type WipItemId,
  type WipMasterItem,
  type WipRegisteredMasterItem,
  type WipReceivingIssuingRow,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";

import { WipReceivingIssuingForm } from "./wip_receiving_issuing_form";
import { WipReceivingIssuingHistory } from "./wip_receiving_issuing_history";
import { WipReceivingIssuingDetail } from "./wip_receiving_issuing_detail";
import { WipReceivingIssuingPrint } from "./wip_receiving_issuing_print";

/* ---------------- types ---------------- */

type TabKey = "form" | "history";

type MessageKind = "success" | "error";

type ActiveView = {
  id: string;
};

type StockOpeningBalance = Readonly<{
  wip_item_id: WipItemId;
  wip_name: string;
  code_new: string;
  unit: WipMasterItem["unit"];
  status: "CALCULATED" | "OPENING_REQUIRED";
  opening_balance: string | null;
}>;

type StockOpening =
  | {
      status: "READY";
      documentDate: string;
      openingDate: string;
      // Null identifies a new document; an ID identifies the exact edit target.
      documentId: string | null;
      documentCount: number;
      registry: readonly WipRegisteredMasterItem[];
      balances: readonly StockOpeningBalance[];
    }
  | {
      status: "SETUP_REQUIRED";
      documentDate: string;
    }
  | { status: "NOT_STARTED"; documentDate: string; openingDate: string };

type StockReferenceLoadState =
  | { status: "idle" | "loading" }
  | { status: "ready"; opening: StockOpening }
  | { status: "error"; message: string };

type StockOpeningRequest = Readonly<{
  documentDate: string;
  documentId: string | null;
  applyOpening: boolean;
}>;

type WipDraftState = {
  draft: WipReceivingIssuingSheet;
  baseline: string;
  // The edit endpoint reads the prefix of a persisted document on its date.
  savedDocumentDate: string | null;
  request: StockOpeningRequest | null;
  stock: StockReferenceLoadState;
  numberReservation: NumberReservation | null;
};

const STOCK_API = "/api/stock/wip-ff/balances";
const INVALID_STOCK_RESPONSE =
  "รูปแบบข้อมูลยอดยกมา Stock WIP ไม่ถูกต้อง กรุณาโหลดใหม่";
const STOCK_LOAD_FAILED =
  "ไม่สามารถโหลดยอด Stock WIP ตามวันที่เอกสารได้ กรุณาโหลดใหม่";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStockAmount(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value);
}

function invalidStockResponse(): never {
  throw new Error(INVALID_STOCK_RESPONSE);
}

/** Validate the selected document and its exact opening-balance basis. */
function readDocumentOpening(
  payload: unknown,
  request: StockOpeningRequest,
): StockOpening {
  const { documentDate, documentId } = request;
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.document_opening)
  ) {
    return invalidStockResponse();
  }

  const source = payload.document_opening;
  if (source.document_date !== documentDate || !isValidWipDate(documentDate)) {
    return invalidStockResponse();
  }
  if (source.status === "UNAVAILABLE") {
    throw new Error(STOCK_LOAD_FAILED);
  }
  if (source.status === "SETUP_REQUIRED" && source.balances === null) {
    return {
      status: "SETUP_REQUIRED",
      documentDate,
    };
  }
  const openingDate = source.opening_date;
  if (typeof openingDate !== "string" || !isValidWipDate(openingDate)) {
    return invalidStockResponse();
  }
  if (
    source.status === "NOT_STARTED" &&
    source.balances === null &&
    documentDate < openingDate
  ) {
    return { status: "NOT_STARTED", documentDate, openingDate };
  }
  const mode = documentId === null ? "create" : "edit";
  const basis =
    documentId === null
      ? "AFTER_EXISTING_DOCUMENTS"
      : "BEFORE_ORGANIC_DOCUMENT";
  const documentCount = source.document_count;
  if (
    source.status !== "READY" ||
    documentDate < openingDate ||
    source.mode !== mode ||
    source.document_id !== documentId ||
    source.opening_balance_basis !== basis ||
    typeof documentCount !== "number" ||
    !Number.isSafeInteger(documentCount) ||
    documentCount < 0 ||
    (documentId !== null && documentCount === 0) ||
    source.document_exists !== documentCount > 0 ||
    source.source !== "LEDGER" ||
    !Array.isArray(source.balances)
  ) {
    return invalidStockResponse();
  }

  // The registered master items, not the number of form rows, identify
  // the products effective on this date. Legacy placeholders are accepted
  // only as historical reference balances, not as new document rows.
  let registry: WipRegisteredMasterItem[];
  try {
    if (!Array.isArray(source.registry)) return invalidStockResponse();
    registry = readWipRegistryMasterItems(source.registry, documentDate);
    if (
      !registry.length ||
      registry.length !== source.registry.length ||
      registry.some((item) => item.opening_date < openingDate)
    ) {
      return invalidStockResponse();
    }
  } catch {
    return invalidStockResponse();
  }

  const registeredById = new Map<string, WipRegisteredMasterItem>(
    registry.map((item) => [item.id, item]),
  );
  const balances = new Map<WipItemId, StockOpeningBalance>();
  const codes = new Set<string>();
  for (const row of source.balances as unknown[]) {
    if (!isRecord(row) || typeof row.wip_item_id !== "string") {
      return invalidStockResponse();
    }
    const registered = registeredById.get(row.wip_item_id);
    const item =
      registered ??
      WIP_MASTER_ITEMS.find((master) => master.id === row.wip_item_id);
    const { code_new, status, opening_balance } = row;
    if (
      !item ||
      balances.has(item.id) ||
      row.wip_name !== item.name ||
      row.unit !== item.unit ||
      typeof code_new !== "string" ||
      !code_new ||
      code_new !== code_new.trim() ||
      codes.has(code_new.toUpperCase())
    ) {
      return invalidStockResponse();
    }
    if (registered) {
      if (
        code_new !== registered.code_new ||
        row.stock_item_id !== registered.stock_item_id ||
        row.item_opening_date !== registered.opening_date ||
        status !== "CALCULATED"
      ) {
        return invalidStockResponse();
      }
    } else if (
      row.stock_item_id !== null ||
      row.item_opening_date !== null ||
      status !== "OPENING_REQUIRED"
    ) {
      return invalidStockResponse();
    }
    if (status === "CALCULATED") {
      if (!isStockAmount(opening_balance)) return invalidStockResponse();
    } else if (status === "OPENING_REQUIRED") {
      if (opening_balance !== null) return invalidStockResponse();
    } else {
      return invalidStockResponse();
    }
    codes.add(code_new.toUpperCase());
    balances.set(item.id, {
      wip_item_id: item.id,
      wip_name: item.name,
      code_new,
      unit: item.unit,
      status,
      opening_balance,
    });
  }

  if (registry.some((item) => !balances.has(item.id))) {
    return invalidStockResponse();
  }
  return {
    status: "READY",
    documentDate,
    openingDate,
    documentId,
    documentCount,
    registry,
    balances: [...balances.values()],
  };
}

async function loadWipStockOpening(
  request: StockOpeningRequest,
  signal: AbortSignal,
): Promise<StockOpening> {
  const { documentDate, documentId } = request;
  const params = new URLSearchParams({
    document_date: documentDate,
    mode: documentId === null ? "create" : "edit",
  });
  if (documentId !== null) params.set("document_id", documentId);
  const response = await businessFetch(`${STOCK_API}?${params}`, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (response.status === 401) {
    throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนโหลดยอด Stock WIP");
  }
  if (response.status === 403) {
    throw new Error("บัญชีนี้ไม่มีสิทธิ์อ่านข้อมูล Stock WIP");
  }
  if (!response.ok) throw new Error(STOCK_LOAD_FAILED);
  const payload: unknown = await response.json();
  return readDocumentOpening(payload, request);
}

// A new document starts with no products until the DB registry is loaded.
// The old eight-row factory remains available to historical server callers.
function emptyRegistryDraft(documentDate = ""): WipReceivingIssuingSheet {
  return {
    ...blankWipSheet(),
    document_date: documentDate,
    master_items: [],
    rows: [],
  };
}

// Use Bangkok's calendar date when the user creates a new document.
function createNewWipSheet(): WipReceivingIssuingSheet {
  return emptyRegistryDraft(wipSavedDateKey(new Date().toISOString()));
}

function requestStockOpening(
  state: WipDraftState,
  applyOpening: boolean,
): WipDraftState {
  const documentDate = state.draft.document_date;
  if (!isValidWipDate(documentDate)) {
    return { ...state, request: null, stock: { status: "idle" } };
  }
  const documentId = state.draft.id.toLowerCase() || null;
  if (documentId !== null && state.savedDocumentDate !== documentDate) {
    // The current edit API cannot project a persisted document on another date.
    // Keep the user's draft, but do not load or certify an unrelated balance.
    return {
      ...state,
      request: null,
      stock: {
        status: "error",
        message:
          "ยังไม่รองรับการเปลี่ยนวันที่ของเอกสารเดิม กรุณากลับไปใช้วันที่เดิมก่อนบันทึก",
      },
    };
  }
  return {
    ...state,
    request: { documentDate, documentId, applyOpening },
    stock: { status: "loading" },
  };
}

function initializeWipDraft(sheet: WipReceivingIssuingSheet): WipDraftState {
  const draft = structuredClone(sheet);
  return requestStockOpening(
    {
      draft,
      baseline: JSON.stringify(draft),
      savedDocumentDate: draft.id ? draft.document_date : null,
      request: null,
      stock: { status: "idle" },
      numberReservation: null,
    },
    !draft.id,
  );
}

const MOVEMENT_FIELDS = [
  "received",
  "issued_for_production",
  "issued_as_product",
  "transferred_out",
  ...WIP_ADDITIONAL_ISSUE_FIELDS,
] as const;

function hasEnteredQuantity(value: unknown): boolean {
  // Missing optional fields are normal in historical documents. Preserve
  // explicitly entered zeroes and invalid values until validation can report them.
  return (
    value !== undefined && (typeof value !== "string" || value.trim() !== "")
  );
}

function hasEnteredMovement(row: WipReceivingIssuingRow): boolean {
  return (
    MOVEMENT_FIELDS.some((field) => hasEnteredQuantity(row[field])) ||
    row.remark.trim() !== ""
  );
}

function hasNonzeroMovement(row: WipReceivingIssuingRow): boolean {
  return MOVEMENT_FIELDS.some((field) =>
    /[1-9]/.test(getWipQuantityValue(row, field)),
  );
}

function sameRegisteredIdentity(
  previous: WipRegisteredMasterItem | undefined,
  next: WipRegisteredMasterItem,
): boolean {
  return (
    previous !== undefined &&
    previous.id === next.id &&
    previous.stock_item_id === next.stock_item_id &&
    previous.code_new === next.code_new &&
    previous.unit === next.unit &&
    previous.opening_date === next.opening_date &&
    previous.ledger_line_no === next.ledger_line_no
  );
}

/** A new document uses the registry for its date, never a hardcoded list. */
function reconcileNewRegistryRows(
  draft: WipReceivingIssuingSheet,
  registry: readonly WipRegisteredMasterItem[],
  balances: ReadonlyMap<WipItemId, StockOpeningBalance>,
): WipReceivingIssuingSheet | null {
  const previousRows = new Map(draft.rows.map((row) => [row.item_id, row]));
  const previousItems = new Map(
    draft.master_items?.map((item) => [item.id, item]),
  );
  const nextItems = new Map(registry.map((item) => [item.id, item]));

  // Changing the document date may remove an item that did not exist then.
  // Do not silently discard quantities or remarks, or reinterpret a unit.
  if (
    draft.rows.some((row) => {
      const next = nextItems.get(row.item_id);
      return (
        hasEnteredMovement(row) &&
        (!next || !sameRegisteredIdentity(previousItems.get(row.item_id), next))
      );
    })
  ) {
    return null;
  }

  const rows = registry.map((item): WipReceivingIssuingRow => {
    const previous = sameRegisteredIdentity(previousItems.get(item.id), item)
      ? previousRows.get(item.id)
      : undefined;
    return {
      // Initialize new fields only for a new registry draft. A matching row
      // retains its existing quantities (including legacy transfer and remarks).
      ...blankWipAdditionalIssues(),
      ...previous,
      item_id: item.id,
      opening_balance: balances.get(item.id)?.opening_balance ?? "",
      received: previous?.received ?? "",
      issued_for_production: previous?.issued_for_production ?? "",
      issued_as_product: previous?.issued_as_product ?? "",
      transferred_out: previous?.transferred_out ?? "",
      remark: previous?.remark ?? "",
    };
  });
  return { ...draft, master_items: registry, rows };
}

/** Apply a verified document opening; keep historic item identities unchanged. */
function applyDocumentOpening(
  state: WipDraftState,
  opening: StockOpening,
): WipDraftState {
  if (
    opening.status !== "READY" ||
    state.draft.document_date !== opening.documentDate ||
    (state.draft.id.toLowerCase() || null) !== opening.documentId
  ) {
    return state;
  }
  const before = state.draft;
  const byItem = new Map(
    opening.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  let draft: WipReceivingIssuingSheet;
  if (!before.id) {
    // Only the verified, date-effective ledger registry supplies new rows.
    const reconciled = reconcileNewRegistryRows(
      before,
      opening.registry,
      byItem,
    );
    if (reconciled === null) return state;
    draft = reconciled;
  } else {
    draft = {
      ...before,
      rows: before.rows.map((row) => {
        const balance = byItem.get(row.item_id);
        if (!balance) return row;
        return { ...row, opening_balance: balance.opening_balance ?? "" };
      }),
    };
  }
  // Automatic opening on a new, otherwise untouched sheet is not a user edit.
  const cleanNew = !before.id && JSON.stringify(before) === state.baseline;
  return {
    ...state,
    draft,
    baseline: cleanNew ? JSON.stringify(draft) : state.baseline,
  };
}

function matchesRegistry(
  sheet: WipReceivingIssuingSheet,
  registry: readonly WipRegisteredMasterItem[],
): boolean {
  try {
    return (
      JSON.stringify(readWipDocumentMasterItems(sheet.master_items)) ===
        JSON.stringify(registry) &&
      sheet.rows.length === registry.length &&
      registry.every((item, index) => sheet.rows[index]?.item_id === item.id)
    );
  } catch {
    return false;
  }
}

/** Ignore late responses belonging to an older date or document. */
function receiveStockOpening(
  state: WipDraftState,
  request: StockOpeningRequest,
  opening: StockOpening,
): WipDraftState {
  if (
    state.request !== request ||
    state.draft.document_date !== request.documentDate ||
    (state.draft.id.toLowerCase() || null) !== request.documentId ||
    opening.documentDate !== request.documentDate ||
    (opening.status === "READY" && opening.documentId !== request.documentId)
  )
    return state;
  const ready: WipDraftState = {
    ...state,
    stock: { status: "ready", opening },
  };
  return request.applyOpening ? applyDocumentOpening(ready, opening) : ready;
}

function changeWipDraft(
  state: WipDraftState,
  nextSheet: WipReceivingIssuingSheet,
): WipDraftState {
  if (nextSheet.document_date === state.draft.document_date) {
    return { ...state, draft: nextSheet };
  }
  // Openings belong to a date. Do not retain an earlier date's opening while
  // waiting for a new one. Preserve movements, remarks and historical identities.
  const activeIds = new Set<WipItemId>(WIP_MASTER_ITEMS.map((item) => item.id));
  const rows = nextSheet.rows.map((row) =>
    !nextSheet.id ||
    nextSheet.master_items !== undefined ||
    activeIds.has(row.item_id)
      ? { ...row, opening_balance: "" }
      : row,
  );
  return requestStockOpening(
    {
      ...state,
      draft: {
        ...nextSheet,
        rows,
        ...(!nextSheet.id ? { doc_no: "" } : {}),
      },
      numberReservation: null,
    },
    true,
  );
}

/** Apply a reserved number only to the same new document date. */
function applyWipNumberReservation(
  state: WipDraftState,
  reservation: NumberReservation,
): WipDraftState {
  if (
    state.draft.id ||
    !canApplyNumberDate(state.draft.document_date, reservation.documentDate) ||
    !(Date.parse(reservation.expiresAt) > Date.now())
  ) {
    return state;
  }
  const next = changeWipDraft(state, {
    ...state.draft,
    document_date: reservation.documentDate,
  });
  return {
    ...next,
    draft: { ...next.draft, doc_no: reservation.documentNo },
    numberReservation: reservation,
  };
}

function hasValidWipNumberReservation(state: WipDraftState): boolean {
  if (state.draft.id) return true;
  const reservation = state.numberReservation;
  return Boolean(
    reservation &&
    reservation.documentNo === state.draft.doc_no &&
    reservation.documentDate === state.draft.document_date &&
    Date.parse(reservation.expiresAt) > Date.now(),
  );
}

/** Match server validation without re-computing the stock ledger in the browser. */
function stockOpeningErrors(state: WipDraftState): WipErrors {
  const { draft, stock } = state;
  if (!isValidWipDate(draft.document_date)) return {};
  if (stock.status === "error") return { stock: stock.message };
  if (
    stock.status !== "ready" ||
    stock.opening.documentDate !== draft.document_date
  ) {
    return {
      stock: "กรุณาโหลดยอด Stock WIP ของวันที่เอกสารให้สำเร็จก่อนบันทึก",
    };
  }
  const opening = stock.opening;
  if (opening.status === "SETUP_REQUIRED") {
    return {
      stock:
        "ยังไม่สามารถยืนยันยอดตั้งต้น WIP จากฐานข้อมูลได้ กรุณาโหลดข้อมูลใหม่หรือติดต่อผู้ดูแลระบบ",
    };
  }
  if (opening.status === "NOT_STARTED") {
    return {
      document_date: `วันที่เอกสารอยู่ก่อนวันเริ่มนับสต๊อก ${formatWipDate(opening.openingDate)}`,
    };
  }
  if ((draft.id.toLowerCase() || null) !== opening.documentId) {
    return { stock: INVALID_STOCK_RESPONSE };
  }
  const errors: WipErrors = {};
  if (!draft.id && !matchesRegistry(draft, opening.registry)) {
    errors.rows =
      "ทะเบียน WIP ของวันที่เลือกไม่ตรงกับฉบับร่าง กรุณาตรวจสอบรายการที่กรอกค้างไว้แล้วโหลดยอดใหม่ หรือกลับไปวันที่เดิม";
  }
  // A confirmed create opening already includes every existing document
  // for this date. Their existence is not a duplicate-document error.
  const byItem = new Map(
    opening.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  draft.rows.forEach((row, index) => {
    const balance = byItem.get(row.item_id);
    if (!balance || balance.opening_balance === null) {
      // Legacy rows may have no live identity; preserve their historical
      // layout but never permit a nonzero unregistered movement.
      const requiresOpening =
        balance !== undefined ||
        draft.master_items !== undefined ||
        WIP_MASTER_ITEMS.some((item) => item.id === row.item_id);
      if (requiresOpening && row.opening_balance.trim() !== "") {
        errors[`rows.${index}.opening_balance`] =
          "ยังไม่ได้ยืนยันยอดตั้งต้นของรายการนี้ในวันที่เอกสาร";
      }
      if (hasNonzeroMovement(row)) {
        errors[`rows.${index}.item_id`] =
          "ยังไม่สามารถรับ-จ่ายรายการ WIP นี้ในวันที่เอกสารได้";
      }
      return;
    }
    const actual =
      row.opening_balance.trim() === ""
        ? null
        : calculateWipClosingBalance({
            ...row,
            // Compare the daily opening alone. Never subtract this document's
            // new or legacy movements from the amount returned by the API.
            ...blankWipAdditionalIssues(),
            received: "",
            issued_for_production: "",
            issued_as_product: "",
            transferred_out: "",
          });
    if (actual !== balance.opening_balance) {
      errors[`rows.${index}.opening_balance`] =
        `ยอดยกมา ${balance.wip_name} ต้องตรงกับ Stock ตามวันที่เอกสาร (${balance.opening_balance}) กรุณาโหลดยอดใหม่และใช้ยอดยกมาตามวันที่`;
    }
  });
  return errors;
}

/* ---------------- component ---------------- */

function countAffectedLaterDocuments(
  records: readonly WipReceivingIssuingSheet[],
  target: Pick<WipReceivingIssuingSheet, "id" | "document_date" | "created_at">,
): number {
  return records.filter((record) => {
    if (target.id && record.id === target.id) return false;
    if (record.document_date > target.document_date) return true;
    if (
      target.id &&
      record.document_date === target.document_date &&
      target.created_at &&
      record.created_at > target.created_at
    ) {
      return true;
    }
    return false;
  }).length;
}

function isBackdatedWipDocument(
  records: readonly WipReceivingIssuingSheet[],
  target: Pick<WipReceivingIssuingSheet, "id" | "document_date" | "created_at">,
): boolean {
  const today = wipSavedDateKey(new Date().toISOString());
  return (
    (Boolean(today) && target.document_date < today) ||
    countAffectedLaterDocuments(records, target) > 0
  );
}

type DeleteNegativeImpact = {
  itemId: WipItemId;
  itemName: string;
  unit: string;
  documentDate: string;
  docNo: string;
  nextBalance: string;
};

function isStrictlyAfterWipDoc(
  target: Pick<WipReceivingIssuingSheet, "id" | "document_date" | "created_at">,
  candidate: Pick<
    WipReceivingIssuingSheet,
    "id" | "document_date" | "created_at"
  >,
): boolean {
  if (candidate.id === target.id) return false;
  if (candidate.document_date !== target.document_date) {
    return candidate.document_date > target.document_date;
  }
  const targetTime = Date.parse(target.created_at);
  const candidateTime = Date.parse(candidate.created_at);
  return (
    Number.isFinite(targetTime) &&
    Number.isFinite(candidateTime) &&
    candidateTime > targetTime
  );
}

/** หาสินค้าจุดแรกที่ยอดคงเหลือจะติดลบ หากลบเอกสาร target ออก */
function findDeleteNegativeImpacts(
  records: readonly WipReceivingIssuingSheet[],
  target: WipReceivingIssuingSheet,
): DeleteNegativeImpact[] {
  const targetMaster = getWipSheetMasterItems(target);

  // เก็บเฉพาะสินค้าที่เอกสารนี้ทำให้สต๊อกเพิ่มขึ้น (net > 0)
  const removedPositiveNets = new Map<
    WipItemId,
    { net: string; itemName: string; unit: string }
  >();

  for (const row of target.rows) {
    const net = calculateWipClosingBalance({ ...row, opening_balance: "0" });
    if (!net || net === "0" || net.startsWith("-")) continue;

    const master = targetMaster.find((item) => item.id === row.item_id);
    removedPositiveNets.set(row.item_id, {
      net,
      itemName: getWipItemDisplayName(row.item_id, targetMaster),
      unit: master?.unit ?? "",
    });
  }

  if (removedPositiveNets.size === 0) return [];

  // เรียงเอกสารที่ตามมาตามลำดับเวลา (วันที่ -> created_at -> id)
  const laterDocs = records
    .filter((doc) => isStrictlyAfterWipDoc(target, doc))
    .sort((left, right) => {
      const dateDiff = left.document_date.localeCompare(right.document_date);
      if (dateDiff !== 0) return dateDiff;
      const leftTime = Date.parse(left.created_at);
      const rightTime = Date.parse(right.created_at);
      if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) {
        return leftTime - rightTime;
      }
      return left.id.localeCompare(right.id);
    });

  const impacts: DeleteNegativeImpact[] = [];
  const foundItemIds = new Set<WipItemId>();

  for (const doc of laterDocs) {
    if (foundItemIds.size === removedPositiveNets.size) break;
    const docMaster = getWipSheetMasterItems(doc);

    for (const row of doc.rows) {
      if (foundItemIds.has(row.item_id)) continue;
      const removed = removedPositiveNets.get(row.item_id);
      if (!removed || !row.opening_balance.trim()) continue;

      const currentClosing = calculateWipClosingBalance(row);
      if (currentClosing === null) continue;

      // ใช้ other_issues แทนเพื่อไม่ชนกับกฎ hasMixedWipTransfers
      const nextClosing = currentClosing.startsWith("-")
        ? currentClosing
        : calculateWipClosingBalance({
            item_id: row.item_id,
            opening_balance: currentClosing,
            received: "",
            issued_for_production: "",
            issued_as_product: "",
            transferred_out: "",
            other_issues: removed.net,
            remark: "",
          });

      if (nextClosing?.startsWith("-")) {
        const master = docMaster.find((item) => item.id === row.item_id);
        impacts.push({
          itemId: row.item_id,
          itemName: removed.itemName,
          unit: master?.unit ?? removed.unit,
          documentDate: doc.document_date,
          docNo: doc.doc_no ?? "",
          nextBalance: nextClosing,
        });
        foundItemIds.add(row.item_id);
      }
    }
  }

  return impacts;
}

export function WipReceivingIssuingWorkspace() {
  /* ---------------- document state ---------------- */

  const documents = useOrganicDocuments<WipReceivingIssuingSheet>(
    "wip_receiving_issuing",
  );
  const { records, busy, loading, loadError } = documents;
  const [documentState, setDocumentState] = useState<WipDraftState>(() =>
    initializeWipDraft(emptyRegistryDraft()),
  );
  const {
    draft,
    baseline,
    request: stockRequest,
    stock: stockReference,
    numberReservation,
  } = documentState;

  /* ---------------- UI state ---------------- */

  const [tab, setTab] = useState<TabKey>("history");

  const [errors, setErrors] = useState<WipErrors>({});

  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<MessageKind>("success");

  const [pendingSheet, setPendingSheet] =
    useState<WipReceivingIssuingSheet | null>(null);

  const [deleteSheet, setDeleteSheet] =
    useState<WipReceivingIssuingSheet | null>(null);

  const [confirmSaveMode, setConfirmSaveMode] = useState<
    "create-backdated" | "edit-backdated" | null
  >(null);

  const [activeView, setActiveView] = useState<ActiveView | null>(null);
  const [printSheet, setPrintSheet] = useState<WipReceivingIssuingSheet | null>(
    null,
  );

  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const operationLock = useRef(false);

  /* ---------------- date-specific stock opening ---------------- */

  useEffect(() => {
    if (!stockRequest) return;
    const controller = new AbortController();
    const request = stockRequest;
    void loadWipStockOpening(request, controller.signal)
      .then((opening) => {
        if (controller.signal.aborted) return;
        setDocumentState((previous) =>
          receiveStockOpening(previous, request, opening),
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDocumentState((previous) =>
          previous.request === request
            ? {
                ...previous,
                stock: {
                  status: "error",
                  message:
                    error instanceof Error ? error.message : STOCK_LOAD_FAILED,
                },
              }
            : previous,
        );
      });
    return () => controller.abort();
  }, [stockRequest]);

  /* ---------------- derived state ---------------- */

  const waitingForOpening = stockReference.status === "loading";
  const openingIssues = stockOpeningErrors(documentState);
  const openingMessage = waitingForOpening
    ? "กำลังโหลดทะเบียน WIP และยอดยกมาตามวันที่เอกสาร..."
    : stockReference.status === "error"
      ? stockReference.message
      : (Object.values(openingIssues)[0] ??
        (stockReference.status === "ready" &&
        stockReference.opening.status === "READY"
          ? draft.id
            ? `ยอดยกมาก่อนเอกสาร ${draft.doc_no || "ที่เลือก"} · ${formatWipDate(draft.document_date)} · ${draft.rows.length} รายการ`
            : `วันที่ ${formatWipDate(draft.document_date)} · บันทึกแล้ว ${stockReference.opening.documentCount.toLocaleString("th-TH")} ใบ · ${stockReference.opening.documentCount > 0 ? "ยอดยกมาหลังใบล่าสุด" : "ยอดยกมาก่อนใบแรก"} · ${draft.rows.length} รายการ`
          : "กรุณาเลือกวันที่เอกสารเพื่อโหลดทะเบียนและยอดยกมา"));
  const hasOpeningIssue =
    stockReference.status === "error" || Object.keys(openingIssues).length > 0;

  const hasUnsavedChanges = JSON.stringify(draft) !== baseline;

  const activeSheet = activeView
    ? (records.find((sheet) => sheet.id === activeView.id) ?? null)
    : null;

  /* ---------------- open document ---------------- */

  function openSheet(sheet: WipReceivingIssuingSheet) {
    setDocumentState(initializeWipDraft(sheet));

    setErrors({});
    setMessage("");
    setTab("form");
  }

  function requestOpenSheet(sheet: WipReceivingIssuingSheet) {
    if (busy || operationLock.current) return;
    if (hasUnsavedChanges) {
      setPendingSheet(structuredClone(sheet));
      return;
    }

    openSheet(sheet);
  }

  /* ---------------- new document ---------------- */

  function handleNew() {
    requestOpenSheet(createNewWipSheet());
  }

  function reloadStockOpening() {
    if (
      busy ||
      operationLock.current ||
      loading ||
      loadError ||
      waitingForOpening ||
      !isValidWipDate(draft.document_date)
    )
      return;
    // Explicit refresh preserves entered movements and updates daily openings.
    // For new documents the item set is also reconciled against the registry.
    setDocumentState((previous) => requestStockOpening(previous, true));
    setErrors({});
  }

  /* ---------------- save ---------------- */

  async function executeSave() {
    if (
      busy ||
      operationLock.current ||
      loading ||
      loadError ||
      waitingForOpening
    )
      return;

    operationLock.current = true;
    try {
      const saved = await documents.save(
        draft,
        draft.id ? undefined : numberReservation?.id,
      );
      setDocumentState(initializeWipDraft(saved));

      setErrors({});

      setMessageKind("success");
      setMessage("บันทึกใบรับ-จ่ายและปรับยอด Stock WIP เรียบร้อยแล้ว");

      setTab("history");
    } catch (error) {
      setMessageKind("error");
      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถบันทึกข้อมูลได้",
      );
      setDocumentState((previous) => requestStockOpening(previous, false));
    } finally {
      operationLock.current = false;
    }
  }

  async function handleSave() {
    if (
      busy ||
      operationLock.current ||
      loading ||
      loadError ||
      waitingForOpening
    )
      return;
    const expectedMasterItems =
      !draft.id &&
      stockReference.status === "ready" &&
      stockReference.opening.status === "READY"
        ? stockReference.opening.registry
        : undefined;
    const validationErrors = {
      ...validateWipSheet(draft, expectedMasterItems),
      ...stockOpeningErrors(documentState),
    };

    if (!hasValidWipNumberReservation(documentState)) {
      validationErrors.doc_no = "กรุณาสร้างและจองเลขเอกสารก่อนบันทึก";
    }

    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      setMessageKind("error");
      setMessage("ยังบันทึกไม่ได้ กรุณาตรวจสอบข้อมูลที่ระบุ");

      errorSummaryRef.current?.focus();

      return;
    }

    // กรณีสร้างหรือแก้ไขเอกสารย้อนหลัง ให้ยืนยันผ่าน ConfirmDialog ก่อนเสมอ
    if (isBackdatedWipDocument(records, draft)) {
      setConfirmSaveMode(draft.id ? "edit-backdated" : "create-backdated");
      return;
    }

    await executeSave();
  }

  /* ---------------- edit ---------------- */

  function handleEdit(sheet: WipReceivingIssuingSheet) {
    setActiveView(null);
    requestOpenSheet(sheet);
  }

  /* ---------------- view ---------------- */

  function handleView(sheet: WipReceivingIssuingSheet) {
    setActiveView({
      id: sheet.id,
    });
  }

  /* ---------------- print ---------------- */

  function handlePrint(sheet: WipReceivingIssuingSheet) {
    setPrintSheet((current) => current ?? sheet);
  }

  /* ---------------- delete ---------------- */

  async function handleDeleteConfirm() {
    if (!deleteSheet || busy || operationLock.current || loading || loadError) {
      return;
    }

    const deletedId = deleteSheet.id;

    operationLock.current = true;
    try {
      await documents.remove(deleteSheet);
    } catch (error) {
      setMessageKind("error");
      setMessage(
        error instanceof Error ? error.message : "ไม่สามารถลบเอกสารได้",
      );
      setDocumentState((previous) => requestStockOpening(previous, false));
      return;
    } finally {
      operationLock.current = false;
    }

    setDocumentState((previous) =>
      previous.draft.id === deletedId
        ? initializeWipDraft(createNewWipSheet())
        : requestStockOpening(previous, !previous.draft.id),
    );
    if (draft.id === deletedId) setErrors({});

    if (activeView?.id === deletedId) {
      setActiveView(null);
    }

    setDeleteSheet(null);

    setMessageKind("success");
    setMessage("ลบใบรับ-จ่ายและปรับยอด Stock WIP เรียบร้อยแล้ว");
  }

  /* ---------------- render ---------------- */

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <OrganicLoadStatus {...documents} />
      {/* Page Header */}

      {tab === "form" && draft.id && (
        <DocumentEditBanner
          documentNumber={draft.doc_no || formatWipDate(draft.document_date)}
          unsaved={hasUnsavedChanges}
          disabled={busy}
          onCancel={() => {
            openSheet(createNewWipSheet());
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="บันทึกการรับ-จ่าย WIP"
        description="บันทึกรับ-จ่าย WIP ได้หลายใบต่อวัน และปรับยอด Stock WIP ต่อเนื่อง"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy}
            onCreate={handleNew}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        }
      />

      <div className="min-w-0">
        {/* Message */}

        {message && (
          <p
            role={messageKind === "error" ? "alert" : "status"}
            className={
              messageKind === "error"
                ? "text-sm text-danger"
                : "text-sm text-primary"
            }
          >
            {message}
          </p>
        )}

        {/* Form Tab */}

        {tab === "form" && (
          <div className="mt-3 min-w-0 space-y-4">
            {/* Error Summary */}

            {Object.keys(errors).length > 0 && (
              <div
                ref={errorSummaryRef}
                tabIndex={-1}
                role="alert"
                className="scroll-mt-20 rounded-lg border border-danger/30 bg-danger/5 p-4 outline-none"
              >
                <p className="font-medium text-danger">
                  กรุณาตรวจสอบข้อมูลต่อไปนี้
                </p>

                <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-danger">
                  {Object.entries(errors).map(([key, error]) => (
                    <li key={key}>{error}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Registry and date-specific opening status. */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                role={hasOpeningIssue ? "alert" : "status"}
                className={
                  hasOpeningIssue
                    ? "text-xs text-danger"
                    : "text-xs text-muted-foreground"
                }
              >
                {openingMessage}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={reloadStockOpening}
                disabled={
                  busy ||
                  loading ||
                  Boolean(loadError) ||
                  waitingForOpening ||
                  !isValidWipDate(draft.document_date)
                }
              >
                {waitingForOpening ? "กำลังโหลดยอด..." : "โหลดยอดยกมาใหม่"}
              </Button>
            </div>

            {/* Form Component */}

            <fieldset
              disabled={
                busy || loading || Boolean(loadError) || waitingForOpening
              }
              className="min-w-0"
            >
              <WipReceivingIssuingForm
                sheet={draft}
                errors={errors}
                stockReferences={undefined}
                numberReservation={numberReservation}
                disabled={
                  busy || loading || Boolean(loadError) || waitingForOpening
                }
                onNumberApply={(reservation) => {
                  if (busy || operationLock.current || loading || loadError)
                    return;
                  setDocumentState((previous) =>
                    applyWipNumberReservation(previous, reservation),
                  );
                  setMessage("");
                }}
                onChange={(nextSheet) => {
                  if (operationLock.current) return;
                  setDocumentState((previous) =>
                    changeWipDraft(previous, nextSheet),
                  );
                  setMessage("");
                }}
                onSave={handleSave}
                onReset={handleNew}
              />
            </fieldset>
          </div>
        )}

        {/* History Tab */}

        {tab === "history" && (
          <div className="mt-3 min-w-0">
            <WipReceivingIssuingHistory
              records={records}
              onEdit={handleEdit}
              onView={handleView}
              onPrint={handlePrint}
              onDelete={(sheet) => setDeleteSheet(sheet)}
            />
          </div>
        )}
      </div>

      {/* Confirm Unsaved Changes */}

      <AlertDialog
        open={pendingSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingSheet(null);
          }
        }}
      >
        <AlertDialogContent className="factory-itech-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ต้องการละทิ้งข้อมูลที่ยังไม่ได้บันทึก?
            </AlertDialogTitle>

            <AlertDialogDescription>
              คุณมีข้อมูลที่แก้ไขค้างอยู่ หากดำเนินการต่อ
              การเปลี่ยนแปลงที่ยังไม่ได้บันทึกจะหายไป
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>กลับไปแก้ไข</AlertDialogCancel>

            <AlertDialogAction
              onClick={() => {
                if (pendingSheet) {
                  openSheet(pendingSheet);
                }

                setPendingSheet(null);
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Delete */}

      {/* Confirm Backdated Create / Edit */}
      {(() => {
        const affectedCount = countAffectedLaterDocuments(records, draft);
        const isEdit = confirmSaveMode === "edit-backdated";
        return (
          <ConfirmDialog
            live
            open={confirmSaveMode !== null}
            onOpenChange={(open) => {
              if (!open) setConfirmSaveMode(null);
            }}
            title={
              isEdit
                ? "ยืนยันการแก้ไขเอกสารย้อนหลัง?"
                : "ยืนยันการสร้างเอกสารย้อนหลัง?"
            }
            description={
              deleteSheet
                ? `เมื่อลบเอกสารลงวันที่ ${formatWipDate(deleteSheet.document_date)}${
                    deleteSheet.doc_no ? ` (${deleteSheet.doc_no})` : ""
                  } ระบบจะปรับยอด Stock WIP ตามรายการที่เหลือ${
                    affectedCount > 0
                      ? ` และคำนวณยอดยกมาของเอกสารที่ตามมา ${affectedCount.toLocaleString("th-TH")} ฉบับอัตโนมัติ`
                      : ""
                  } หากการลบทำให้สต๊อกติดลบ ระบบจะไม่อนุญาตให้ลบ และไม่สามารถเรียกคืนเอกสารที่ลบสำเร็จได้จากหน้านี้`
                : ""
            }
            confirmLabel={isEdit ? "ยืนยันการแก้ไข" : "ยืนยันการบันทึก"}
            onConfirm={() => {
              setConfirmSaveMode(null);
              void executeSave();
            }}
          />
        );
      })()}

      {/* Confirm Delete (รองรับทั้งลบปกติและลบย้อนหลัง) */}
      {(() => {
        const affectedCount = deleteSheet
          ? countAffectedLaterDocuments(records, deleteSheet)
          : 0;
        const isBackdatedDelete = deleteSheet
          ? isBackdatedWipDocument(records, deleteSheet)
          : false;
        const negativeImpacts = deleteSheet
          ? findDeleteNegativeImpacts(records, deleteSheet)
          : [];
        const isBlocked = negativeImpacts.length > 0;

        return (
          <ConfirmDialog
            live
            variant="destructive"
            open={deleteSheet !== null}
            onOpenChange={(open) => {
              if (!open) setDeleteSheet(null);
            }}
            title={
              isBlocked
                ? "ลบเอกสารนี้ไม่ได้ (สต๊อกติดลบ)"
                : isBackdatedDelete
                  ? "ยืนยันการลบเอกสารย้อนหลัง?"
                  : "ยืนยันการลบเอกสาร?"
            }
            description={
              deleteSheet ? (
                isBlocked ? (
                  <span className="block space-y-2">
                    <span className="block space-y-1">
                      {negativeImpacts.map((impact) => (
                        <span
                          key={impact.itemId}
                          className="block font-medium text-danger"
                        >
                          • {impact.itemName} ({impact.nextBalance}{" "}
                          {impact.unit}) · วันที่{" "}
                          {formatWipDate(impact.documentDate)}
                          {impact.docNo ? ` (${impact.docNo})` : ""}
                        </span>
                      ))}
                    </span>

                  </span>
                ) : (
                  `ลบถาวรเอกสาร${deleteSheet.doc_no ? ` ${deleteSheet.doc_no}` : ""} วันที่ ${formatWipDate(deleteSheet.document_date)}${
                    affectedCount > 0
                      ? ` · ระบบจะคำนวณยอดยกมาให้เอกสารที่ตามมา ${affectedCount.toLocaleString("th-TH")} ฉบับอัตโนมัติ`
                      : ""
                  } (ไม่สามารถกู้คืนได้)`
                )
              ) : (
                ""
              )
            }
            cancelLabel={isBlocked ? "ปิด" : "ยกเลิก"}
            confirmLabel="ยืนยันการลบ"
            confirmDisabled={isBlocked || busy || loading || Boolean(loadError)}
            onConfirm={() => {
              if (isBlocked) return;
              void handleDeleteConfirm();
            }}
          />
        );
      })()}

      {/* View saved document */}

      <WipReceivingIssuingDetail
        sheet={activeSheet}
        onClose={() => setActiveView(null)}
        onEdit={handleEdit}
        onPrint={handlePrint}
      />
      {printSheet && (
        <WipReceivingIssuingPrint
          sheet={printSheet}
          onFinish={(error) => {
            setPrintSheet(null);
            if (error) {
              setMessageKind("error");
              setMessage(error);
            }
          }}
        />
      )}
    </div>
  );
}
