"use client";

import { useEffect, useRef, useState } from "react";

import {
  OrganicLoadStatus,
  useOrganicDocuments,
} from "../organic-documents/use-organic-documents";

import { Button } from "@/src/components/ui/button";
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
  blankWipSheet,
  calculateWipClosingBalance,
  formatWipDate,
  isValidWipDate,
  validateWipSheet,
  WIP_MASTER_ITEMS,
  WIP_QUANTITY_FIELDS,
  wipSavedDateKey,
  type WipErrors,
  type WipItemId,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";

import { WipReceivingIssuingForm } from "./wip_receiving_issuing_form";
import { WipReceivingIssuingHistory } from "./wip_receiving_issuing_history";
import { WipReceivingIssuingDetail } from "./wip_receiving_issuing_detail";

/* ---------------- types ---------------- */

type TabKey = "form" | "history";

type MessageKind = "success" | "error";

type ActiveView = {
  id: string;
  print: boolean;
};

type StockOpeningBalance = Readonly<{
  wip_item_id: WipItemId;
  wip_name: string;
  code_new: string;
  unit: (typeof WIP_MASTER_ITEMS)[number]["unit"];
  status: "CALCULATED" | "OPENING_REQUIRED";
  opening_balance: string | null;
}>;

type StockOpening =
  | {
      status: "READY";
      documentDate: string;
      openingDate: string;
      documentExists: boolean;
      source: "APPROVED_PREVIEW" | "LEDGER";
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
  applyOpening: boolean;
}>;

type WipDraftState = {
  draft: WipReceivingIssuingSheet;
  baseline: string;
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

/** Validate the selected day's opening, not the current closing balance. */
function readDocumentOpening(
  payload: unknown,
  documentDate: string,
): StockOpening {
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
  if (
    source.status !== "READY" ||
    documentDate < openingDate ||
    typeof source.document_exists !== "boolean" ||
    (source.source !== "APPROVED_PREVIEW" && source.source !== "LEDGER") ||
    !Array.isArray(source.balances) ||
    source.balances.length !== WIP_MASTER_ITEMS.length
  ) {
    return invalidStockResponse();
  }

  const balances = new Map<WipItemId, StockOpeningBalance>();
  const codes = new Set<string>();
  for (const row of source.balances as unknown[]) {
    if (!isRecord(row)) return invalidStockResponse();
    const item = WIP_MASTER_ITEMS.find(
      (master) => master.id === row.wip_item_id,
    );
    const { code_new, status, opening_balance } = row;
    if (
      !item ||
      balances.has(item.id) ||
      row.wip_name !== item.name ||
      row.unit !== item.unit ||
      typeof code_new !== "string" ||
      !code_new ||
      code_new !== code_new.trim() ||
      codes.has(code_new)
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
    codes.add(code_new);
    balances.set(item.id, {
      wip_item_id: item.id,
      wip_name: item.name,
      code_new,
      unit: item.unit,
      status,
      opening_balance,
    });
  }
  return {
    status: "READY",
    documentDate,
    openingDate,
    documentExists: source.document_exists,
    source: source.source,
    balances: WIP_MASTER_ITEMS.map(
      (item) => balances.get(item.id) ?? invalidStockResponse(),
    ),
  };
}

async function loadWipStockOpening(
  documentDate: string,
  signal: AbortSignal,
): Promise<StockOpening> {
  const params = new URLSearchParams({ document_date: documentDate });
  const response = await fetch(`${STOCK_API}?${params}`, {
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
  return readDocumentOpening(payload, documentDate);
}

// Use Bangkok's calendar date when the user creates a new document.
function createNewWipSheet(): WipReceivingIssuingSheet {
  return {
    ...blankWipSheet(),
    document_date: wipSavedDateKey(new Date().toISOString()),
  };
}

function requestStockOpening(
  state: WipDraftState,
  applyOpening: boolean,
): WipDraftState {
  const documentDate = state.draft.document_date;
  if (!isValidWipDate(documentDate)) {
    return { ...state, request: null, stock: { status: "idle" } };
  }
  return {
    ...state,
    request: { documentDate, applyOpening },
    stock: { status: "loading" },
  };
}

function initializeWipDraft(sheet: WipReceivingIssuingSheet): WipDraftState {
  const draft = structuredClone(sheet);
  return requestStockOpening(
    {
      draft,
      baseline: JSON.stringify(draft),
      request: null,
      stock: { status: "idle" },
      numberReservation: null,
    },
    !draft.id,
  );
}

/** Apply only authoritative opening quantities, never the movement or remark fields. */
function applyDocumentOpening(
  state: WipDraftState,
  opening: StockOpening,
): WipDraftState {
  if (
    opening.status !== "READY" ||
    state.draft.document_date !== opening.documentDate
  ) {
    return state;
  }
  const before = state.draft;
  const byItem = new Map(
    opening.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  const rows = before.rows.map((row) => {
    const balance = byItem.get(row.item_id);
    if (!balance) return row; // Preserve unmapped historical rows.
    return { ...row, opening_balance: balance.opening_balance ?? "" };
  });
  const draft = { ...before, rows };
  // Automatic opening on a new, otherwise untouched sheet is not a user edit.
  const cleanNew = !before.id && JSON.stringify(before) === state.baseline;
  return {
    ...state,
    draft,
    baseline: cleanNew ? JSON.stringify(draft) : state.baseline,
  };
}

/** Ignore late responses belonging to an older date or document. */
function receiveStockOpening(
  state: WipDraftState,
  request: StockOpeningRequest,
  opening: StockOpening,
): WipDraftState {
  if (
    state.request !== request ||
    state.draft.document_date !== request.documentDate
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
    activeIds.has(row.item_id) ? { ...row, opening_balance: "" } : row,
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
  const errors: WipErrors = {};
  if (!draft.id && opening.documentExists) {
    errors.document_date =
      "วันที่นี้มีใบรับ-จ่าย WIP แล้ว กรุณาเปิดแก้ไขจากประวัติ";
  }
  const byItem = new Map(
    opening.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  draft.rows.forEach((row, index) => {
    const balance = byItem.get(row.item_id);
    if (!balance) return;
    if (balance.opening_balance === null) {
      if (row.opening_balance.trim() !== "") {
        errors[`rows.${index}.opening_balance`] =
          "ยังไม่ได้ยืนยันยอดตั้งต้นของรายการนี้";
      }
      for (const field of WIP_QUANTITY_FIELDS) {
        if (field !== "opening_balance" && /[1-9]/.test(row[field])) {
          errors[`rows.${index}.${field}`] =
            "กรุณายืนยันยอดตั้งต้นก่อนบันทึกรับ-จ่ายรายการนี้";
        }
      }
      return;
    }
    const actual =
      row.opening_balance.trim() === ""
        ? null
        : calculateWipClosingBalance({
            ...row,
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

export function WipReceivingIssuingWorkspace() {
  /* ---------------- document state ---------------- */

  const documents = useOrganicDocuments<WipReceivingIssuingSheet>(
    "wip_receiving_issuing",
  );
  const { records, busy, loading, loadError } = documents;
  const [documentState, setDocumentState] = useState<WipDraftState>(() =>
    initializeWipDraft(blankWipSheet()),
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

  const [activeView, setActiveView] = useState<ActiveView | null>(null);

  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const operationLock = useRef(false);

  /* ---------------- date-specific stock opening ---------------- */

  useEffect(() => {
    if (!stockRequest) return;
    const controller = new AbortController();
    const request = stockRequest;
    void loadWipStockOpening(request.documentDate, controller.signal)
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

  function reloadStockReference() {
    if (busy || operationLock.current || stockReference.status === "loading")
      return;
    setDocumentState((previous) =>
      requestStockOpening(
        previous,
        !previous.draft.id || previous.request?.applyOpening === true,
      ),
    );
  }

  function useSelectedStockOpening() {
    if (
      busy ||
      operationLock.current ||
      stockReference.status !== "ready" ||
      stockReference.opening.status !== "READY"
    )
      return;
    const opening = stockReference.opening;
    setDocumentState((previous) => {
      if (
        previous.stock.status !== "ready" ||
        previous.stock.opening !== opening
      )
        return previous;
      return applyDocumentOpening(previous, opening);
    });
    setErrors({});
    setMessage("");
  }

  /* ---------------- derived state ---------------- */

  const waitingForOpening = stockReference.status === "loading";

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

  /* ---------------- save ---------------- */

  async function handleSave() {
    if (
      busy ||
      operationLock.current ||
      loading ||
      loadError ||
      waitingForOpening
    )
      return;
    const validationErrors = {
      ...validateWipSheet(draft),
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
      // Refresh the opening after a failed write (e.g. concurrent edits).
      // Keep user-entered values; do not silently retry a mutation.
      setDocumentState((previous) => requestStockOpening(previous, false));
    } finally {
      operationLock.current = false;
    }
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
      print: false,
    });
  }

  /* ---------------- print ---------------- */

  function handlePrint(sheet: WipReceivingIssuingSheet) {
    setActiveView({
      id: sheet.id,
      print: true,
    });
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

      <PageHeader
        title="บันทึกการรับ-จ่าย WIP"
        description="บันทึกรับ-จ่าย WIP รายวัน และปรับยอด Stock WIP อัตโนมัติ"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            createLabel="สร้างใบรับ-จ่าย WIP"
            disabled={busy}
            onCreate={handleNew}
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

            {/* Date-specific opening; never label a snapshot as live stock. */}
            <section
              aria-label="ยอดยกมา Stock WIP ตามวันที่เอกสาร"
              className="min-w-0 space-y-3 rounded-lg border bg-card p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="font-semibold text-foreground">
                    ยอดยกมา Stock WIP
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    ใช้ยอดก่อนเริ่มวันที่เอกสาร
                    ไม่รวมรายการรับ-จ่ายของใบวันเดียวกัน
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      busy ||
                      waitingForOpening ||
                      !isValidWipDate(draft.document_date)
                    }
                    onClick={reloadStockReference}
                  >
                    โหลดข้อมูลใหม่
                  </Button>
                  {stockReference.status === "ready" &&
                    stockReference.opening.status === "READY" && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={useSelectedStockOpening}
                      >
                        ใช้ยอดยกมาตามวันที่
                      </Button>
                    )}
                </div>
              </div>

              {stockReference.status === "idle" && (
                <p className="text-sm text-muted-foreground">
                  กรุณาเลือกวันที่เอกสารเพื่อโหลดยอดยกมา
                </p>
              )}
              {stockReference.status === "loading" && (
                <p role="status" className="text-sm text-muted-foreground">
                  กำลังโหลดยอดยกมา Stock WIP ตามวันที่เอกสาร…
                </p>
              )}
              {stockReference.status === "error" && (
                <p role="alert" className="text-sm text-danger">
                  {stockReference.message} ยังไม่สามารถยืนยันยอดเพื่อบันทึกได้
                </p>
              )}
              {stockReference.status === "ready" &&
                stockReference.opening.status === "SETUP_REQUIRED" && (
                  <p role="alert" className="text-sm text-danger">
                    ยังไม่สามารถยืนยันยอดตั้งต้นจากฐานข้อมูลได้
                    กรุณาโหลดข้อมูลใหม่หรือติดต่อผู้ดูแลระบบ ระบบจะไม่ใช้ยอด
                    Excel แทนยอดสต๊อกจริง และยังไม่อนุญาตให้บันทึกใบรับ-จ่าย
                  </p>
                )}
              {stockReference.status === "ready" &&
                stockReference.opening.status === "NOT_STARTED" && (
                  <p role="alert" className="text-sm text-danger">
                    วันที่เอกสารอยู่ก่อนวันเริ่มนับสต๊อก{" "}
                    {formatWipDate(stockReference.opening.openingDate)}
                    ไม่สามารถบันทึกหรือแก้ไขเอกสารก่อนวันเริ่มนับได้
                  </p>
                )}
              {stockReference.status === "ready" &&
                stockReference.opening.status === "READY" && (
                  <div className="space-y-1">
                    {stockReference.opening.source === "APPROVED_PREVIEW" && (
                      <p role="status" className="text-sm text-warning">
                        ยอดตั้งต้นที่ยืนยันจากเอกสารเดิม
                        ระบบจะสร้างยอดตั้งต้นและบันทึก Stock
                        อัตโนมัติเมื่อบันทึกใบรับ-จ่ายสำเร็จครั้งแรก
                      </p>
                    )}
                    {stockReference.opening.source === "LEDGER" && (
                      <p
                        role="status"
                        className="text-sm font-medium text-foreground"
                      >
                        ยอดจากรายการเคลื่อนไหว Stock WIP ในฐานข้อมูล
                      </p>
                    )}
                    <p role="status" className="text-sm text-muted-foreground">
                      ยอดยกมาวันที่{" "}
                      {formatWipDate(stockReference.opening.documentDate)} ·
                      ยืนยันแล้ว{" "}
                      {
                        stockReference.opening.balances.filter(
                          (balance) => balance.status === "CALCULATED",
                        ).length
                      }
                      /{stockReference.opening.balances.length} รายการ
                    </p>
                    {stockReference.opening.balances.some(
                      (balance) => balance.status === "OPENING_REQUIRED",
                    ) && (
                      <p className="text-sm text-warning">
                        ยังไม่ยืนยันยอดตั้งต้น:{" "}
                        {stockReference.opening.balances
                          .filter(
                            (balance) => balance.status === "OPENING_REQUIRED",
                          )
                          .map((balance) => balance.wip_name)
                          .join(", ")}
                        {
                          " · ไม่ถือเป็นยอดศูนย์และยังบันทึกรับ-จ่ายรายการเหล่านี้ไม่ได้"
                        }
                      </p>
                    )}
                    {!draft.id && stockReference.opening.documentExists && (
                      <p role="alert" className="text-sm text-danger">
                        วันที่นี้มีเอกสารแล้ว
                        กรุณาเปิดแก้ไขจากประวัติแทนการสร้างใบซ้ำ
                      </p>
                    )}
                  </div>
                )}
              <p className="text-xs text-muted-foreground">
                ใบใหม่และการเปลี่ยนวันที่จะโหลดยอดตามวันที่โดยอัตโนมัติ
                เมื่อเปิดใบเดิม สามารถกดใช้ยอดยกมาตามวันที่เพื่อปรับเฉพาะยอดยกมา
                ระบบจะไม่เปลี่ยนข้อมูลรับ-จ่ายหรือหมายเหตุ และจะปรับ Stock
                เมื่อบันทึกสำเร็จเท่านั้น
              </p>
            </section>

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
                disabled={busy || loading || Boolean(loadError) || waitingForOpening}
                onNumberApply={(reservation) => {
                  if (busy || operationLock.current || loading || loadError) return;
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

      <AlertDialog
        open={deleteSheet !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteSheet(null);
          }
        }}
      >
        <AlertDialogContent className="factory-itech-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>ต้องการลบแบบบันทึกนี้หรือไม่?</AlertDialogTitle>

            <AlertDialogDescription>
              เอกสารนี้จะไม่แสดงในประวัติ และระบบจะปรับยอด Stock WIP
              ตามรายการที่เหลือโดยอัตโนมัติ
              ไม่สามารถเรียกคืนเอกสารจากสถานะปัจจุบันได้
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>

            <AlertDialogAction
              disabled={busy || loading || Boolean(loadError)}
              onClick={() => void handleDeleteConfirm()}
            >
              ยืนยันการลบ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* View / Print Modal */}

      <WipReceivingIssuingDetail
        sheet={activeSheet}
        print={activeView?.print ?? false}
        onClose={() => setActiveView(null)}
        onEdit={handleEdit}
        onPrint={handlePrint}
      />
    </div>
  );
}
