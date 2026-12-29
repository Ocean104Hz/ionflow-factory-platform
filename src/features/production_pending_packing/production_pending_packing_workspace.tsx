
"use client";

import { useEffect, useMemo, useState } from "react";

import {
  AlertTriangle,
  // FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
} from "lucide-react";

import { PageHeader } from "@/src/components/factory/patterns";

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/src/components/ui/alert";

import { Button } from "@/src/components/ui/button";

import {
  DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS,
  PRODUCTION_PENDING_PACKING_USAGE_FIELDS,
  createProductionPendingPackingSheet,
  createProductionPendingPackingUsageInput,
  filterProductionPendingPackingRows,
  productionPendingPackingDateRange,
  productionPendingPackingPeriodKey,
  productionPendingPackingPeriodLabel,
  validateProductionPendingPackingUsage,
  type ProductionPendingPackingFilters as FilterValues,
  type ProductionPendingPackingGetResponse,
  type ProductionPendingPackingUpdateResponse,
  type ProductionPendingPackingErrorResponse,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSheet,
  type ProductionPendingPackingUsageField,
} from "./production_pending_packing_domain";

import {
  ProductionPendingPackingFilters,
} from "./production_pending_packing_filters";

import {
  ProductionPendingPackingSummary,
} from "./production_pending_packing_summary";

import {
  ProductionPendingPackingTable,
} from "./production_pending_packing_table";

/* -------------------------------------------------------------------------- */
/* Configuration                                                              */
/* -------------------------------------------------------------------------- */

const API_URL = "/api/production-pending-packing";

const CSRF_COOKIE = "ionflow_factory_csrf";

const EMPTY_ROWS: ProductionPendingPackingRow[] = [];

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type ReportState =
  | {
      status: "success";
      requestKey: string;
      sheet: ProductionPendingPackingSheet;
    }
  | {
      status: "error";
      requestKey: string;
      message: string;
    };

type ReportResponse =
  | ProductionPendingPackingGetResponse
  | ProductionPendingPackingErrorResponse;

type UpdateResponse =
  | ProductionPendingPackingUpdateResponse
  | ProductionPendingPackingErrorResponse;

/* -------------------------------------------------------------------------- */
/* CSRF helper                                                                */
/* -------------------------------------------------------------------------- */

function readCsrfToken(): string {
  const prefix = `${CSRF_COOKIE}=`;

  const cookie = document.cookie
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix));

  if (!cookie) {
    throw new Error(
      "ไม่พบข้อมูลยืนยันความปลอดภัย กรุณาเข้าสู่ระบบใหม่",
    );
  }

  const token = decodeURIComponent(
    cookie.slice(prefix.length),
  );

  if (!token) {
    throw new Error(
      "ข้อมูลยืนยันความปลอดภัยไม่ถูกต้อง",
    );
  }

  return token;
}

/* -------------------------------------------------------------------------- */
/* Balance preview                                                            */
/* -------------------------------------------------------------------------- */

function calculateClosingBalance(
  row: ProductionPendingPackingRow,
): string {
  const received = Number(row.received_quantity);

  const totalUsage =
    PRODUCTION_PENDING_PACKING_USAGE_FIELDS.reduce(
      (total, field) => total + Number(row[field]),
      0,
    );

  const balance = received - totalUsage;

  if (!Number.isFinite(balance)) {
    return "";
  }

  return String(balance);
}

/* -------------------------------------------------------------------------- */
/* Changed row helper                                                         */
/* -------------------------------------------------------------------------- */

function hasUsageChanged(
  original: ProductionPendingPackingRow,
  draft: ProductionPendingPackingRow,
): boolean {
  return PRODUCTION_PENDING_PACKING_USAGE_FIELDS.some(
    (field) => original[field] !== draft[field],
  );
}

/* -------------------------------------------------------------------------- */
/* Workspace                                                                  */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingWorkspace() {
  const [filters, setFilters] = useState<FilterValues>(
    DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS,
  );

  const [reportState, setReportState] =
    useState<ReportState | null>(null);

  const [requestVersion, setRequestVersion] =
    useState(0);

  const [draftRows, setDraftRows] =
    useState<ProductionPendingPackingRow[] | null>(
      null,
    );

  const [isSaving, setIsSaving] = useState(false);

  const [saveError, setSaveError] = useState("");

  const [saveMessage, setSaveMessage] = useState("");

  /* ------------------------------------------------------------------------ */
  /* Current period                                                           */
  /* ------------------------------------------------------------------------ */

  const period = filters.period;

  const periodKey =
    productionPendingPackingPeriodKey(period);

  const requestKey =
    `${periodKey}:${requestVersion}`;

  const dateRange =
    productionPendingPackingDateRange(period);

  const query = new URLSearchParams({
    start_date: dateRange.start_date,
    end_date: dateRange.end_date,
  });

  const reportUrl = `${API_URL}?${query.toString()}`;

  /* ------------------------------------------------------------------------ */
  /* Load records                                                             */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const controller = new AbortController();

    async function loadReport() {
      try {
        const response = await fetch(reportUrl, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          headers: {
            Accept: "application/json",
          },
        });

        const result =
          (await response.json()) as ReportResponse;

        if (!response.ok || result.ok !== true) {
          throw new Error(
            result.ok === false
              ? result.message
              : "ไม่สามารถโหลดข้อมูลสินค้ารอบรรจุได้",
          );
        }

        if (
          typeof result.opening_date !== "string" ||
          !result.period ||
          !Array.isArray(result.records)
        ) {
          throw new Error(
            "รูปแบบข้อมูลจาก API ไม่ถูกต้อง",
          );
        }

        const sheet =
          createProductionPendingPackingSheet(
            period,
            result.records,
          );

        if (controller.signal.aborted) {
          return;
        }

        setReportState({
          status: "success",
          requestKey,
          sheet,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setReportState({
          status: "error",
          requestKey,
          message:
            error instanceof Error
              ? error.message
              : "เกิดข้อผิดพลาดในการโหลดข้อมูล",
        });
      }
    }

    void loadReport();

    return () => {
      controller.abort();
    };
  }, [period, reportUrl, requestKey]);

  /* ------------------------------------------------------------------------ */
  /* Report status                                                            */
  /* ------------------------------------------------------------------------ */

  const currentReport =
    reportState?.requestKey === requestKey
      ? reportState
      : null;

  const isLoading = currentReport === null;

  const loadError =
    currentReport?.status === "error"
      ? currentReport.message
      : "";

  const originalRows =
    currentReport?.status === "success"
      ? currentReport.sheet.rows
      : EMPTY_ROWS;

  const isEditing = draftRows !== null;

  const totalRows = draftRows ?? originalRows;

  /* ------------------------------------------------------------------------ */
  /* Filtered rows                                                            */
  /* ------------------------------------------------------------------------ */

  const visibleRows = useMemo(
    () =>
      filterProductionPendingPackingRows(
        totalRows,
        filters.search,
      ),
    [totalRows, filters.search],
  );

  /* ------------------------------------------------------------------------ */
  /* Changed rows                                                             */
  /* ------------------------------------------------------------------------ */

  const changedRows = useMemo(() => {
    if (!draftRows) {
      return EMPTY_ROWS;
    }

    const originalMap = new Map(
      originalRows.map((row) => [
        row.production_order_id,
        row,
      ]),
    );

    return draftRows.filter((draft) => {
      const original = originalMap.get(
        draft.production_order_id,
      );

      return (
        original !== undefined &&
        hasUsageChanged(original, draft)
      );
    });
  }, [draftRows, originalRows]);

  const hasChanges = changedRows.length > 0;

  /* ------------------------------------------------------------------------ */
  /* Filters                                                                  */
  /* ------------------------------------------------------------------------ */

  function handleFiltersChange(next: FilterValues) {
    if (isSaving) {
      return;
    }

    const nextPeriodKey =
      productionPendingPackingPeriodKey(next.period);

    if (nextPeriodKey === periodKey) {
      setFilters({
        ...next,
        period,
      });

      return;
    }

    // ป้องกันการเปลี่ยนงวดระหว่างแก้ไขข้อมูล
    if (isEditing) {
      return;
    }

    setSaveError("");
    setSaveMessage("");
    setFilters(next);

    setRequestVersion(
      (current) => current + 1,
    );
  }

  function handleResetFilters() {
    handleFiltersChange({
      ...DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS,
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Reload                                                                   */
  /* ------------------------------------------------------------------------ */

  function handleReload() {
    if (isEditing || isSaving) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    setRequestVersion(
      (current) => current + 1,
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Edit                                                                     */
  /* ------------------------------------------------------------------------ */

  function handleStartEditing() {
    if (
      isLoading ||
      isSaving ||
      isEditing ||
      loadError ||
      originalRows.length === 0
    ) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    setDraftRows(
      originalRows.map((row) => ({ ...row })),
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Change usage                                                             */
  /* ------------------------------------------------------------------------ */

  function handleUsageChange(
    productionOrderId: string,
    field: ProductionPendingPackingUsageField,
    value: string,
  ) {
    if (!isEditing || isSaving) {
      return;
    }

    if (
      !PRODUCTION_PENDING_PACKING_USAGE_FIELDS.includes(
        field,
      )
    ) {
      return;
    }

    if (
      value.length > 100 ||
      !/^\d*(?:\.\d*)?$/.test(value)
    ) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    setDraftRows((current) => {
      if (!current) {
        return current;
      }

      return current.map((row) => {
        if (
          row.production_order_id !==
          productionOrderId
        ) {
          return row;
        }

        const updatedRow = {
          ...row,
          [field]: value,
        };

        return {
          ...updatedRow,
          closing_balance:
            calculateClosingBalance(updatedRow),
        };
      });
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Cancel                                                                   */
  /* ------------------------------------------------------------------------ */

  function handleCancelEditing() {
    if (isSaving) {
      return;
    }

    setDraftRows(null);
    setSaveError("");
    setSaveMessage("");
  }

  /* ------------------------------------------------------------------------ */
  /* Save                                                                     */
  /* ------------------------------------------------------------------------ */

  async function handleSave() {
    if (
      !isEditing ||
      isSaving ||
      !hasChanges
    ) {
      return;
    }

    setSaveError("");
    setSaveMessage("");

    // ตรวจสอบทุกแถวก่อนเริ่มส่งข้อมูล
    for (const row of changedRows) {
      const input =
        createProductionPendingPackingUsageInput(
          row,
        );

      const errors =
        validateProductionPendingPackingUsage(
          input,
        );

      if (Object.keys(errors).length > 0) {
        setSaveError(
          `${row.document_no}: ${Object.values(errors).join(", ")}`,
        );

        return;
      }
    }

    setIsSaving(true);

    let savedCount = 0;

    let currentDocumentNo = "";

    try {
      const csrfToken = readCsrfToken();

      for (const row of changedRows) {
        currentDocumentNo = row.document_no;

        const input =
          createProductionPendingPackingUsageInput(
            row,
          );

        const response = await fetch(API_URL, {
          method: "PATCH",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "x-csrf-token": csrfToken,
          },
          body: JSON.stringify(input),
        });

        const result =
          (await response.json()) as UpdateResponse;

        if (!response.ok || result.ok !== true) {
          throw new Error(
            result.ok === false
              ? result.message
              : "ไม่สามารถบันทึกข้อมูลได้",
          );
        }

        if (
          !result.record ||
          result.record.production_order_id !==
            row.production_order_id
        ) {
          throw new Error(
            "ข้อมูลตอบกลับจาก API ไม่ถูกต้อง",
          );
        }

        const savedRecord = result.record;

        savedCount += 1;

        // อัปเดตข้อมูลต้นฉบับเฉพาะแถวที่บันทึกสำเร็จ
        setReportState((current) => {
          if (
            current?.status !== "success" ||
            current.requestKey !== requestKey
          ) {
            return current;
          }

          return {
            ...current,
            sheet: {
              ...current.sheet,
              rows: current.sheet.rows.map(
                (original) =>
                  original.production_order_id ===
                  savedRecord.production_order_id
                    ? {
                        ...savedRecord,
                        no: original.no,
                      }
                    : original,
              ),
            },
          };
        });

        // ใช้ยอดจริงที่ Server ส่งกลับ
        setDraftRows((current) =>
          current
            ? current.map((draft) =>
                draft.production_order_id ===
                savedRecord.production_order_id
                  ? {
                      ...savedRecord,
                      no: draft.no,
                    }
                  : draft,
              )
            : current,
        );
      }

      setDraftRows(null);

      setSaveMessage(
        `บันทึกข้อมูลสำเร็จ ${savedCount.toLocaleString("th-TH")} รายการ`,
      );

      setRequestVersion(
        (current) => current + 1,
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "เกิดข้อผิดพลาดในการบันทึกข้อมูล";

      const documentMessage = currentDocumentNo
        ? `${currentDocumentNo}: ${message}`
        : message;

      if (savedCount > 0) {
        setSaveError(
          `บันทึกสำเร็จแล้ว ${savedCount} รายการ แต่ยังบันทึกไม่ครบ (${documentMessage})`,
        );
      } else {
        setSaveError(documentMessage);
      }
    } finally {
      setIsSaving(false);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="สินค้ารอบรรจุ"
        description="รายงานยอดรับเข้าและยอดจ่ายสะสมตามใบสั่งผลิต"
        actions={
          <>
            {/* <Button
              type="button"
              variant="outline"
              disabled
              title="ยังไม่เปิดใช้งานการนำเข้า Excel"
            >
              <FileSpreadsheet
                className="size-4"
                aria-hidden="true"
              />
              นำเข้า Excel
            </Button> */}

            <Button
              type="button"
              variant="outline"
              disabled
              title="รายการสินค้ารอบรรจุมาจากใบสั่งผลิต"
            >
              <Plus
                className="size-4"
                aria-hidden="true"
              />
              เพิ่มรายการสินค้า
            </Button>
          </>
        }
      />

      {/* Filters */}
      <fieldset
        className="min-w-0 border-0 p-0"
        disabled={isEditing || isSaving}
      >
        <ProductionPendingPackingFilters
          value={filters}
          onChange={handleFiltersChange}
          onReset={handleResetFilters}
        />
      </fieldset>

      {/* Period status and actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {productionPendingPackingPeriodLabel(
              period,
            )}
          </p>

          <p className="text-xs text-muted-foreground">
            {isLoading ? (
              "กำลังโหลดข้อมูลสินค้า..."
            ) : loadError ? (
              "ไม่สามารถแสดงจำนวนรายการได้"
            ) : (
              <>
                แสดง{" "}
                {visibleRows.length.toLocaleString(
                  "th-TH",
                )}{" "}
                จาก{" "}
                {totalRows.length.toLocaleString(
                  "th-TH",
                )}{" "}
                รายการ
              </>
            )}
          </p>

          <p className="text-xs text-muted-foreground">
            {isEditing
              ? `แก้ไขแล้ว ${changedRows.length} รายการ`
              : "ยอดสะสมปัจจุบันตามวันที่ใบสั่งผลิต"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleStartEditing}
            disabled={
              isLoading ||
              isEditing ||
              isSaving ||
              Boolean(loadError) ||
              originalRows.length === 0
            }
          >
            <Pencil
              className="size-4"
              aria-hidden="true"
            />
            แก้ไขข้อมูล
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleReload}
            disabled={
              isLoading ||
              isEditing ||
              isSaving
            }
          >
            <RefreshCw
              className={
                isLoading
                  ? "size-4 animate-spin"
                  : "size-4"
              }
              aria-hidden="true"
            />
            โหลดข้อมูลใหม่
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleCancelEditing}
            disabled={!isEditing || isSaving}
          >
            <RotateCcw
              className="size-4"
              aria-hidden="true"
            />
            ยกเลิกการแก้ไข
          </Button>

          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={
              !isEditing ||
              !hasChanges ||
              isSaving
            }
          >
            {isSaving ? (
              <Loader2
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <Save
                className="size-4"
                aria-hidden="true"
              />
            )}

            {isSaving
              ? "กำลังบันทึก..."
              : "บันทึกข้อมูล"}
          </Button>
        </div>
      </div>

      {/* Edit status */}
      {isEditing && (
        <Alert>
          <Pencil
            className="size-4"
            aria-hidden="true"
          />

          <AlertTitle>
            โหมดแก้ไขข้อมูล
          </AlertTitle>

          <AlertDescription>
            สามารถแก้ไขยอดใช้ผลิต บรรจุสินค้า
            จ่ายอื่น ๆ และยอดโอนทั้ง 4 แห่งได้
            โดยยอดที่กรอกจะแทนที่ยอดสะสมเดิม
          </AlertDescription>
        </Alert>
      )}

      {/* Load error */}
      {loadError && (
        <Alert variant="destructive">
          <AlertTriangle
            className="size-4"
            aria-hidden="true"
          />

          <AlertTitle>
            โหลดข้อมูลไม่สำเร็จ
          </AlertTitle>

          <AlertDescription>
            {loadError}
          </AlertDescription>
        </Alert>
      )}

      {/* Save error */}
      {saveError && (
        <Alert variant="destructive">
          <AlertTriangle
            className="size-4"
            aria-hidden="true"
          />

          <AlertTitle>
            บันทึกข้อมูลไม่ครบถ้วน
          </AlertTitle>

          <AlertDescription>
            {saveError}
          </AlertDescription>
        </Alert>
      )}

      {/* Save success */}
      {saveMessage && (
        <div
          role="status"
          className="rounded-lg border bg-card px-4 py-3 text-sm font-medium text-foreground"
        >
          {saveMessage}
        </div>
      )}

      {/* Report */}
      <div
        className="min-w-0 space-y-5"
        aria-busy={isLoading || isSaving}
      >
        {isLoading ? (
          <div
            role="status"
            className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border bg-card p-6"
          >
            <Loader2
              className="size-6 animate-spin text-muted-foreground"
              aria-hidden="true"
            />

            <p className="text-sm font-medium text-foreground">
              กำลังโหลดข้อมูลสินค้ารอบรรจุ
            </p>

            <p className="text-xs text-muted-foreground">
              กรุณารอสักครู่
            </p>
          </div>
        ) : currentReport?.status === "success" ? (
          <>
            <ProductionPendingPackingSummary
              rows={visibleRows}
            />

            <ProductionPendingPackingTable
              rows={visibleRows}
              totalRows={totalRows}
              onChange={handleUsageChange}
              disabled={!isEditing || isSaving}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
