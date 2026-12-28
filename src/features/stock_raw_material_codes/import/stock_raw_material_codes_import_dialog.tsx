"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { Badge } from "@/src/components/ui/badge";

import { useId, useRef, useState } from "react";

import { FileSpreadsheet, Loader2, CheckCircle2, Search } from "lucide-react";

import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import {
  STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET,
  STOCK_RAW_MATERIAL_CODES_ACTION_LABELS,
  isStockRawMaterialCode,
  isStockRawMaterialCodeImportRow,
  sameStockRawMaterialCode,
  type StockRawMaterialCodeImportIssue,
  type StockRawMaterialCodeImportPlanEntry,
  type StockRawMaterialCodeImportPreview,
} from "../stock_raw_material_codes_domain";

/* ---------------- Constants ---------------- */

const STOCK_API = "/api/stock/raw-material-codes";

const CSRF_COOKIE = "ionflow_factory_csrf";

const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

const PAGE_SIZE = 25;

const INVALID_RESPONSE = "รูปแบบข้อมูลนำเข้าจาก API ไม่ถูกต้อง";

const UNCERTAIN_SAVE =
  "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณาโหลดข้อมูลล่าสุดและตรวจสอบก่อนนำเข้าใหม่";

/* ---------------- Types ---------------- */

type BusyAction = "preview" | "confirm" | null;

type ImportResult = {
  inserted: number;
  updated: number;
  unchanged: number;
  total: number;
};

type Props = {
  onImported: (result: ImportResult) => void;
  onCancel: (reloadRequired?: boolean) => void;
};

/* ---------------- Errors ---------------- */

class MaterialImportError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "MaterialImportError";
  }
}

/* ---------------- Validation helpers ---------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isIssue(value: unknown): value is StockRawMaterialCodeImportIssue {
  if (!isRecord(value)) {
    return false;
  }

  return (
    (value.severity === "error" || value.severity === "warning") &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    (value.sheet_name === undefined || typeof value.sheet_name === "string") &&
    (value.cell === undefined || typeof value.cell === "string") &&
    (value.source_row === undefined ||
      (typeof value.source_row === "number" &&
        Number.isSafeInteger(value.source_row) &&
        value.source_row > 0))
  );
}

function isPlanEntry(
  value: unknown,
): value is StockRawMaterialCodeImportPlanEntry {
  if (!isRecord(value) || !isStockRawMaterialCodeImportRow(value.row)) {
    return false;
  }

  if (value.action === "insert") {
    return value.existing === null;
  }

  if (
    (value.action !== "update" && value.action !== "unchanged") ||
    !isStockRawMaterialCode(value.existing) ||
    value.row.code !== value.existing.code
  ) {
    return false;
  }

  const unchanged = sameStockRawMaterialCode(value.row, value.existing);

  return value.action === "unchanged" ? unchanged : !unchanged;
}

function isPreview(value: unknown): value is StockRawMaterialCodeImportPreview {
  if (
    !isRecord(value) ||
    typeof value.file_name !== "string" ||
    value.sheet_name !== STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET ||
    !isRecord(value.summary) ||
    !Array.isArray(value.entries) ||
    !Array.isArray(value.issues) ||
    typeof value.can_confirm !== "boolean"
  ) {
    return false;
  }

  const entries: unknown[] = value.entries;
  const issues: unknown[] = value.issues;

  if (!entries.every(isPlanEntry) || !issues.every(isIssue)) {
    return false;
  }

  if (
    entries.some((entry) => entry.row.sheet_name !== value.sheet_name) ||
    new Set(entries.map((entry) => entry.row.code)).size !== entries.length
  ) {
    return false;
  }

  const summary = value.summary;

  const insertCount = entries.filter(
    (entry) => entry.action === "insert",
  ).length;

  const updateCount = entries.filter(
    (entry) => entry.action === "update",
  ).length;

  const unchangedCount = entries.filter(
    (entry) => entry.action === "unchanged",
  ).length;

  const warningCount = issues.filter(
    (issue) => issue.severity === "warning",
  ).length;

  const errorCount = issues.filter(
    (issue) => issue.severity === "error",
  ).length;

  if (
    summary.total_rows !== entries.length ||
    summary.insert_count !== insertCount ||
    summary.update_count !== updateCount ||
    summary.unchanged_count !== unchangedCount ||
    summary.warning_count !== warningCount ||
    summary.error_count !== errorCount
  ) {
    return false;
  }

  const canConfirm = entries.length > 0 && errorCount === 0;

  return (
    value.can_confirm === canConfirm &&
    (canConfirm ? isSha256(value.preview_token) : value.preview_token === null)
  );
}

/* ---------------- API helpers ---------------- */

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));

    const token = cookie
      ? decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1))
      : "";

    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return token;
    }
  } catch {
    // Do not send requests without a valid CSRF token.
  }

  throw new MaterialImportError("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token", true);
}

function validateFile(file: File): void {
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new MaterialImportError("กรุณาเลือกไฟล์ Excel นามสกุล .xlsx");
  }

  if (file.name.length > 255) {
    throw new MaterialImportError("ชื่อไฟล์ Excel ยาวเกินขอบเขตที่รองรับ");
  }

  if (file.size === 0) {
    throw new MaterialImportError("ไฟล์ Excel ไม่มีข้อมูล");
  }

  if (file.size >= MAX_IMPORT_BYTES) {
    throw new MaterialImportError("ไฟล์ Excel ต้องมีขนาดต่ำกว่า 4 MiB");
  }
}

async function requestImport(
  file: File,
  previewToken: string | null = null,
): Promise<Record<string, unknown>> {
  const csrfToken = getCsrfToken();

  const confirming = previewToken !== null;

  const form = new FormData();

  form.append("action", confirming ? "import_confirm" : "import_preview");

  form.append("file", file);

  if (previewToken !== null) {
    form.append("preview_token", previewToken);
  }

  let response: Response;

  try {
    response = await businessFetch(STOCK_API, {
      method: "POST",

      credentials: "same-origin",

      cache: "no-store",

      headers: {
        "x-csrf-token": csrfToken,
      },

      body: form,
    });
  } catch {
    throw new MaterialImportError(
      confirming ? UNCERTAIN_SAVE : "ไม่สามารถตรวจสอบไฟล์ Excel ได้",
      confirming,
    );
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const reloadRequired =
      response.status === 401 ||
      response.status === 403 ||
      (confirming && (response.ok || response.status >= 500));

    const message =
      isRecord(payload) && typeof payload.message === "string"
        ? payload.message
        : confirming
          ? UNCERTAIN_SAVE
          : "ไม่สามารถตรวจสอบไฟล์ Excel ได้";

    throw new MaterialImportError(message, reloadRequired);
  }

  return payload;
}

/* ---------------- Display helpers ---------------- */

function formatCount(value: number): string {
  return new Intl.NumberFormat("th-TH").format(value);
}

function ImportActionStatus({
  action,
}: {
  action: StockRawMaterialCodeImportPlanEntry["action"];
}) {
  const className =
    action === "insert"
      ? "bg-success/10 text-success"
      : action === "update"
        ? "bg-warning/10 text-warning"
        : "bg-muted text-muted-foreground";

  return (
    <Badge
      variant="outline"
      className={`inline-flex whitespace-nowrap rounded-md border-0 px-2 py-1 text-xs font-medium ${className}`}
    >
      {STOCK_RAW_MATERIAL_CODES_ACTION_LABELS[action]}
    </Badge>
  );
}

function PreviewValue({
  value,
  previous,
}: {
  value: string;
  previous?: string;
}) {
  const changed = previous !== undefined && previous !== value;

  if (!changed) {
    return <span className="whitespace-pre-wrap wrap-break-word">{value}</span>;
  }

  return (
    <div className="space-y-1 whitespace-pre-wrap wrap-break-word">
      <p className="text-xs text-muted-foreground">เดิม: {previous}</p>

      <p className="font-medium text-warning">
        ใหม่: {value}
      </p>
    </div>
  );
}

/* ---------------- Import dialog ---------------- */

export function StockRawMaterialCodesImportDialog({
  onImported,
  onCancel,
}: Props) {
  const fileId = useId();

  const searchId = useId();

  const busyRef = useRef(false);

  const [file, setFile] = useState<File | null>(null);

  const [preview, setPreview] =
    useState<StockRawMaterialCodeImportPreview | null>(null);

  const [busy, setBusy] = useState<BusyAction>(null);

  const [error, setError] = useState("");

  const [reloadRequired, setReloadRequired] = useState(false);

  const [search, setSearch] = useState("");

  const [page, setPage] = useState(1);

  const blocked = busy !== null || reloadRequired;

  /* ---------------- File selection / automatic preview ---------------- */

  async function selectFile(nextFiles: readonly File[]) {
    if (busyRef.current || reloadRequired || nextFiles.length === 0) {
      return;
    }

    setFile(null);
    setPreview(null);
    setError("");
    setSearch("");
    setPage(1);

    const nextFile = nextFiles[0];

    if (nextFiles.length !== 1 || !nextFile) {
      setError("กรุณาเลือกไฟล์ Excel ครั้งละ 1 ไฟล์");
      return;
    }

    try {
      validateFile(nextFile);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "ไฟล์ Excel ไม่ถูกต้อง",
      );
      return;
    }

    busyRef.current = true;
    setFile(nextFile);
    setBusy("preview");

    try {
      const payload = await requestImport(nextFile);

      if (
        payload.action !== "preview" ||
        !isPreview(payload.preview) ||
        payload.preview.file_name !== nextFile.name
      ) {
        throw new MaterialImportError(INVALID_RESPONSE);
      }

      setPreview(payload.preview);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "เกิดข้อผิดพลาดในการตรวจสอบ Excel",
      );

      if (error instanceof MaterialImportError && error.reloadRequired) {
        setReloadRequired(true);
      }
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  /* ---------------- Confirm ---------------- */

  async function handleConfirm() {
    if (
      !file ||
      !preview ||
      !preview.can_confirm ||
      !preview.preview_token ||
      busyRef.current ||
      reloadRequired
    ) {
      return;
    }

    busyRef.current = true;

    setBusy("confirm");
    setError("");

    try {
      const payload = await requestImport(file, preview.preview_token);

      const summary = preview.summary;

      if (
        payload.action !== "confirm" ||
        payload.sheet_name !== preview.sheet_name ||
        payload.inserted !== summary.insert_count ||
        payload.updated !== summary.update_count ||
        payload.unchanged !== summary.unchanged_count ||
        payload.total !== summary.total_rows
      ) {
        throw new MaterialImportError(UNCERTAIN_SAVE, true);
      }

      onImported({
        inserted: summary.insert_count,
        updated: summary.update_count,
        unchanged: summary.unchanged_count,
        total: summary.total_rows,
      });
    } catch (error) {
      setPreview(null);

      setError(error instanceof Error ? error.message : UNCERTAIN_SAVE);

      setReloadRequired(
        error instanceof MaterialImportError ? error.reloadRequired : true,
      );
    } finally {
      busyRef.current = false;

      setBusy(null);
    }
  }

  /* ---------------- Close dialog ---------------- */

  function handleCancel() {
    if (busyRef.current) {
      return;
    }

    onCancel(reloadRequired);
  }

  /* ---------------- Preview filters ---------------- */

  const query = search.trim().toLowerCase();

  const filteredEntries =
    preview?.entries.filter((entry) =>
      [
        entry.row.code,
        entry.row.name,
        entry.row.category_code,
        entry.row.category_name,
        entry.existing?.name ?? "",
      ].some((value) => value.toLowerCase().includes(query)),
    ) ?? [];

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));

  const currentPage = Math.min(page, totalPages);

  const startIndex = (currentPage - 1) * PAGE_SIZE;

  const visibleEntries = filteredEntries.slice(
    startIndex,
    startIndex + PAGE_SIZE,
  );

  const summaryCards = preview
    ? [
        {
          label: "รายการทั้งหมด",
          value: preview.summary.total_rows,
          color: "text-foreground",
        },
        {
          label: "เพิ่มใหม่",
          value: preview.summary.insert_count,
          color: "text-success",
        },
        {
          label: "อัปเดตข้อมูล",
          value: preview.summary.update_count,
          color: "text-warning",
        },
        {
          label: "ไม่เปลี่ยนแปลง",
          value: preview.summary.unchanged_count,
          color: "text-muted-foreground",
        },
        {
          label: "คำเตือน",
          value: preview.summary.warning_count,
          color: "text-warning",
        },
        {
          label: "ข้อผิดพลาด",
          value: preview.summary.error_count,
          color: "text-destructive",
        },
      ]
    : [];

  /* ---------------- Render ---------------- */

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          handleCancel();
        }
      }}
    >
      <DialogContent
        className="factory-itech-theme factory-stock-material-theme"
        variant="preview"
        showCloseButton={busy === null}
        onEscapeKeyDown={(event) => {
          if (busyRef.current) {
            event.preventDefault();
          }
        }}
        onPointerDownOutside={(event) => {
          if (busyRef.current) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>นำเข้าทะเบียนรหัสวัตถุดิบ</DialogTitle>

          <DialogDescription>
            เลือกไฟล์ Excel .xlsx เพื่อตรวจสอบข้อมูลจากชีต{" "}
            {STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET} ก่อนยืนยันบันทึกลงฐานข้อมูล
          </DialogDescription>
        </DialogHeader>

        <div
          aria-busy={busy !== null}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto"
        >
          {/* File selection */}

          <div
            className="space-y-3 rounded-lg border border-dashed border-border bg-card p-4 transition-colors focus-within:border-ring"
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect =
                busyRef.current || reloadRequired ? "none" : "copy";
            }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();

              void selectFile(Array.from(event.dataTransfer.files));
            }}
          >
            <input
              id={fileId}
              type="file"
              accept=".xlsx"
              disabled={blocked}
              aria-describedby={`${fileId}-hint`}
              className="peer sr-only"
              onChange={(event) => {
                const nextFiles = Array.from(event.currentTarget.files ?? []);

                // Allow selecting the same file again after a failed preview.
                event.currentTarget.value = "";

                void selectFile(nextFiles);
              }}
            />

            <label
              htmlFor={fileId}
              className="flex cursor-pointer flex-col items-center gap-2 rounded-md px-4 py-6 text-center transition-colors hover:bg-muted/40 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
            >
              {busy === "preview" ? (
                <Loader2
                  aria-hidden="true"
                  className="size-8 animate-spin text-primary"
                />
              ) : (
                <FileSpreadsheet
                  aria-hidden="true"
                  className="size-8 text-success"
                />
              )}

              <span className="text-sm font-semibold">
                {busy === "preview"
                  ? "กำลังตรวจสอบไฟล์ Excel..."
                  : "ลากไฟล์ Excel มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์"}
              </span>

              <span className="text-xs text-muted-foreground">
                แสดงรายการก่อนนำเข้าโดยอัตโนมัติ
              </span>
            </label>

            <p
              id={`${fileId}-hint`}
              className="text-center text-xs text-muted-foreground"
            >
              รองรับไฟล์ .xlsx ครั้งละ 1 ไฟล์ ขนาดต่ำกว่า 4 MiB
            </p>

            {file && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm"
              >
                <FileSpreadsheet
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />

                <div className="min-w-0 space-y-1">
                  <p className="font-medium wrap-break-word">{file.name}</p>

                  <p className="text-xs text-muted-foreground">
                    {busy === "preview"
                      ? "กำลังอ่านและตรวจสอบข้อมูล"
                      : busy === "confirm"
                        ? "กำลังบันทึกข้อมูล"
                        : preview
                          ? "ตรวจสอบเรียบร้อยแล้ว"
                          : reloadRequired
                            ? "กรุณาปิดและโหลดข้อมูลใหม่"
                            : "กรุณาเลือกหรือลากไฟล์อีกครั้งเพื่อเริ่มตรวจสอบใหม่"}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Error */}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {/* Preview */}

          {preview && (
            <>
              <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
                <CheckCircle2
                  aria-hidden="true"
                  className={`mt-0.5 size-5 shrink-0 ${
                    preview.can_confirm
                      ? "text-success"
                      : "text-muted-foreground"
                  }`}
                />

                <div className="min-w-0 space-y-1">
                  <p className="font-medium wrap-break-word">
                    {preview.file_name}
                  </p>

                  <p className="text-sm text-muted-foreground">
                    ชีต: {preview.sheet_name}
                  </p>

                  <p className="text-xs text-muted-foreground">
                    ตรวจสอบข้อมูลเรียบร้อยแล้ว กรุณาตรวจสอบรายการก่อนยืนยัน
                  </p>
                </div>
              </div>

              {/* Summary */}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {summaryCards.map((card) => (
                  <div
                    key={card.label}
                    className="rounded-lg border border-border bg-card p-3"
                  >
                    <p className="text-xs text-muted-foreground">
                      {card.label}
                    </p>

                    <p
                      className={`mt-2 text-2xl font-semibold tabular-nums ${card.color}`}
                    >
                      {formatCount(card.value)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Issues */}

              {preview.issues.length > 0 && (
                <div className="space-y-2 rounded-lg border border-border p-4">
                  <h3 className="text-sm font-semibold">ผลการตรวจสอบ</h3>

                  <ul className="space-y-2">
                    {preview.issues.map((issue, index) => (
                      <li
                        key={`${issue.code}-${issue.cell ?? ""}-${index}`}
                        className={
                          issue.severity === "error"
                            ? "text-sm text-destructive"
                            : "text-sm text-warning"
                        }
                      >
                        {issue.sheet_name && (
                          <span>
                            [{issue.sheet_name}
                            {issue.cell ? ` ${issue.cell}` : ""}]
                          </span>
                        )}{" "}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview table */}

              <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-card factory-table" data-variant="history">
                <div className="space-y-3 p-4">
                  <div>
                    <h3 className="font-semibold">รายการก่อนนำเข้า</h3>

                    <p className="mt-1 text-xs text-muted-foreground">
                      แสดงข้อมูลเดิมและข้อมูลใหม่
                      สำหรับรายการที่มีการเปลี่ยนแปลง
                    </p>
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor={searchId}>ค้นหารายการ</Label>

                    <div className="relative">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      />

                      <Input
                        id={searchId}
                        value={search}
                        disabled={blocked}
                        placeholder="ค้นหารหัส ชื่อ หรือกลุ่ม"
                        className="pl-9"
                        onChange={(event) => {
                          setSearch(event.target.value);
                          setPage(1);
                        }}
                      />
                    </div>
                  </div>
                </div>

                <Table
                  className="min-w-180 text-sm"
                  containerProps={{
                    className: "min-w-0 max-w-full border-t border-border",
                    tabIndex: 0,
                    role: "region",
                    "aria-label": "รายการวัตถุดิบก่อนนำเข้า",
                  }}
                >
                  <TableHeader variant="history">
                    <TableRow>
                      <TableHead className="w-16 text-center">ลำดับ</TableHead>

                      <TableHead className="min-w-28">รหัสวัตถุดิบ</TableHead>

                      <TableHead className="min-w-60">ชื่อวัตถุดิบ</TableHead>

                      <TableHead className="min-w-24">รหัสกลุ่ม</TableHead>

                      <TableHead className="min-w-44">ชื่อกลุ่ม</TableHead>

                      <TableHead className="min-w-28 text-center">
                        ผลตรวจสอบ
                      </TableHead>
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {visibleEntries.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="py-10 text-center text-muted-foreground"
                        >
                          ไม่พบรายการ
                        </TableCell>
                      </TableRow>
                    ) : (
                      visibleEntries.map((entry, index) => (
                        <TableRow key={entry.row.code}>
                          <TableCell className="text-center tabular-nums text-muted-foreground">
                            {startIndex + index + 1}
                          </TableCell>

                          <TableCell className="font-medium whitespace-nowrap">
                            {entry.row.code}
                          </TableCell>

                          <TableCell>
                            <PreviewValue
                              value={entry.row.name}
                              previous={entry.existing?.name}
                            />
                          </TableCell>

                          <TableCell>
                            <PreviewValue
                              value={entry.row.category_code}
                              previous={entry.existing?.category_code}
                            />
                          </TableCell>

                          <TableCell>
                            <PreviewValue
                              value={entry.row.category_name}
                              previous={entry.existing?.category_name}
                            />
                          </TableCell>

                          <TableCell className="text-center">
                            <ImportActionStatus action={entry.action} />

                            {entry.existing?.is_active === false && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                คงสถานะปิดใช้งาน
                              </p>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>

                {/* Pagination */}

                <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p
                    aria-live="polite"
                    className="text-xs text-muted-foreground"
                  >
                    พบ {formatCount(filteredEntries.length)} รายการ
                  </p>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={blocked || currentPage <= 1}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      ก่อนหน้า
                    </Button>

                    <span className="text-xs tabular-nums">
                      หน้า {currentPage} / {totalPages}
                    </span>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={blocked || currentPage >= totalPages}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      ถัดไป
                    </Button>
                  </div>
                </div>
              </section>

              {/* Import information */}

              <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
                <p>• รหัสใหม่จะถูกเพิ่มลงในทะเบียน</p>

                <p>• รหัสเดิมที่ข้อมูลเปลี่ยนแปลง จะถูกอัปเดต</p>

                <p>• ข้อมูลที่เหมือนเดิมจะไม่ถูกบันทึกซ้ำ</p>

                <p>• รายการเดิมที่ไม่มีใน Excel จะไม่ถูกลบออกจากระบบ</p>

                <p>• ระบบจะรักษาสถานะการใช้งานเดิมไว้</p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}

        <DialogFooter className="border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={handleCancel}
          >
            {reloadRequired ? "ปิดและโหลดข้อมูลใหม่" : "ยกเลิก"}
          </Button>

          <Button
            type="button"
            disabled={
              !file ||
              !preview?.can_confirm ||
              !preview.preview_token ||
              blocked
            }
            onClick={() => void handleConfirm()}
          >
            {busy === "confirm" ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <CheckCircle2 aria-hidden="true" className="size-4" />
            )}

            {busy === "confirm"
              ? "กำลังนำเข้า..."
              : preview
                ? `ยืนยันนำเข้า ${formatCount(preview.summary.total_rows)} รายการ`
                : "ยืนยันนำเข้า"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
