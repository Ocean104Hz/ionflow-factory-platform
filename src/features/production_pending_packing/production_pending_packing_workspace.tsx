
"use client";

import { businessFetch } from "@/src/lib/factory-path";
import { useEffect, useMemo, useState } from "react";

import {
  AlertTriangle,
  FileSpreadsheet,
  Loader2,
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
  productionPendingPackingPeriodKey,
  productionPendingPackingPeriodLabel,
  type ProductionPendingPackingFilters as FilterValues,
  type ProductionPendingPackingSheet,
} from "./production_pending_packing_domain";

import {
  buildPendingPackingReport,
  getPendingPackingReportUrl,
  type PendingPackingReportResponse,
} from "./production_pending_packing_report";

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
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type ReportState =
  | {
      status: "success";
      requestKey: string;
      sheet: ProductionPendingPackingSheet;
      openingDate: string;
    }
  | {
      status: "error";
      requestKey: string;
      message: string;
    };

type ReportResponse =
  | PendingPackingReportResponse
  | {
      ok: false;
      message?: string;
    };

const EMPTY_ROWS: ProductionPendingPackingSheet["rows"] = [];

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

  /* ------------------------------------------------------------------------ */
  /* Current period                                                           */
  /* ------------------------------------------------------------------------ */

  const period = filters.period;

  const periodKey =
    productionPendingPackingPeriodKey(period);

  const requestKey =
    `${periodKey}:${requestVersion}`;

  const reportUrl =
    getPendingPackingReportUrl(period);

  /* ------------------------------------------------------------------------ */
  /* Load report                                                              */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const controller = new AbortController();

    async function loadReport() {
      try {
        const response = await businessFetch(reportUrl, {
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
              ? result.message ||
                "ไม่สามารถโหลดข้อมูลสินค้ารอบรรจุได้"
              : "ไม่สามารถโหลดข้อมูลสินค้ารอบรรจุได้",
          );
        }

        if (
          typeof result.opening_date !== "string" ||
          !result.period ||
          !Array.isArray(result.items) ||
          !Array.isArray(result.opening_balances) ||
          !Array.isArray(result.movements)
        ) {
          throw new Error(
            "รูปแบบข้อมูลรายงานจาก API ไม่ถูกต้อง",
          );
        }

        const sheet = buildPendingPackingReport(
          period,
          result,
        );

        if (controller.signal.aborted) {
          return;
        }

        setReportState({
          status: "success",
          requestKey,
          sheet,
          openingDate: result.opening_date,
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

  const totalRows =
    currentReport?.status === "success"
      ? currentReport.sheet.rows
      : EMPTY_ROWS;

  /* ------------------------------------------------------------------------ */
  /* Filtered rows                                                            */
  /* ------------------------------------------------------------------------ */

  const visibleRows = useMemo(() => {
    const search = filters.search
      .trim()
      .toLocaleLowerCase("th-TH");

    if (search === "") {
      return totalRows;
    }

    return totalRows.filter(({ item }) =>
      [
        item.code_new,
        item.code_old ?? "",
        item.name,
      ].some((value) =>
        value
          .toLocaleLowerCase("th-TH")
          .includes(search),
      ),
    );
  }, [totalRows, filters.search]);

  /* ------------------------------------------------------------------------ */
  /* Filters                                                                  */
  /* ------------------------------------------------------------------------ */

  function handleFiltersChange(next: FilterValues) {
    const nextPeriodKey =
      productionPendingPackingPeriodKey(next.period);

    if (nextPeriodKey === periodKey) {
      setFilters({
        ...next,
        period,
      });

      return;
    }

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
    setRequestVersion(
      (current) => current + 1,
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Render                                                                   */
  /* ------------------------------------------------------------------------ */

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="สินค้ารอบรรจุ"
        description="รายงานสินค้ารอบรรจุและยอดเคลื่อนไหวตามงวด"
        actions={
          <>
            <Button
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
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled
              title="อยู่ระหว่างพัฒนาระบบเพิ่มรายการสินค้า"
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
      <fieldset className="min-w-0 border-0 p-0">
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
            {productionPendingPackingPeriodLabel(period)}
          </p>

          <p className="text-xs text-muted-foreground">
            {isLoading ? (
              "กำลังโหลดข้อมูลสินค้า..."
            ) : loadError ? (
              "ไม่สามารถแสดงจำนวนรายการได้"
            ) : (
              <>
                แสดง{" "}
                {visibleRows.length.toLocaleString("th-TH")}{" "}
                จาก{" "}
                {totalRows.length.toLocaleString("th-TH")}{" "}
                รายการ
              </>
            )}
          </p>

          <p className="text-xs text-muted-foreground">
            {isLoading
              ? "กำลังโหลดรายงาน"
              : loadError
                ? "โหลดข้อมูลไม่สำเร็จ"
                : "รายงานจากฐานข้อมูลตามงวดที่เลือก"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled
            title="ยอดสรุปคำนวณอัตโนมัติ"
          >
            แก้ไขข้อมูล
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleReload}
            disabled={isLoading}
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
            disabled
          >
            <RotateCcw
              className="size-4"
              aria-hidden="true"
            />
            ยกเลิกการแก้ไข
          </Button>

          <Button
            type="button"
            disabled
            title="อยู่ระหว่างพัฒนาระบบบันทึกรายการเคลื่อนไหว"
          >
            <Save
              className="size-4"
              aria-hidden="true"
            />
            บันทึกข้อมูล
          </Button>
        </div>
      </div>

      {/* Error */}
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

      {/* Report */}
      <div
        className="min-w-0 space-y-5"
        aria-busy={isLoading}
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
            {/* Summary */}
            <ProductionPendingPackingSummary
              rows={visibleRows}
            />

            {/* Main table */}
            <ProductionPendingPackingTable
              rows={visibleRows}
              totalRows={totalRows}
              onChange={() => undefined}
              disabled
            />
          </>
        ) : null}
      </div>
    </div>
  );
}
