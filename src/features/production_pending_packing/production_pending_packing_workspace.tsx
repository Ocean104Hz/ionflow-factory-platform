
"use client";

import { useMemo, useState } from "react";

import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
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
  PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS,
  blankProductionPendingPackingSheet,
  blankProductionPendingPackingSummary,
  createProductionPendingPackingDailyEntries,
  createProductionPendingPackingYearMonths,
  productionPendingPackingPeriodKey,
  productionPendingPackingPeriodLabel,
  type ProductionPendingPackingFilters as FilterValues,
  type ProductionPendingPackingCreateInput,
  type ProductionPendingPackingRow,
  type ProductionPendingPackingSheet,
  type ProductionPendingPackingSummaryField,
} from "./production_pending_packing_domain";

import {
  ProductionPendingPackingCreateForm,
} from "./production_pending_packing_create_form";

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

type Notice = {
  tone: "success" | "error" | "info";
  title: string;
  text: string;
};

type SheetStore = Record<
  string,
  ProductionPendingPackingSheet
>;

/* -------------------------------------------------------------------------- */
/* Workspace                                                                  */
/* -------------------------------------------------------------------------- */

export function ProductionPendingPackingWorkspace() {
  const [filters, setFilters] = useState<FilterValues>(
    DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS,
  );

  const [savedSheets, setSavedSheets] =
    useState<SheetStore>({});

  const [draft, setDraft] =
    useState<ProductionPendingPackingSheet>(() =>
      blankProductionPendingPackingSheet(
        DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS.period,
      ),
    );

  const [isEditing, setIsEditing] = useState(false);

  const [createFormOpen, setCreateFormOpen] =
  useState(false);

  const [notice, setNotice] =
    useState<Notice | null>(null);

  /* ------------------------------------------------------------------------ */
  /* Current period                                                           */
  /* ------------------------------------------------------------------------ */

  const periodKey = productionPendingPackingPeriodKey(
    filters.period,
  );

  const savedSheet = useMemo(
    () =>
      savedSheets[periodKey] ??
      blankProductionPendingPackingSheet(filters.period),
    [savedSheets, periodKey, filters.period],
  );

  const hasUnsavedChanges =
    JSON.stringify(draft) !== JSON.stringify(savedSheet);

  /* ------------------------------------------------------------------------ */
  /* Filtered rows                                                            */
  /* ------------------------------------------------------------------------ */

  const visibleRows = useMemo(() => {
    const search = filters.search
      .trim()
      .toLocaleLowerCase("th-TH");

    if (search === "") {
      return draft.rows;
    }

    return draft.rows.filter(({ item }) =>
      [
        item.code_new,
        item.code_old ?? "",
        item.name,
      ].some((value) =>
        value.toLocaleLowerCase("th-TH").includes(search),
      ),
    );
  }, [draft.rows, filters.search]);

  const totalRows = draft.rows;

  /* ------------------------------------------------------------------------ */
  /* Filters                                                                  */
  /* ------------------------------------------------------------------------ */

  function handleFiltersChange(next: FilterValues) {
    const nextPeriodKey =
      productionPendingPackingPeriodKey(next.period);

    if (nextPeriodKey === periodKey) {
      setFilters(next);
      return;
    }

    if (hasUnsavedChanges) {
      setNotice({
        tone: "error",
        title: "มีข้อมูลที่ยังไม่ได้บันทึก",
        text: "กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนเปลี่ยนงวด",
      });

      return;
    }

    const nextSheet =
      savedSheets[nextPeriodKey] ??
      blankProductionPendingPackingSheet(next.period);

    setFilters(next);
    setDraft(nextSheet);
    setIsEditing(false);
    setNotice(null);
  }

  function handleResetFilters() {
    handleFiltersChange({
      ...DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS,
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Summary changes                                                          */
  /* ------------------------------------------------------------------------ */

  function handleSummaryChange(
    codeNew: string,
    field: ProductionPendingPackingSummaryField,
    value: string,
  ) {
    if (!isEditing) {
      return;
    }

    setDraft((current) => ({
      ...current,
      rows: current.rows.map((row) =>
        row.item.code_new === codeNew
          ? {
              ...row,
              summary: {
                ...row.summary,
                [field]: value,
              },
            }
          : row,
      ),
    }));

    setNotice(null);
  }

  /* ------------------------------------------------------------------------ */
  /* Edit mode                                                                */
  /* ------------------------------------------------------------------------ */

  function handleToggleEdit() {
    if (hasUnsavedChanges) {
      return;
    }

    setIsEditing((current) => !current);
    setNotice(null);
  }

  /* ------------------------------------------------------------------------ */
  /* Save                                                                     */
  /* ------------------------------------------------------------------------ */

  function handleSave() {
    if (!isEditing || !hasUnsavedChanges) {
      return;
    }

    const hasInvalidQuantity = draft.rows.some((row) =>
      PRODUCTION_PENDING_PACKING_SUMMARY_FIELDS.some(
        (field) => {
          const value = row.summary[field].trim();

          return (
            value !== "" &&
            !/^\d+(?:\.\d+)?$/.test(value)
          );
        },
      ),
    );

    if (hasInvalidQuantity) {
      setNotice({
        tone: "error",
        title: "พบข้อมูลตัวเลขไม่ถูกต้อง",
        text: "กรุณาตรวจสอบช่องที่มีสีเตือนก่อนบันทึกข้อมูล",
      });

      return;
    }

    setSavedSheets((current) => ({
      ...current,
      [periodKey]: draft,
    }));

    setIsEditing(false);

    setNotice({
      tone: "success",
      title: "บันทึกข้อมูลหน้าบ้านสำเร็จ",
      text: "ข้อมูลถูกเก็บชั่วคราวในหน้านี้ ยังไม่ได้บันทึกลงฐานข้อมูล",
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Discard                                                                  */
  /* ------------------------------------------------------------------------ */

  function handleDiscard() {
    setDraft(savedSheet);
    setIsEditing(false);

    setNotice({
      tone: "info",
      title: "ยกเลิกการแก้ไขแล้ว",
      text: "ข้อมูลกลับเป็นฉบับที่บันทึกไว้ล่าสุดในหน้านี้",
    });
  }

  /* ------------------------------------------------------------------------ */
  /* Reload                                                                   */
  /* ------------------------------------------------------------------------ */

  function handleReload() {
    if (hasUnsavedChanges) {
      return;
    }

    setDraft(savedSheet);
    setIsEditing(false);

    setNotice({
      tone: "info",
      title: "โหลดข้อมูลใหม่แล้ว",
      text: "แสดงข้อมูลที่เก็บไว้ชั่วคราวในหน้าบ้าน",
    });
  }


  /* ------------------------------------------------------------------------ */
  /* Create product                                                           */
  /* ------------------------------------------------------------------------ */

  function handleOpenCreateForm() {
    if (filters.period.view !== "MONTH") {
      return;
    }

    setNotice(null);
    setCreateFormOpen(true);
  }

  function handleCreateProduct(
    input: ProductionPendingPackingCreateInput,
  ): boolean {
    const period = filters.period;

    if (period.view !== "MONTH") {
      return false;
    }

    const codeNew = input.code_new.trim();
    const codeOld = input.code_old.trim();
    const name = input.name.trim();

    if (codeNew === "" || name === "") {
      return false;
    }

    const normalizedCode = codeNew.toUpperCase();

    const duplicateCode = draft.rows.some(
      (row) =>
        row.item.code_new.trim().toUpperCase() ===
        normalizedCode,
    );

    if (duplicateCode) {
      return false;
    }

    const nextNo =
      draft.rows.reduce(
        (maximum, row) =>
          Math.max(maximum, row.item.no),
        0,
      ) + 1;

    const dailyEntries =
      createProductionPendingPackingDailyEntries(
        period.year_be,
        period.month,
      );

    const submittedDaily = new Map(
      input.daily.map((entry) => [
        entry.date,
        entry.values,
      ]),
    );

    const daily = dailyEntries.map((entry) => {
      const submittedValues = submittedDaily.get(
        entry.date,
      );

      return {
        date: entry.date,
        values: submittedValues
          ? { ...submittedValues }
          : { ...entry.values },
      };
    });

    const newRow: ProductionPendingPackingRow = {
      item: {
        no: nextNo,
        code_new: codeNew,
        code_old: codeOld || null,
        name,
      },

      summary:
        blankProductionPendingPackingSummary(),

      daily,

      year_months:
        createProductionPendingPackingYearMonths(),

      remark: "",
    };

    setDraft((current) => ({
      ...current,
      rows: [...current.rows, newRow],
    }));

    setFilters((current) => ({
      ...current,
      search: "",
    }));

    setIsEditing(true);
    setCreateFormOpen(false);

    setNotice({
      tone: "success",
      title: "เพิ่มรายการสินค้าแล้ว",
      text: `เพิ่ม ${codeNew} ${name} ลงฉบับร่างแล้ว กรุณากดบันทึกข้อมูล`,
    });

    return true;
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
              title="ยังไม่ได้สร้างหน้าต่างนำเข้า Excel"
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
  onClick={handleOpenCreateForm}
  disabled={
    filters.period.view !== "MONTH" ||
    createFormOpen
  }
  title={
    filters.period.view !== "MONTH"
      ? "กรุณาเลือกมุมมองรายเดือน"
      : "เพิ่มรายการสินค้ารอบรรจุ"
  }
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
            {productionPendingPackingPeriodLabel(
              filters.period,
            )}
          </p>

          <p className="text-xs text-muted-foreground">
            แสดง{" "}
            {visibleRows.length.toLocaleString("th-TH")}{" "}
            จาก{" "}
            {draft.rows.length.toLocaleString("th-TH")}{" "}
            รายการ
          </p>

          <p className="text-xs text-muted-foreground">
            {hasUnsavedChanges
              ? "มีการแก้ไขที่ยังไม่ได้บันทึก"
              : isEditing
                ? "กำลังแก้ไขข้อมูลหน้าบ้าน"
                : "รายงานตามงวดที่เลือก"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleToggleEdit}
            disabled={hasUnsavedChanges}
          >
            {isEditing
              ? "กลับรายงานรวม"
              : "แก้ไขข้อมูล"}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleReload}
            disabled={hasUnsavedChanges}
          >
            <RefreshCw
              className="size-4"
              aria-hidden="true"
            />
            โหลดข้อมูลใหม่
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleDiscard}
            disabled={!isEditing || !hasUnsavedChanges}
          >
            <RotateCcw
              className="size-4"
              aria-hidden="true"
            />
            ยกเลิกการแก้ไข
          </Button>

          <Button
            type="button"
            onClick={handleSave}
            disabled={!isEditing || !hasUnsavedChanges}
          >
            <Save
              className="size-4"
              aria-hidden="true"
            />
            บันทึกข้อมูล
          </Button>
        </div>
      </div>

      {/* Notice */}
      {notice && (
        <Alert
          variant={
            notice.tone === "error"
              ? "destructive"
              : "default"
          }
        >
          {notice.tone === "success" ? (
            <CheckCircle2
              className="size-4"
              aria-hidden="true"
            />
          ) : notice.tone === "error" ? (
            <AlertTriangle
              className="size-4"
              aria-hidden="true"
            />
          ) : (
            <RefreshCw
              className="size-4"
              aria-hidden="true"
            />
          )}

          <AlertTitle>{notice.title}</AlertTitle>

          <AlertDescription>
            {notice.text}
          </AlertDescription>
        </Alert>
      )}

      {/* Summary */}
      <ProductionPendingPackingSummary
        rows={visibleRows}
      />

{/* Main table */}
<ProductionPendingPackingTable
  rows={visibleRows}
  totalRows={totalRows}
  onChange={handleSummaryChange}
  disabled={!isEditing}
/>

{/* Create product dialog */}
<ProductionPendingPackingCreateForm
  open={createFormOpen}
  period={filters.period}
  onOpenChange={setCreateFormOpen}
  onCreate={handleCreateProduct}
/>
    </div>
  );
}
