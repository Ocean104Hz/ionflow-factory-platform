"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  PackagePlus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";

import { PageHeader } from "@/src/components/factory/patterns";
import { Alert, AlertDescription, AlertTitle } from "@/src/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/src/components/ui/alert-dialog";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";

import {
  STOCK_MATERIAL_FF_LEGACY_REPORT_YEAR_BE,
  filterStockMaterialRows,
  blankStockMaterialDaily,
  blankStockMaterialSummary,
  isStockMaterialReportYear,
  isValidStockMaterialNumber,
  resolveStockMaterialReportPeriod,
  stockMaterialReportDateForDay,
  stockMaterialReportPeriodKey,
  STOCK_MATERIAL_FF_DAILY_FIELDS,
  STOCK_MATERIAL_FF_SUMMARY_FIELDS,
  stockMaterialRowRef,
  type StockMaterialCreateInput,
  type StockMaterialDailyEntry,
  type StockMaterialDailyField,
  type StockMaterialReportPeriodRef,
  type StockMaterialReportSheet,
  type StockMaterialRow,
  type StockMaterialRowRef,
  type StockMaterialSummaryField,
  type StockMaterialValidationErrors,
} from "./stock_remaining_materials_ff_domain";
import { StockRemainingMaterialsFfCreateForm } from "./stock_remaining_materials_ff_create_form";
import { StockRemainingMaterialsFfDailyDetail } from "./stock_remaining_materials_ff_daily_detail";
import {
  StockMaterialReportFilters,
  type StockMaterialReportFilterValues,
} from "./stock_remaining_materials_ff_filters";
import { StockRemainingMaterialsFfSummary } from "./stock_remaining_materials_ff_summary";
import { StockRemainingMaterialsFfTable } from "./stock_remaining_materials_ff_table";
import {
  StockRemainingMaterialsFfImportDialog,
  type StockRemainingMaterialsFfImportResult,
} from "./import/stock_remaining_materials_ff_import_dialog";

/**
 * Remaining Materials FF: saved monthly snapshots from the database.
 * Edits remain in a separate draft until the user saves the entire change set.
 * Do not import mock rows or recalculate Excel values automatically.
 */

const MATERIAL_API = "/api/stock/remaining-materials-ff";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_CHANGED_ROWS = 2000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LOAD_FAILED = "ไม่สามารถโหลดข้อมูลวัสดุคงเหลือจากฐานข้อมูลได้";
const INVALID_RESPONSE = "รูปแบบข้อมูลจาก API ไม่ถูกต้อง";
const UNCERTAIN_SAVE =
  "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาตรวจสอบข้อมูลล่าสุดก่อนบันทึกซ้ำ";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const DEFAULT_REPORT_FILTERS: StockMaterialReportFilterValues = {
  period: {
    report_year_be: STOCK_MATERIAL_FF_LEGACY_REPORT_YEAR_BE,
    sheet_name: "JAN",
  },
  search: "",
};
type MaterialSnapshot = { sheet: StockMaterialReportSheet; revision: string };

function blankReportSheet(
  period: StockMaterialReportPeriodRef,
): StockMaterialReportSheet {
  return {
    id: stockMaterialReportPeriodKey(period),
    period: { ...period },
    source_sheet_name: period.sheet_name,
    rows: [],
    created_at: "",
    updated_at: "",
  };
}

function dateInReportPeriod(
  date: string,
  period: StockMaterialReportPeriodRef,
): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    resolveStockMaterialReportPeriod(period.report_year_be, period.sheet_name) !== null &&
    stockMaterialReportDateForDay(period, Number(date.slice(-2))) === date
  );
}

function patchReportRow(
  sheet: StockMaterialReportSheet,
  ref: StockMaterialRowRef,
  patch: (row: StockMaterialRow) => StockMaterialRow,
): StockMaterialReportSheet {
  return {
    ...sheet,
    rows: sheet.rows.map((row) =>
      stockMaterialRowRef(row) === ref ? patch(row) : row,
    ),
  };
}

class MaterialApiError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "MaterialApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value)
  );
}

function isNullableText(value: unknown): boolean {
  return value === null || isText(value);
}

function exactFields(
  value: Record<string, unknown>,
  fields: readonly string[],
) {
  return (
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

function hasNumericTextFields(value: unknown, fields: readonly string[]) {
  return (
    isRecord(value) &&
    exactFields(value, fields) &&
    fields.every((field) => {
      const cell = value[field];
      return isText(cell) && isValidStockMaterialNumber(cell);
    })
  );
}

function isMaterialRow(value: unknown): value is StockMaterialRow {
  if (!isRecord(value) || !isRecord(value.item)) return false;
  const item = value.item;
  const itemFields = ["source_row", "no", "category", "code", "name", "unit"];
  if (item.client_id !== undefined) itemFields.push("client_id");

  return (
    exactFields(value, [
      "item",
      "summary",
      "remark",
      "safety_stock",
      "daily",
    ]) &&
    exactFields(item, itemFields) &&
    typeof item.source_row === "number" &&
    Number.isSafeInteger(item.source_row) &&
    (item.client_id === undefined
      ? item.source_row >= 6
      : isText(item.client_id) &&
        UUID_PATTERN.test(item.client_id) &&
        item.source_row === 0 &&
        item.no === null) &&
    (item.no === null ||
      (typeof item.no === "number" &&
        Number.isSafeInteger(item.no) &&
        item.no >= 1)) &&
    isNullableText(item.category) &&
    isNullableText(item.code) &&
    isText(item.name) &&
    Boolean(item.name.trim()) &&
    isNullableText(item.unit) &&
    isText(value.remark) &&
    isText(value.safety_stock) &&
    hasNumericTextFields(value.summary, STOCK_MATERIAL_FF_SUMMARY_FIELDS) &&
    Array.isArray(value.daily) &&
    value.daily.length <= 31 &&
    value.daily.every(
      (entry: unknown) =>
        isRecord(entry) &&
        exactFields(entry, ["date", "values"]) &&
        isText(entry.date) &&
        hasNumericTextFields(entry.values, STOCK_MATERIAL_FF_DAILY_FIELDS),
    )
  );
}

function isSheetTimestamp(value: unknown): boolean {
  return isText(value) && (value === "" || Number.isFinite(Date.parse(value)));
}

function isMaterialSheet(
  value: unknown,
  period: StockMaterialReportPeriodRef,
): value is StockMaterialReportSheet {
  return (
    isRecord(value) &&
    isRecord(value.period) &&
    exactFields(value.period, ["report_year_be", "sheet_name"]) &&
    value.period.report_year_be === period.report_year_be &&
    value.period.sheet_name === period.sheet_name &&
    value.id === stockMaterialReportPeriodKey(period) &&
    value.source_sheet_name === period.sheet_name &&
    isSheetTimestamp(value.created_at) &&
    isSheetTimestamp(value.updated_at) &&
    Array.isArray(value.rows) &&
    value.rows.every(isMaterialRow)
  );
}

function validateReportSheet(
  sheet: StockMaterialReportSheet,
): StockMaterialValidationErrors {
  const errors: StockMaterialValidationErrors = {};
  if (
    !resolveStockMaterialReportPeriod(
      sheet.period.report_year_be,
      sheet.period.sheet_name,
    ) ||
    sheet.id !== stockMaterialReportPeriodKey(sheet.period) ||
    sheet.source_sheet_name !== sheet.period.sheet_name
  ) {
    errors.period = "งวดรายงานไม่ตรงกัน";
    return errors;
  }
  const refs = new Set<StockMaterialRowRef>();
  for (const row of sheet.rows) {
    const ref = stockMaterialRowRef(row);
    const key = `row.${ref}`;
    if (refs.has(ref)) errors[`${key}.duplicate`] = "รายการวัสดุซ้ำ";
    refs.add(ref);
    if (!isMaterialRow(row)) errors[key] = "ข้อมูลวัสดุไม่ถูกต้อง";
    const dates = new Set<string>();
    for (const entry of row.daily) {
      if (!dateInReportPeriod(entry.date, sheet.period) || dates.has(entry.date)) {
        errors[`${key}.daily.${entry.date}`] = "วันที่ไม่ตรงกับงวดหรือมีวันที่ซ้ำ";
      }
      dates.add(entry.date);
      for (const field of STOCK_MATERIAL_FF_DAILY_FIELDS) {
        if (!isValidStockMaterialNumber(entry.values[field])) {
          errors[`${key}.daily.${entry.date}.${field}`] = "ตัวเลขไม่ถูกต้อง";
        }
      }
    }
    for (const field of STOCK_MATERIAL_FF_SUMMARY_FIELDS) {
      if (!isValidStockMaterialNumber(row.summary[field])) {
        errors[`${key}.summary.${field}`] = "ตัวเลขไม่ถูกต้อง";
      }
    }
  }
  return errors;
}

/** Construct one new draft row using the real report period, never a fake legacy date. */
function createReportMaterialRow(
  period: StockMaterialReportPeriodRef,
  input: StockMaterialCreateInput,
  clientId: string,
): StockMaterialRow {
  if (
    !UUID_PATTERN.test(clientId) ||
    ![
      input.category,
      input.code,
      input.name,
      input.unit,
      input.remark,
      input.safety_stock,
    ].every(isText) ||
    !input.name.trim() ||
    !input.unit.trim()
  ) {
    throw new MaterialApiError("กรุณาระบุชื่อวัสดุและหน่วยนับให้ถูกต้อง");
  }
  // Preserve numeric text and blank cells. No summary calculation is performed.
  const summary = input.summary === undefined
    ? blankStockMaterialSummary()
    : input.summary;
  if (!hasNumericTextFields(summary, STOCK_MATERIAL_FF_SUMMARY_FIELDS)) {
    throw new MaterialApiError("ยอดสรุปไม่ถูกต้อง");
  }
  const sourceDaily: readonly StockMaterialDailyEntry[] = input.daily === undefined
    ? []
    : Array.isArray(input.daily)
      ? input.daily
      : [input.daily];
  const dates = new Set<string>();
  const daily: StockMaterialDailyEntry[] = [];
  for (const entry of sourceDaily) {
    if (
      !isRecord(entry) ||
      !isText(entry.date) ||
      !dateInReportPeriod(entry.date, period) ||
      dates.has(entry.date) ||
      !hasNumericTextFields(entry.values, STOCK_MATERIAL_FF_DAILY_FIELDS)
    ) {
      throw new MaterialApiError("วันที่หรือยอดรับ-จ่ายรายวันไม่ถูกต้อง");
    }
    dates.add(entry.date);
    daily.push({ date: entry.date, values: { ...entry.values } });
  }
  daily.sort((a, b) => a.date.localeCompare(b.date));
  const row: StockMaterialRow = {
    item: {
      source_row: 0,
      client_id: clientId,
      no: null,
      category: input.category.trim() || null,
      code: input.code.trim() || null,
      name: input.name.trim(),
      unit: input.unit.trim(),
    },
    summary: { ...summary },
    remark: input.remark,
    safety_stock: input.safety_stock,
    daily,
  };
  if (
    Object.keys(
      validateReportSheet({ ...blankReportSheet(period), rows: [row] }),
    ).length > 0
  ) {
    throw new MaterialApiError("ข้อมูลวัสดุไม่ถูกต้อง");
  }
  return row;
}

/** Patch only the addressed date/cell, including intermediate invalid input. */
function patchReportDaily(
  sheet: StockMaterialReportSheet,
  rowRef: StockMaterialRowRef,
  date: string,
  field: StockMaterialDailyField,
  value: string,
): StockMaterialReportSheet {
  if (
    !dateInReportPeriod(date, sheet.period) ||
    !STOCK_MATERIAL_FF_DAILY_FIELDS.includes(field)
  ) {
    return sheet;
  }
  return patchReportRow(sheet, rowRef, (row) => {
    const existing = row.daily.find((entry) => entry.date === date);
    const updated: StockMaterialDailyEntry = {
      date,
      values: { ...(existing?.values ?? blankStockMaterialDaily()), [field]: value },
    };
    return {
      ...row,
      daily: existing
        ? row.daily.map((entry) => entry.date === date ? updated : entry)
        : [...row.daily, updated].sort((a, b) => a.date.localeCompare(b.date)),
    };
  });
}

function readApiSnapshot(
  payload: unknown,
  period: StockMaterialReportPeriodRef,
  writing = false,
): MaterialSnapshot {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    !isText(payload.revision) ||
    !/^[a-f0-9]{64}$/.test(payload.revision) ||
    !isMaterialSheet(payload.sheet, period) ||
    Object.keys(validateReportSheet(payload.sheet)).length > 0
  ) {
    throw new MaterialApiError(
      writing ? UNCERTAIN_SAVE : INVALID_RESPONSE,
      writing,
    );
  }
  return { sheet: payload.sheet, revision: payload.revision };
}

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));
    const token = cookie
      ? decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1))
      : "";
    if (token) return token;
  } catch {
    // Do not send a write request without the CSRF cookie.
  }
  throw new MaterialApiError("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}

async function requestMaterialJson(
  url: string,
  init: RequestInit,
  writing: boolean,
): Promise<unknown> {
  let response: Response;
  try {
    response = await businessFetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new MaterialApiError(writing ? UNCERTAIN_SAVE : LOAD_FAILED, writing);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const reloadRequired =
      writing &&
      (response.ok ||
        response.status >= 500 ||
        [401, 403, 404, 409].includes(response.status));
    const message =
      response.status === 401 || response.status === 403
        ? "กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์การใช้งาน"
        : isRecord(payload) && typeof payload.message === "string"
          ? payload.message
          : writing
            ? UNCERTAIN_SAVE
            : LOAD_FAILED;
    throw new MaterialApiError(message, reloadRequired);
  }
  return payload;
}

async function loadMaterialSheet(
  period: StockMaterialReportPeriodRef,
  signal: AbortSignal,
): Promise<MaterialSnapshot> {
  const params = new URLSearchParams({
    report_year_be: String(period.report_year_be),
    sheet_name: period.sheet_name,
  });
  const payload = await requestMaterialJson(
    `${MATERIAL_API}?${params}`,
    { signal },
    false,
  );
  return readApiSnapshot(payload, period);
}

async function loadReportYears(signal: AbortSignal): Promise<number[]> {
  const payload = await requestMaterialJson(
    `${MATERIAL_API}?action=list_years`,
    { signal },
    false,
  );
  if (!isRecord(payload) || !Array.isArray(payload.years)) {
    throw new MaterialApiError("รูปแบบรายการปีรายงานไม่ถูกต้อง");
  }
  const years: unknown[] = payload.years;
  if (
    !years.every(isStockMaterialReportYear) ||
    new Set(years).size !== years.length
  ) {
    throw new MaterialApiError("รูปแบบรายการปีรายงานไม่ถูกต้อง");
  }
  return [...years].sort((a, b) => b - a);
}

// Compare only business data; do not depend on object key ordering or timestamps.
function materialRowSignature(row: StockMaterialRow): string {
  const { item, summary, remark, safety_stock: safetyStock, daily } = row;
  return JSON.stringify([
    item.source_row,
    item.client_id ?? null,
    item.no,
    item.category,
    item.code,
    item.name,
    item.unit,
    STOCK_MATERIAL_FF_SUMMARY_FIELDS.map((field) => summary[field]),
    remark,
    safetyStock,
    [...daily]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((entry) => [
        entry.date,
        STOCK_MATERIAL_FF_DAILY_FIELDS.map((field) => entry.values[field]),
      ]),
  ]);
}

function rowsByRef(rows: readonly StockMaterialRow[]) {
  return new Map(
    rows.map((row) => [stockMaterialRowRef(row), materialRowSignature(row)]),
  );
}

function changedMaterialRows(
  saved: StockMaterialReportSheet,
  draft: StockMaterialReportSheet,
  deleteRefs: readonly StockMaterialRowRef[],
) {
  if (saved.id !== draft.id) throw new MaterialApiError("เดือนรายงานไม่ตรงกัน");
  const previous = rowsByRef(saved.rows);
  const current = rowsByRef(draft.rows);
  const deleting = new Set(deleteRefs);
  // A missing row is never enough to authorize deletion. Each removed saved
  // row must have been explicitly selected by the user in this draft.
  if (
    previous.size !== saved.rows.length ||
    current.size !== draft.rows.length ||
    deleting.size !== deleteRefs.length ||
    deleteRefs.some((ref) => !previous.has(ref) || current.has(ref)) ||
    [...previous.keys()].some(
      (ref) => !current.has(ref) && !deleting.has(ref),
    )
  ) {
    throw new MaterialApiError("รายการวัสดุไม่ถูกต้อง กรุณาตรวจสอบฉบับร่าง");
  }
  return draft.rows.filter((row) => {
    const key = stockMaterialRowRef(row);
    return previous.get(key) !== current.get(key);
  });
}

async function persistMaterialSheet(
  saved: MaterialSnapshot,
  draft: StockMaterialReportSheet,
  deleteRefs: readonly StockMaterialRowRef[],
  confirmHardDelete: boolean,
): Promise<MaterialSnapshot> {
  const changes = changedMaterialRows(saved.sheet, draft, deleteRefs);
  if (deleteRefs.length > 0 && !confirmHardDelete) {
    throw new MaterialApiError("กรุณายืนยันการลบวัสดุถาวรก่อนบันทึก");
  }
  if (changes.length === 0 && deleteRefs.length === 0) return saved;
  const body = JSON.stringify({
    action: "save_sheet",
    period: draft.period,
    expected_revision: saved.revision,
    changes,
    ...(deleteRefs.length > 0
      ? { delete_refs: deleteRefs, confirm_hard_delete: true }
      : {}),
  });
  if (
    changes.length + deleteRefs.length > MAX_CHANGED_ROWS ||
    new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES
  ) {
    throw new MaterialApiError(
      "ข้อมูลที่แก้ไขเกินขนาดที่รองรับ (2,000 แถว หรือ 4 MiB) กรุณาลดจำนวนรายการก่อนบันทึก",
    );
  }
  const payload = await requestMaterialJson(
    MATERIAL_API,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": getCsrfToken(),
      },
      body,
    },
    true,
  );
  const snapshot = readApiSnapshot(payload, draft.period, true);
  if (
    deleteRefs.length > 0 &&
    (!isRecord(payload) || payload.deleted !== deleteRefs.length)
  ) {
    throw new MaterialApiError(UNCERTAIN_SAVE, true);
  }
  const expected = rowsByRef(draft.rows);
  const actual = rowsByRef(snapshot.sheet.rows);
  if (
    expected.size !== actual.size ||
    [...expected].some(([key, signature]) => actual.get(key) !== signature)
  ) {
    throw new MaterialApiError(UNCERTAIN_SAVE, true);
  }
  return snapshot;
}

type WorkspaceNotice = {
  tone: "success" | "error" | "info" | "draft";
  text: string;
};

function copyFilters(
  filters: StockMaterialReportFilterValues,
): StockMaterialReportFilterValues {
  return {
    search: filters.search,
    period: { ...filters.period },
  };
}

function periodLabel(period: StockMaterialReportPeriodRef): string {
  const resolved = resolveStockMaterialReportPeriod(
    period.report_year_be,
    period.sheet_name,
  );
  if (!resolved) throw new MaterialApiError("งวดรายงานไม่ถูกต้อง");
  return resolved.kind === "CARRYOVER"
    ? `${resolved.label} (ปีรายงาน ${resolved.report_year_be})`
    : resolved.label;
}

export function StockRemainingMaterialsFfWorkspace() {
  const [savedSnapshot, setSavedSnapshot] = useState<MaterialSnapshot | null>(
    null,
  );
  const [draft, setDraft] = useState<StockMaterialReportSheet>(() =>
    blankReportSheet(DEFAULT_REPORT_FILTERS.period),
  );
  const [loadPeriod, setLoadPeriod] = useState<StockMaterialReportPeriodRef>(() => ({
    ...DEFAULT_REPORT_FILTERS.period,
  }));
  const [loadState, setLoadState] = useState({ loading: true, error: "" });
  const [yearVersion, setYearVersion] = useState(0);
  const [yearResult, setYearResult] = useState<{
    version: number;
    years: number[];
    error: string;
  } | null>(null);
  const yearStatus = yearResult?.version === yearVersion ? yearResult : null;
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const loadLock = useRef(true);
  const activePeriodKeyRef = useRef(
    stockMaterialReportPeriodKey(DEFAULT_REPORT_FILTERS.period),
  );
  const saveLock = useRef(false);
  // The modal owns the import request; the workspace must not write or switch
  // periods until the modal releases this lock.
  const importLock = useRef(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [filters, setFilters] = useState<StockMaterialReportFilterValues>(() =>
    copyFilters(DEFAULT_REPORT_FILTERS),
  );
  const [selectedDailyRowRef, setSelectedDailyRowRef] =
    useState<StockMaterialRowRef | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [deleteRefs, setDeleteRefs] = useState<StockMaterialRowRef[]>([]);
  const [confirmDeleteSaveOpen, setConfirmDeleteSaveOpen] = useState(false);
  const [pendingFilters, setPendingFilters] =
    useState<StockMaterialReportFilterValues | null>(null);
  const [errors, setErrors] = useState<StockMaterialValidationErrors>({});
  const [notice, setNotice] = useState<WorkspaceNotice | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement>(null);

  const savedSheet = savedSnapshot?.sheet;
  const hasUnsavedChanges = useMemo(
    () =>
      Boolean(
        savedSheet &&
        (deleteRefs.length > 0 ||
          JSON.stringify(draft.rows) !== JSON.stringify(savedSheet.rows)),
      ),
    [deleteRefs.length, draft.rows, savedSheet],
  );
  const busy = loadState.loading || isSaving || isImportOpen;
  const readOnly =
    busy || Boolean(loadState.error) || refreshRequired || !savedSnapshot;
  const pendingDeletedRows = useMemo(() => {
    const deleting = new Set(deleteRefs);
    return (savedSheet?.rows ?? []).filter((row) =>
      deleting.has(stockMaterialRowRef(row)),
    );
  }, [deleteRefs, savedSheet]);
  const reloadPending =
    pendingFilters !== null &&
    stockMaterialReportPeriodKey(pendingFilters.period) ===
      stockMaterialReportPeriodKey(filters.period);
  const visibleRows = useMemo(() => {
    const filtered = filterStockMaterialRows(draft.rows, filters.search);
    // Show manually added materials first; preserve existing row order.
    return [
      ...filtered.filter((row) => row.item.client_id !== undefined),
      ...filtered.filter((row) => row.item.client_id === undefined),
    ];
  }, [draft.rows, filters.search]);
  const selectedDailyRow =
    selectedDailyRowRef === null
      ? undefined
      : draft.rows.find(
          (row) => stockMaterialRowRef(row) === selectedDailyRowRef,
        );
  const errorEntries = Object.entries(errors);
  const errorCount = errorEntries.length;
  const canOpenImport =
    !readOnly &&
    !hasUnsavedChanges &&
    !isCreateOpen &&
    !selectedDailyRow &&
    !pendingFilters &&
    !confirmDeleteSaveOpen;

  useEffect(() => {
    if (errorCount > 0) {
      errorSummaryRef.current?.focus();
    }
  }, [errorCount]);

  useEffect(() => {
    const controller = new AbortController();
    void loadReportYears(controller.signal)
      .then((years) => {
        if (!controller.signal.aborted) setYearResult({ version: yearVersion, years, error: "" });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setYearResult((previous) => ({
            version: yearVersion,
            years: previous?.years ?? [],
            error: error instanceof Error ? error.message : "ไม่สามารถโหลดรายการปีรายงานได้",
          }));
        }
      });
    return () => controller.abort();
  }, [yearVersion]);

  useEffect(() => {
    const controller = new AbortController();
    void loadMaterialSheet(loadPeriod, controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        setSavedSnapshot(snapshot);
        setDraft(structuredClone(snapshot.sheet));
        setDeleteRefs([]);
        setConfirmDeleteSaveOpen(false);
        setLoadState({ loading: false, error: "" });
        setRefreshRequired(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadState({
          loading: false,
          error:
            error instanceof MaterialApiError ? error.message : LOAD_FAILED,
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) loadLock.current = false;
      });
    return () => controller.abort();
  }, [loadPeriod]);

  useEffect(() => {
    if (!hasUnsavedChanges && !isSaving && !isImportOpen) return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedChanges, isSaving, isImportOpen]);

  function openPeriod(
    nextFilters: StockMaterialReportFilterValues,
    refreshYears = false,
  ) {
    if (loadLock.current || saveLock.current || importLock.current) return;
    loadLock.current = true;
    activePeriodKeyRef.current = stockMaterialReportPeriodKey(nextFilters.period);
    setFilters(copyFilters(nextFilters));
    setDraft(blankReportSheet(nextFilters.period));
    setSavedSnapshot(null);
    setLoadState({ loading: true, error: "" });
    setRefreshRequired(false);
    setSelectedDailyRowRef(null);
    setIsCreateOpen(false);
    setPendingFilters(null);
    setDeleteRefs([]);
    setConfirmDeleteSaveOpen(false);
    setErrors({});
    setNotice(null);
    setLoadPeriod({ ...nextFilters.period });
    if (refreshYears) setYearVersion((version) => version + 1);
  }

  function handleOpenImport() {
    if (
      !canOpenImport ||
      loadLock.current ||
      saveLock.current ||
      importLock.current
    ) {
      return;
    }
    importLock.current = true;
    setIsImportOpen(true);
  }

  function closeImport() {
    importLock.current = false;
    setIsImportOpen(false);
  }

  function handleImported(result: StockRemainingMaterialsFfImportResult) {
    if (!importLock.current) return;

    // Option A: preserve the selected report period and search. Reload the
    // committed data and available years instead of trusting preview rows.
    closeImport();
    openPeriod(filters, true);
    setNotice({
      tone: "success",
      text:
        `นำเข้า Excel ปี พ.ศ. ${result.report_year_be} สำเร็จ ` +
        `${result.imported.toLocaleString("th-TH")} รายการ จาก ` +
        `${result.sheets.length.toLocaleString("th-TH")} ชีต ` +
        `· สร้างหน่วยนับใหม่ ${result.created_units.length.toLocaleString("th-TH")} หน่วย ` +
        `· โหลดข้อมูลใหม่ในงวดเดิม (${periodLabel(filters.period)}) โดยไม่เปลี่ยนตัวกรอง`,
    });
  }

  function handleImportReloadRequired(message: string) {
    if (!importLock.current) return;

    // A lost response might follow a committed transaction. Invalidate the
    // old revision immediately, even if the dialog remains open.
    setSavedSnapshot(null);
    setRefreshRequired(true);
    setNotice({
      tone: "error",
      text: `${message} กรุณาปิดหน้าต่างนำเข้าและโหลดข้อมูลใหม่ก่อนดำเนินการต่อ`,
    });
  }

  function reloadSheet() {
    if (
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      isCreateOpen ||
      confirmDeleteSaveOpen ||
      selectedDailyRow
    )
      return;
    if (hasUnsavedChanges) {
      setPendingFilters(copyFilters(filters));
      return;
    }
    openPeriod(filters, true);
  }

  function handleFiltersChange(nextFilters: StockMaterialReportFilterValues) {
    if (
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      isCreateOpen ||
      pendingFilters ||
      confirmDeleteSaveOpen
    ) {
      return;
    }
    if (
      !resolveStockMaterialReportPeriod(
        nextFilters.period.report_year_be,
        nextFilters.period.sheet_name,
      )
    ) return;
    const currentKey = stockMaterialReportPeriodKey(filters.period);
    const nextKey = stockMaterialReportPeriodKey(nextFilters.period);

    // Searching within the same sheet must not discard unsaved edits.
    if (currentKey === nextKey) {
      setFilters(copyFilters(nextFilters));
      setSelectedDailyRowRef(null);
      return;
    }

    if (hasUnsavedChanges) {
      setPendingFilters(copyFilters(nextFilters));
      return;
    }

    openPeriod(nextFilters, refreshRequired);
  }

  function handleSummaryChange(
    rowRef: StockMaterialRowRef,
    field: StockMaterialSummaryField,
    value: string,
  ) {
    if (readOnly || loadLock.current || saveLock.current || importLock.current) return;
    setDraft((current) =>
      current.id === draft.id
        ? patchReportRow(current, rowRef, (row) => ({
            ...row,
            summary: { ...row.summary, [field]: value },
          }))
        : current,
    );
    setErrors({});
    setNotice(null);
  }

  function handleRemarkChange(rowRef: StockMaterialRowRef, value: string) {
    if (readOnly || loadLock.current || saveLock.current || importLock.current) return;
    setDraft((current) =>
      current.id === draft.id
        ? patchReportRow(current, rowRef, (row) => ({ ...row, remark: value }))
        : current,
    );
    setErrors({});
    setNotice(null);
  }

  function handleSafetyStockChange(rowRef: StockMaterialRowRef, value: string) {
    if (readOnly || loadLock.current || saveLock.current || importLock.current) return;
    setDraft((current) =>
      current.id === draft.id
        ? patchReportRow(current, rowRef, (row) => ({ ...row, safety_stock: value }))
        : current,
    );
    setErrors({});
    setNotice(null);
  }

  function handleDailyChange(
    rowRef: StockMaterialRowRef,
    date: string,
    field: StockMaterialDailyField,
    value: string,
  ) {
    if (readOnly || loadLock.current || saveLock.current || importLock.current) return;
    if (
      activePeriodKeyRef.current !== draft.id ||
      !dateInReportPeriod(date, draft.period)
    ) return;
    setDraft((current) =>
      current.id === draft.id
        ? patchReportDaily(current, rowRef, date, field, value)
        : current,
    );
    setErrors({});
    setNotice(null);
  }

  function handleCreateMaterial(input: StockMaterialCreateInput): boolean {
    if (
      readOnly ||
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      !isCreateOpen ||
      activePeriodKeyRef.current !== draft.id
    ) return false;
    try {
      // Generate an identity, not a counterfeit Excel source_row.
      const clientId = crypto.randomUUID();
      if (draft.rows.some((row) => stockMaterialRowRef(row) === clientId)) {
        return false;
      }
      const createdRow = createReportMaterialRow(draft.period, input, clientId);
      const dailyCount = createdRow.daily.length;
      const dailyNotice =
        dailyCount > 0
          ? `เพิ่มรายละเอียดรับ-จ่ายรายวัน ${dailyCount} วันแล้ว เปิดดูได้จากปุ่ม “ดูรายวัน” · `
          : "";

      setDraft((current) =>
        current.id === draft.id &&
        !current.rows.some((row) => stockMaterialRowRef(row) === clientId)
          ? { ...current, rows: [...current.rows, createdRow] }
          : current,
      );
      // Clear search so the new item is visible at the top of the table.
      setFilters((current) => ({ ...current, search: "" }));
      setSelectedDailyRowRef(null);
      setErrors({});
      setNotice({
        tone: "draft",
        text:
          `เพิ่มวัสดุ “${input.name.trim()}” ใน${periodLabel(draft.period)}แล้ว ` +
          dailyNotice +
          "ยอดสรุปรายเดือนเริ่มเป็นช่องว่างและยังแก้ไขได้ในตารางหลัก กรุณากดบันทึกข้อมูลเพื่อจัดเก็บลงฐานข้อมูล",
      });
      return true;
    } catch {
      // The form will keep its values and display an error.
      return false;
    }
  }

  function stageDeleteMaterial(rowRef: StockMaterialRowRef) {
    if (
      readOnly ||
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      !savedSheet ||
      pendingFilters ||
      confirmDeleteSaveOpen ||
      isCreateOpen
    ) {
      return;
    }
    if (!draft.rows.some((row) => stockMaterialRowRef(row) === rowRef)) return;

    const isSaved = savedSheet.rows.some(
      (row) => stockMaterialRowRef(row) === rowRef,
    );
    if (isSaved) {
      setDeleteRefs((current) =>
        current.includes(rowRef) ? current : [...current, rowRef],
      );
    }
    setDraft((current) => ({
      ...current,
      rows: current.rows.filter((row) => stockMaterialRowRef(row) !== rowRef),
    }));
    setSelectedDailyRowRef(null);
    setErrors({});
    setNotice({
      tone: "draft",
      text: isSaved
        ? "นำวัสดุออกจากฉบับร่างแล้ว ระบบจะลบข้อมูลถาวรเมื่อยืนยันการบันทึกเท่านั้น"
        : "นำวัสดุที่ยังไม่ได้บันทึกออกจากฉบับร่างแล้ว ไม่มีข้อมูลในฐานข้อมูลถูกลบ",
    });
  }

  function handleDiscard() {
    if (
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      confirmDeleteSaveOpen
    ) return;
    if (!savedSheet) {
      setNotice({
        tone: "error",
        text: "ไม่พบข้อมูลที่บันทึกไว้สำหรับเดือนนี้",
      });
      return;
    }

    setDraft(structuredClone(savedSheet));
    setDeleteRefs([]);
    setConfirmDeleteSaveOpen(false);
    setSelectedDailyRowRef(null);
    setIsCreateOpen(false);
    setErrors({});
    setNotice({
      tone: "info",
      text: "ยกเลิกการแก้ไขแล้ว ข้อมูลกลับไปเป็นฉบับล่าสุดที่โหลดจากฐานข้อมูล",
    });
  }

  async function handleSave(confirmHardDelete = false) {
    if (
      readOnly ||
      loadLock.current ||
      saveLock.current ||
      importLock.current ||
      !savedSnapshot ||
      !hasUnsavedChanges ||
      isCreateOpen ||
      selectedDailyRow ||
      pendingFilters ||
      confirmDeleteSaveOpen !== confirmHardDelete
    )
      return;

    const nextErrors = validateReportSheet(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setNotice({
        tone: "error",
        text: "ยังบันทึกไม่ได้ กรุณาแก้ไขตัวเลขที่ผิดรูปแบบในตารางหลักหรือรายละเอียดรายวัน",
      });
      return;
    }

    if (deleteRefs.length > 0 && !confirmHardDelete) {
      setConfirmDeleteSaveOpen(true);
      return;
    }

    saveLock.current = true;
    setIsSaving(true);
    setConfirmDeleteSaveOpen(false);
    setNotice(null);
    try {
      const snapshot = await persistMaterialSheet(
        savedSnapshot,
        draft,
        deleteRefs,
        confirmHardDelete,
      );
      setSavedSnapshot(snapshot);
      setDraft(structuredClone(snapshot.sheet));
      setDeleteRefs([]);
      setErrors({});
      setYearVersion((version) => version + 1);
      setNotice({
        tone: "success",
        text: deleteRefs.length > 0
          ? `บันทึกข้อมูลและลบวัสดุถาวร ${deleteRefs.length.toLocaleString("th-TH")} รายการ`
          : "บันทึกวัสดุ ยอดสรุป และรายละเอียดรายวันลงฐานข้อมูลเรียบร้อยแล้ว",
      });
    } catch (error) {
      if (!(error instanceof MaterialApiError) || error.reloadRequired) {
        setRefreshRequired(true);
      }
      setNotice({
        tone: "error",
        text:
          error instanceof MaterialApiError ? error.message : UNCERTAIN_SAVE,
      });
      // Keep both the draft and its original revision; never silently retry.
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  }

  function confirmPeriodChange() {
    if (
      !pendingFilters || loadLock.current || saveLock.current || importLock.current
    ) return;
    openPeriod(pendingFilters, reloadPending || refreshRequired);
  }

  return (
    <div className="min-w-0 space-y-5 factory-itech-theme factory-stock-material-theme">
      <PageHeader
        title="วัสดุคงเหลือ FF"
        description="รายการวัสดุและบรรจุภัณฑ์ตามปีรายงานและชีต Excel"
        actions={
          <>
            <Badge variant="outline">ฐานข้อมูลจริง</Badge>
            <Button
              type="button"
              variant="outline"
              disabled={!canOpenImport}
              onClick={handleOpenImport}
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              นำเข้า Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={readOnly}
              onClick={() => {
                if (
                  !readOnly &&
                  !loadLock.current &&
                  !saveLock.current &&
                  !importLock.current
                ) {
                  setIsCreateOpen(true);
                }
              }}
            >
              <PackagePlus className="size-4" aria-hidden="true" />
              เพิ่มวัสดุ
            </Button>
          </>
        }
      />

      {hasUnsavedChanges && (
        <p role="status" className="text-xs text-muted-foreground">
          กรุณาบันทึกหรือยกเลิกการแก้ไขฉบับร่างก่อนนำเข้า Excel
        </p>
      )}

      <fieldset disabled={busy} className="min-w-0">
        <StockMaterialReportFilters
          value={filters}
          reportYears={yearResult?.years ?? []}
          disabled={busy}
          onChange={handleFiltersChange}
          onReset={() =>
            handleFiltersChange(copyFilters(DEFAULT_REPORT_FILTERS))
          }
        />
      </fieldset>

      {yearStatus === null && (
        <p role="status" className="text-xs text-muted-foreground">กำลังโหลดรายการปีรายงาน...</p>
      )}
      {yearStatus?.error && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>โหลดรายการปีรายงานไม่สำเร็จ</AlertTitle>
          <AlertDescription>{yearStatus.error} กรุณากดโหลดข้อมูลใหม่เพื่ออัปเดตรายการปี</AlertDescription>
        </Alert>
      )}

      {loadState.loading && (
        <p
          role="status"
          className="rounded-lg border bg-card p-3 text-sm text-muted-foreground"
        >
          กำลังโหลดข้อมูลวัสดุจากฐานข้อมูล...
        </p>
      )}
      {loadState.error && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>โหลดข้อมูลไม่สำเร็จ</AlertTitle>
          <AlertDescription>{loadState.error}</AlertDescription>
        </Alert>
      )}
      {refreshRequired && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>ต้องตรวจสอบข้อมูลล่าสุด</AlertTitle>
          <AlertDescription>
            {hasUnsavedChanges
              ? "ฉบับร่างยังคงอยู่ในหน้านี้ กรุณาตรวจสอบหรือจดข้อมูลที่แก้ไขก่อนกดโหลดข้อมูลใหม่ "
              : "กรุณาโหลดข้อมูลล่าสุดจากฐานข้อมูล "}
            ระบบจะไม่บันทึกซ้ำจนกว่าจะโหลดข้อมูลล่าสุดสำเร็จ
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {periodLabel(draft.period)}
          </p>
          <p className="text-xs text-muted-foreground">
            ชีต {draft.source_sheet_name} · แสดง{" "}
            {visibleRows.length.toLocaleString("th-TH")} จาก{" "}
            {draft.rows.length.toLocaleString("th-TH")} รายการ
          </p>
          <p className="text-xs text-muted-foreground">
            {loadState.loading
              ? "กำลังโหลดข้อมูล"
              : loadState.error
                ? "ยังไม่ได้รับข้อมูลจากฐานข้อมูล"
                : hasUnsavedChanges
                  ? "มีการแก้ไขที่ยังไม่ได้บันทึก"
                  : "ข้อมูลตรงกับฉบับล่าสุดที่โหลดจากฐานข้อมูล"}
          </p>
          {deleteRefs.length > 0 && (
            <p className="text-xs font-medium text-destructive" role="status">
              รอลบถาวรเมื่อบันทึก {deleteRefs.length.toLocaleString("th-TH")} รายการ
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || isCreateOpen || Boolean(selectedDailyRow)}
            onClick={reloadSheet}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            โหลดข้อมูลใหม่
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleDiscard}
            disabled={busy || !hasUnsavedChanges}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            ยกเลิกการแก้ไข
          </Button>
          <Button
            type="button"
            onClick={() => {
              void handleSave();
            }}
            disabled={
              readOnly ||
              !hasUnsavedChanges ||
              isCreateOpen ||
              confirmDeleteSaveOpen ||
              Boolean(selectedDailyRow)
            }
          >
            <Save className="size-4" aria-hidden="true" />
            {isSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
          </Button>
        </div>
      </div>

      {notice && (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
          {notice.tone === "success" ? (
            <CheckCircle2 className="size-4" aria-hidden="true" />
          ) : notice.tone === "draft" ? (
            <PackagePlus className="size-4" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-4" aria-hidden="true" />
          )}
          <AlertTitle>
            {notice.tone === "success"
              ? "บันทึกสำเร็จ"
              : notice.tone === "error"
                ? "ต้องตรวจสอบข้อมูล"
                : notice.tone === "draft"
                  ? "ปรับปรุงฉบับร่างแล้ว"
                  : "ยกเลิกการแก้ไขแล้ว"}
          </AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}

      {errorCount > 0 && (
        <div ref={errorSummaryRef} tabIndex={-1}>
          <Alert variant="destructive">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>
              พบข้อมูลที่ไม่ผ่านการตรวจสอบ {errorCount.toLocaleString("th-TH")}{" "}
              ช่อง/รายการ
            </AlertTitle>
            <AlertDescription>
              กรุณาตรวจสอบช่องตัวเลขที่มีสีเตือนในตารางหลักหรือในรายละเอียดรายวัน
              รวมถึงรายการที่ถูกซ่อนจากการค้นหา แล้วลองบันทึกอีกครั้ง
            </AlertDescription>
          </Alert>
        </div>
      )}

      <StockRemainingMaterialsFfSummary />

      <StockRemainingMaterialsFfTable
        rows={visibleRows}
        disabled={readOnly}
        onChange={handleSummaryChange}
        onRemarkChange={handleRemarkChange}
        onSafetyStockChange={handleSafetyStockChange}
        onNewSummaryChange={handleSummaryChange}
        onNewRemarkChange={handleRemarkChange}
        onNewSafetyStockChange={handleSafetyStockChange}
        onViewDaily={(row) => {
          if (!importLock.current) setSelectedDailyRowRef(stockMaterialRowRef(row));
        }}
        onViewDailyNew={(row) => {
          if (!importLock.current) setSelectedDailyRowRef(stockMaterialRowRef(row));
        }}
      />

      <StockRemainingMaterialsFfImportDialog
        open={isImportOpen}
        onOpenChange={(open) => {
          if (!open) closeImport();
        }}
        onImported={handleImported}
        onReloadRequired={handleImportReloadRequired}
      />

      <StockRemainingMaterialsFfCreateForm
        open={isCreateOpen}
        period={draft.period}
        onOpenChange={(open) => {
          if (
            !open ||
            (!readOnly && !loadLock.current && !saveLock.current && !importLock.current)
          ) {
            setIsCreateOpen(open);
          }
        }}
        disabled={readOnly}
        onCreate={handleCreateMaterial}
      />

      <Dialog
        open={selectedDailyRow !== undefined}
        onOpenChange={(open: boolean) => {
          if (!open) {
            setSelectedDailyRowRef(null);
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className={
            "factory-itech-theme factory-stock-material-theme " +
            "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] " +
            "max-w-none overflow-y-auto p-2 " +
            "sm:max-w-[calc(100vw-3rem)] sm:p-4 2xl:max-w-360"
          }
        >
          {selectedDailyRow && (
            <>
              <DialogTitle className="sr-only">
                รายละเอียดรายวันของ {selectedDailyRow.item.name}{" "}
                {selectedDailyRow.item.client_id === undefined
                  ? `แถว Excel ${selectedDailyRow.item.source_row}`
                  : "วัสดุเพิ่มใหม่"}
              </DialogTitle>
              <DialogDescription className="sr-only">
                ข้อมูลรับ-จ่ายรายวันของวัสดุในเดือนที่เลือก
                การแก้ไขจะยังไม่ถูกบันทึกจนกว่าจะกดบันทึกจากหน้าหลัก
              </DialogDescription>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 p-3">
                <p className="text-xs text-muted-foreground">
                  สามารถยกเลิกการแก้ไขเพื่อคืนข้อมูลได้ก่อนบันทึก
                </p>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={readOnly}
                  onClick={() =>
                    stageDeleteMaterial(stockMaterialRowRef(selectedDailyRow))
                  }
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                  นำวัสดุออกจากฉบับร่าง
                </Button>
              </div>
              <StockRemainingMaterialsFfDailyDetail
                sheet={draft}
                row={selectedDailyRow}
                disabled={readOnly}
                onChange={handleDailyChange}
                onNewChange={handleDailyChange}
                onClose={() => setSelectedDailyRowRef(null)}
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      <p className="text-xs leading-relaxed text-muted-foreground">
        ข้อมูลจากฐานข้อมูล · การเพิ่ม แก้ไข และลบอยู่ในฉบับร่างจนกว่าจะกดบันทึก ·
        รายการเดิมแยกด้วยเลขแถว Excel และรายการที่สร้างผ่านเว็บใช้ client_id ·
        เพิ่มวัสดุเฉพาะเดือนที่เลือก · ไม่คำนวณราคาหรือยอดคงเหลืออัตโนมัติ ·
        นำเข้า Excel เฉพาะเมื่อผู้ใช้ยืนยันในหน้าต่างนำเข้า · ไม่ใช้ข้อมูล Mock
      </p>

      <AlertDialog
        open={confirmDeleteSaveOpen}
        onOpenChange={(open) => {
          if (!open && !saveLock.current) setConfirmDeleteSaveOpen(false);
        }}
      >
        <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto factory-itech-theme factory-stock-material-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>ยืนยันบันทึกและลบวัสดุถาวร</AlertDialogTitle>
            <AlertDialogDescription>
              ระบบจะลบทะเบียนวัสดุ ยอดสรุป และข้อมูลรับ-จ่ายรายวันของรายการด้านล่างออกจากฐานข้อมูลในเดือนที่เลือก พร้อมบันทึกการเพิ่มและแก้ไขทั้งหมด การลบที่บันทึกสำเร็จแล้วไม่สามารถเรียกคืนจากหน้านี้ได้
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 rounded-lg border bg-muted/25 p-3 text-sm">
            <p className="font-medium">
              {periodLabel(draft.period)} ({deleteRefs.length.toLocaleString("th-TH")} รายการ)
            </p>
            <ul className="max-h-48 space-y-2 overflow-y-auto">
              {pendingDeletedRows.map((row) => (
                <li
                  key={stockMaterialRowRef(row)}
                  className="border-b pb-2 wrap-break-word last:border-b-0 last:pb-0"
                >
                  {row.item.name}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {row.item.code ?? "-"} ·{" "}
                    {row.item.client_id === undefined ? `Excel ${row.item.source_row}` : "วัสดุเพิ่มผ่านระบบ"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>กลับไปยังฉบับร่าง</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={
                readOnly ||
                pendingDeletedRows.length !== deleteRefs.length ||
                deleteRefs.length === 0
              }
              onClick={() => {
                void handleSave(true);
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              บันทึกและลบถาวร
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingFilters !== null}
        onOpenChange={(open: boolean) => {
          if (!open) {
            setPendingFilters(null);
          }
        }}
      >
        <AlertDialogContent className="factory-itech-theme factory-stock-material-theme">
          <AlertDialogHeader>
            <AlertDialogTitle>มีข้อมูลที่ยังไม่ได้บันทึก</AlertDialogTitle>
            <AlertDialogDescription>
              {reloadPending
                ? "การโหลดข้อมูลใหม่จะทิ้งฉบับร่างของเดือนนี้ กรุณาตรวจสอบข้อมูลก่อนดำเนินการ"
                : "การเปลี่ยนเดือนหรือปีจะทิ้งการแก้ไขของชีตปัจจุบัน หากต้องการเก็บข้อมูล กรุณากลับไปกดบันทึกก่อนเปลี่ยนช่วงเวลา"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>กลับไปยังฉบับร่าง</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={confirmPeriodChange}
            >
              {reloadPending
                ? "ทิ้งการแก้ไขและโหลดข้อมูลใหม่"
                : "ทิ้งการแก้ไขและเปลี่ยนช่วงเวลา"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
