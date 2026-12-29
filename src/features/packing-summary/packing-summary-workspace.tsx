"use client";

import { DocumentEditBanner } from "@/src/components/factory/document-edit-banner";
import { useMemo, useState } from "react";
import { DocumentNumberGeneratorDialog } from "@/src/components/factory/document-number-generator";
import type { NumberReservation } from "@/src/lib/document-number/contract";
import { Plus, Trash2, Upload, PackageSearch, Search } from "lucide-react";
import {
  DocumentViewActions,
  PageHeader,
  SectionCard,
  FactoryDataTable,
  HistoryFilterBar,
  Pagination,
} from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
// import { Checkbox } from "@/src/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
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

import {
  PackagingLoadStatus,
  usePackagingData,
} from "../packaging-reports/packaging-client";
import ThaiBuddhistDatePicker from "@/src/components/ui/thai-buddhist-date-picker";
import { formatThaiDate, todayInBangkok } from "@/src/lib/date/thai-date";
import {
  packingSizeUnit,
  type PackingItem,
  type PackingStockProductOption,
  type PackingSummary,
  type PackingSummaryData,
} from "./packing-summary-domain";
import { MasterSelect } from "@/src/features/master-data/master-select";
import { exportPackingSummaryExcel } from "./packing-summary-excel";
import { PackingSummaryPrintPreview } from "./packing-summary-print-preview";
import { PackingSummaryRowActions } from "./packing-summary-row-actions";
import { PackingSummaryStockProductModal } from "./packing-summary-stock-product-modal";
import { packingSummaryExport } from "./packing-summary-export";

function emptyItem(id = crypto.randomUUID()): PackingItem {
  return {
    id,
    productName: "",
    sizeKg: "",
    sizeUnit: "",
    quantity: "",
    unit: "",
    remark: "",
    stockItemId: null,
    productCode: null,
    stockPeriod: null,
    unitRef: null,
  };
}

function isBlankItem(item: PackingItem): boolean {
  return (
    [
      item.productName,
      item.sizeKg,
      item.sizeUnit ?? "",
      item.quantity,
      item.unit,
      item.remark,
    ].every((value) => !value.trim()) &&
    !item.stockItemId &&
    !item.productCode &&
    !item.stockPeriod &&
    !item.unitRef
  );
}

const blankSigners = {
  packer: "",
  supervisor: "",
  packingHead: "",
  approver: "",
};

const signerFields = [
  { key: "packer", label: "ผู้สั่งแพ็ค / ผู้จ่ายกระสอบ" },
  { key: "supervisor", label: "เจ้าหน้าที่ QC." },
  { key: "packingHead", label: "หัวหน้าแพ็ก / ผู้เบิกกระสอบ" },
  { key: "approver", label: "ผู้อนุมัติ" },
] as const;

export function PackingSummaryWorkspace() {
  const [location, setLocation] = useState("");
  // The day the blank form was opened: its starting date, not an unsaved change.
  const [openedDate, setOpenedDate] = useState(() => todayInBangkok());
  const [date, setDate] = useState(openedDate);
  const [documentNo, setDocumentNo] = useState("");
  const [numberOpen, setNumberOpen] = useState(false);
  const [numberReservation, setNumberReservation] =
    useState<NumberReservation | null>(null);
  const [items, setItems] = useState<PackingItem[]>([
    emptyItem("initial-item"),
  ]);
  const [signers, setSigners] = useState(blankSigners);
  const [reportIds, setReportIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<PackingSummary | null>(null);
  const [view, setView] = useState<PackingSummary | null>(null);
  const [printRecord, setPrintRecord] = useState<PackingSummary | null>(null);
  const [reportsRecord, setReportsRecord] = useState<PackingSummary | null>(
    null,
  );
  const [confirm, setConfirm] = useState<{
    kind: "export" | "delete";
    record: PackingSummary;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [tab, setTab] = useState("history");
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  // const [selectReports, setSelectReports] = useState(false);
  // null = ปิด, "__new" = เพิ่มแถวใหม่ (หรือเติมแถวแรกถ้าว่าง), string = แก้แถวที่มี id นั้น
  const [pickerTargetId, setPickerTargetId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const source = usePackagingData<PackingSummaryData>("packing_summary");
  const { data, busy, loading, error } = source;
  const reports = data?.reports ?? [];
  const nameFor = (id: string) =>
    reports.find((report) => report.id === id)?.documentNumber ?? id;
  // const available = reports.filter(
  //   (report) =>
  //     !report.linkedSummaryId || report.linkedSummaryId === editing?.id,
  // );
  const filtered = (data?.records ?? []).filter(
    (record) =>
      (!from || record.date >= from) &&
      (!to || record.date <= to) &&
      [
        record.documentNo,
        record.location,
        ...record.items.map((item) => item.productName),
        ...record.reportIds.map(nameFor),
      ].some((value) =>
        value.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const [pageSize, setPageSize] = useState(10);
  // Row ids are generated, so a blank form is compared without them.
  const contentOf = (record: Pick<PackingSummary, "location" | "date" | "documentNo" | "items" | "signers" | "reportIds">) =>
    JSON.stringify([record.location, record.date, record.documentNo, record.items.map((item) => ({ ...item, id: "" })), record.signers, record.reportIds]);
  const hasUnsavedChanges = contentOf({ location, date, documentNo, items, signers, reportIds }) !==
    contentOf(editing ?? { location: "", date: openedDate, documentNo: "", items: [emptyItem("")], signers: blankSigners, reportIds: [] });
  const activePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  const pickerTargetItem =
    pickerTargetId && pickerTargetId !== "__new"
      ? items.find((item) => item.id === pickerTargetId)
      : undefined;

  function open(saved: PackingSummary | null) {
    const record = saved && {
      ...saved,
      items: saved.items.map((item) => ({ ...item, sizeUnit: packingSizeUnit(item) })),
    };
    setNumberReservation(null);
    setPickerTargetId(null);
    setEditing(record);
    setLocation(record?.location ?? "");
    const today = todayInBangkok();
    setOpenedDate(today);
    setDate(record?.date ?? today);
    setDocumentNo(record?.documentNo ?? "");
    setItems(record?.items ?? [emptyItem()]);
    setSigners(record?.signers ?? blankSigners);
    setReportIds(record?.reportIds ?? []);
    setNotice("");
    setSaveError("");
    setTab("form");
  }

  /** The clicked row comes first, then blank rows, then new rows at the end. */
  function handleSelectStockProducts(products: PackingStockProductOption[]) {
    const patches = products.map(
      (product): Partial<PackingItem> => ({
        productName: product.name.trim(),
        unit: product.unit ?? "",
        stockItemId: product.itemId,
        productCode: product.code,
        stockPeriod: product.periodDate,
        unitRef: product.unitRef ?? null,
      }),
    );

    setItems((current) => {
      const next = [...current];
      const clicked = next.findIndex((item) => item.id === pickerTargetId);
      const targets = [
        ...(clicked >= 0 ? [clicked] : []),
        ...next.flatMap((item, index) =>
          index !== clicked && isBlankItem(item) ? [index] : [],
        ),
      ];

      patches.forEach((patch, order) => {
        const index = targets[order] ?? next.length;
        next[index] = { ...(next[index] ?? emptyItem()), ...patch };
      });
      return next;
    });

    setPickerTargetId(null);
  }

  async function save() {
    if (busy || loading || error) return;
    if (
      !editing &&
      (!numberReservation ||
        numberReservation.documentNo !== documentNo ||
        numberReservation.documentDate !== date ||
        !(Date.parse(numberReservation.expiresAt) > Date.now()))
    ) {
      setSaveError("Generate a new document number matching the date.");
      return;
    }
    setNotice("");
    setSaveError("");
    try {
      const saved = await source.mutate<PackingSummary>({
        action: "save",
        document: {
          id: editing?.id ?? "",
          updatedAt: editing?.updatedAt ?? "",
          location,
          date,
          documentNo,
          items,
          signers,
          reportIds,
        },
        ...(!editing ? { numberReservationId: numberReservation?.id } : {}),
      });
      open(saved);
      setNotice(`บันทึก ${saved.documentNo} เรียบร้อยแล้ว`);
      setSearch("");
      setFrom("");
      setTo("");
      setPage(1);
      setTab("history");
      source.retry();
    } catch (issue) {
      setSaveError(issue instanceof Error ? issue.message : "บันทึกไม่สำเร็จ");
    }
  }

  async function remove(record: PackingSummary) {
    setNotice("");
    setActionError("");
    try {
      await source.mutate({
        action: "delete",
        id: record.id,
        updatedAt: record.updatedAt,
      });
      if (editing?.id === record.id) {
        open(null);
        setTab("history");
      }
      setNotice(`ลบ ${record.documentNo} เรียบร้อยแล้ว`);
      source.retry();
    } catch (issue) {
      setActionError(
        issue instanceof Error ? issue.message : "ลบข้อมูลไม่สำเร็จ",
      );
    }
  }

  async function exportExcel(record: PackingSummary) {
    setNotice("");
    setActionError("");
    setExporting(true);
    try {
      await exportPackingSummaryExcel(record);
    } catch {
      setActionError("นำออก Excel ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setExporting(false);
    }
  }

  const total = useMemo(
    () =>
      items.reduce((sum, item) => {
        const value = Number(item.quantity);
        return sum + (Number.isFinite(value) && value > 0 ? value : 0);
      }, 0),
    [items],
  );

  function updateItem(id: string, patch: Partial<PackingItem>) {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function removeItem(id: string) {
    setItems((current) => {
      if (current.length > 1) {
        return current.filter((item) => item.id !== id);
      }
      return current.map((item) =>
        item.id === id ? emptyItem(item.id) : item,
      );
    });
  }

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      {tab === "form" && editing && (
        <DocumentEditBanner
          documentNumber={editing.documentNo}
          unsaved={hasUnsavedChanges}
          disabled={busy}
          onCancel={() => {
            open(null);
            setTab("history");
          }}
        />
      )}
      <PageHeader
        title="ใบแจ้งสั่งแพ็คสินค้า"
        description="บันทึกรายการสินค้าและผูกรายงานการบรรจุ iTech ได้ตามต้องการ"
        actions={
          <DocumentViewActions
            showingForm={tab === "form"}
            disabled={busy}
            onCreate={() => open(null)}
            unsaved={hasUnsavedChanges}
            onHistory={() => setTab("history")}
          />
        }
      />
      <PackagingLoadStatus
        loading={loading}
        error={error}
        retry={source.retry}
      />
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-danger">
          {actionError}
        </p>
      )}
      <div className="space-y-5">
        {tab === "form" && (
          <div className="space-y-5">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <fieldset disabled={busy} className="min-w-0 space-y-5">
                <SectionCard
                  title="ส่วนหัวเอกสาร"
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      title="รอเชื่อมระบบนำเข้า Excel"
                    >
                      <Upload className="size-4" />
                      นำเข้า Excel
                    </Button>
                  }
                >
                  <div className="grid items-end gap-4 md:grid-cols-3">
                    <MasterSelect
                      kind="sites"
                      label="สถานที่"
                      value={location}
                      onChange={setLocation}
                      optional={false}
                    />

                    <ThaiBuddhistDatePicker
                      labelClassName="leading-none"
                      label="วันที่"
                      value={date}
                      onChange={(next) => {
                        if (!editing && next !== date)
                          setNumberReservation(null);
                        setDate(next);
                      }}
                    />

                    <div className="min-w-0 space-y-2">
                      <Label htmlFor="pack-number">เลขที่เอกสาร</Label>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          id="pack-number"
                          value={documentNo}
                          readOnly
                          placeholder="กรุณาสร้างเลขเอกสาร"
                          className="min-w-0 flex-1 bg-muted/40"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          className="shrink-0 factory-itech-button-outline"
                          disabled={Boolean(editing)}
                          onClick={() => setNumberOpen(true)}
                        >
                          สร้างเลข
                        </Button>
                      </div>
                    </div>
{/*
                    <div className="space-y-2 md:col-span-3">
                      <Label htmlFor="pack-report-refs">
                        อ้างอิงเอกสาร ใบรายงานการบรรจุปุ๋ยอินทรีย์
                      </Label>

                      <div className="flex flex-wrap gap-2">
                        <Input
                          id="pack-report-refs"
                          readOnly
                          value={reportIds.map(nameFor).join(", ")}
                          placeholder="ยังไม่ได้เลือกเอกสารอ้างอิง"
                          className="min-w-44 flex-1"
                        />
                        <Button
                          type="button"
                          disabled={loading || Boolean(error)}
                          onClick={() => setSelectReports(true)}
                        >
                          <Link2 className="size-4" />
                          ผูกกับใบรายงานการบรรจุ
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!reportIds.length}
                          onClick={() => setReportIds([])}
                        >
                          ล้างการผูก
                        </Button>
                      </div>
                    </div> */}
                  </div>
                </SectionCard>

                <SectionCard
                  title="รายการสินค้า"
                  contentClassName="space-y-4 px-0"
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          setItems((current) => [...current, emptyItem()])
                        }
                      >
                        <Plus className="size-4" />
                        เพิ่มรายการ
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loading || Boolean(error)}
                        title="เลือกสินค้าจากสต๊อกสินค้า"
                        onClick={() => setPickerTargetId("__new")}
                      >
                        <PackageSearch className="size-4" />
                        เลือกจากสต๊อกสินค้า
                      </Button>
                    </div>
                  }
                >
                  <div
                    role="region"
                    tabIndex={0}
                    aria-label="ตารางรายการสินค้า"
                    className="overflow-x-auto"
                  >
                    <table className="w-full min-w-295 text-sm">
                      <thead className="bg-muted/40">
                        <tr className="border-b">
                          {[
                            "ลำดับ",
                            "รายการสินค้า",
                            "ขนาด",
                            "หน่วยนับ(ขนาด)",
                            "จำนวน",
                            "หน่วยนับ",
                            "หมายเหตุ",
                            "Action",
                          ].map((heading) => (
                            <th
                              key={heading}
                              className="px-3 py-3 text-left font-medium"
                            >
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>

                      <tbody>
                        {items.map((item, index) => (
                          <tr key={item.id} className="border-b last:border-0">
                            <td className="px-3 py-2 text-center">
                              {index + 1}
                            </td>
                            <td className="min-w-64 p-2">
                              <Button
                                type="button"
                                variant="outline"
                                aria-haspopup="dialog"
                                aria-label={`สินค้า ${index + 1}: ${item.productName || "ยังไม่ได้เลือก"}`}
                                title={item.productName || "เลือกรายการสินค้า"}
                                disabled={loading || Boolean(error)}
                                onClick={() => setPickerTargetId(item.id)}
                                className="h-9 w-full min-w-0 justify-between gap-2 px-3 font-normal"
                              >
                                <span
                                  className={`min-w-0 flex-1 truncate text-left ${
                                    item.productName
                                      ? "text-foreground"
                                      : "text-muted-foreground"
                                  }`}
                                >
                                  {item.productName || "เลือกรายการสินค้า"}
                                </span>
                                <span className="flex h-5 shrink-0 items-center border-l pl-2 text-muted-foreground">
                                  <Search className="size-4" aria-hidden="true" />
                                </span>
                              </Button>
                            </td>

                            <td className="min-w-28 p-2">
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                aria-label={`ขนาด ${index + 1}`}
                                value={item.sizeKg}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    sizeKg: e.target.value,
                                  })
                                }
                                placeholder="ขนาด"
                              />
                            </td>

                            <td className="min-w-36 p-2">
                              <div className="**:data-[slot=label]:sr-only **:data-[slot=select-trigger]:w-full">
                                <MasterSelect
                                  kind="units"
                                  label={`หน่วยนับ(ขนาด) ${index + 1}`}
                                  value={item.sizeUnit ?? ""}
                                  showCode={false}
                                  optional={false}
                                  onChange={(sizeUnit) =>
                                    updateItem(item.id, { sizeUnit })
                                  }
                                />
                              </div>
                            </td>

                            <td className="min-w-32 p-2">
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                aria-label={`จำนวน ${index + 1}`}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    quantity: e.target.value,
                                  })
                                }
                                placeholder="จำนวน"
                              />
                            </td>

                            <td className="min-w-36 p-2">
                              <div className="**:data-[slot=label]:sr-only **:data-[slot=select-trigger]:w-full">
                                <MasterSelect
                                  kind="units"
                                  label={`หน่วยนับ ${index + 1}`}
                                  value={item.unit}
                                  showCode={false}
                                  optional={false}
                                  // unitRef holds the stock item's own unit only
                                  onChange={(unit) =>
                                    updateItem(item.id, { unit, unitRef: null })
                                  }
                                />
                              </div>
                            </td>

                            <td className="min-w-48 p-2">
                              <Input
                                aria-label={`หมายเหตุ ${index + 1}`}
                                value={item.remark}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    remark: e.target.value,
                                  })
                                }
                                placeholder="หมายเหตุ"
                              />
                            </td>

                            <td className="p-2 text-center">
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                className="text-destructive"
                                disabled={
                                  items.length === 1 && isBlankItem(item)
                                }
                                onClick={() => removeItem(item.id)}
                                title={
                                  items.length === 1
                                    ? "ล้างข้อมูลรายการนี้"
                                    : "ลบรายการ"
                                }
                                aria-label={
                                  items.length === 1
                                    ? `ล้างข้อมูลรายการ ${index + 1}`
                                    : `ลบรายการ ${index + 1}`
                                }
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end px-5 text-sm font-semibold">
                    รวมจำนวน:{" "}
                    <span className="ml-2 tabular-nums">
                      {total.toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </SectionCard>

                <SectionCard title="รายชื่อผู้ลงนาม">
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {signerFields.map((field) => (
                      <div key={field.key} className="space-y-2">
                        <Label htmlFor={`signer-${field.key}`}>
                          {field.label}
                        </Label>
                        <Input
                          id={`signer-${field.key}`}
                          value={signers[field.key]}
                          onChange={(e) =>
                            setSigners((current) => ({
                              ...current,
                              [field.key]: e.target.value,
                            }))
                          }
                          placeholder="ชื่อ-สกุล"
                        />
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <div className="flex flex-wrap items-center justify-end gap-3">
                  {saveError && (
                    <p role="alert" className="mr-auto text-sm text-danger">
                      {saveError}
                    </p>
                  )}
                  <Button type="submit" disabled={loading || Boolean(error)}>
                    {busy
                      ? "กำลังบันทึก…"
                      : editing
                        ? "บันทึกการแก้ไข"
                        : "บันทึก"}
                  </Button>
                </div>
              </fieldset>
            </form>
          </div>
        )}

        {tab === "history" && (
          <div className="min-w-0 space-y-4">
            <HistoryFilterBar
              title="ประวัติใบแจ้งสั่งแพ็คสินค้า"
              search={search}
              from={from}
              to={to}
              pageSize={pageSize}
              pageSizeOptions={[5, 10, 20, 50, 100]}
              filteredCount={filtered.length}
              totalCount={data?.records.length ?? 0}
              searchPlaceholder="ค้นหา (เลขที่เอกสาร/สถานที่/สินค้า/รายงานอ้างอิง)"
              dateError={
                from && to && from > to
                  ? "วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น"
                  : undefined
              }
              onSearchChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              onFromChange={(value) => {
                setFrom(value);
                setPage(1);
              }}
              onToChange={(value) => {
                setTo(value);
                setPage(1);
              }}
              onPageSizeChange={(value) => {
                setPageSize(value);
                setPage(1);
              }}
              onClear={() => {
                setSearch("");
                setFrom("");
                setTo("");
                setPage(1);
              }}
            />

            {!loading && !error && (
              <FactoryDataTable
                variant="history"
                selection={{ ...packingSummaryExport, allRows: filtered }}
                rows={filtered.slice(
                  (activePage - 1) * pageSize,
                  activePage * pageSize,
                )}
                rowKey={(record) => record.id}
                minWidth={760}
                columns={[
                  {
                    key: "no",
                    label: "เลขที่เอกสาร",
                    render: (record) => record.documentNo,
                  },
                  {
                    key: "date",
                    label: "วันที่",
                    render: (record) => formatThaiDate(record.date) || "—",
                  },
                  {
                    key: "location",
                    label: "สถานที่",
                    render: (record) => record.location,
                  },
                  {
                    key: "items",
                    label: "รายการสินค้า",
                    render: (record) => record.items.length,
                  },
                  {
                    key: "reports",
                    label: "รายงานอ้างอิง",
                    render: (record) =>
                      record.reportIds.map(nameFor).join(", ") || "—",
                  },
                  {
                    key: "actions",
                    label: "จัดการ",
                    render: (record) => (
                      <PackingSummaryRowActions
                        documentNo={record.documentNo}
                        busy={busy}
                        exporting={exporting}
                        onView={() => setView(record)}
                        onPrint={() => setPrintRecord(record)}
                        onEdit={() => open(record)}
                        onViewReports={() => setReportsRecord(record)}
                        onExport={() => setConfirm({ kind: "export", record })}
                        onDelete={() => setConfirm({ kind: "delete", record })}
                      />
                    ),
                  },
                ]}
                pagination={
                  <Pagination
                    page={activePage}
                    pageSize={pageSize}
                    total={filtered.length}
                    onChange={setPage}
                  />
                }
              />
            )}
          </div>
        )}
      </div>
      {/* <Dialog open={selectReports} onOpenChange={setSelectReports}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>ผูกกับใบรายงานการบรรจุ</DialogTitle>
            <DialogDescription>
              เลือกได้หลายรายงานของ iTech ระบบจะบันทึกการผูกเมื่อกดบันทึก
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50dvh] space-y-2 overflow-auto">
            {available.length === 0 && (
              <p className="text-sm text-muted-foreground">
                ไม่มีรายงาน iTech ที่พร้อมให้เลือก
              </p>
            )}
            {available.map((report) => (
              <div
                key={report.id}
                className="flex items-center gap-3 rounded-md border p-3"
              >
                <Checkbox
                  id={`link-${report.id}`}
                  checked={reportIds.includes(report.id)}
                  onCheckedChange={(checked) =>
                    setReportIds((ids) =>
                      checked === true
                        ? [...new Set([...ids, report.id])]
                        : ids.filter((id) => id !== report.id),
                    )
                  }
                />
                <Label htmlFor={`link-${report.id}`}>
                  {report.documentNumber} ·{" "}
                  {report.status === "DRAFT" ? "แบบร่าง" : "บันทึกแล้ว"}
                </Label>
              </div>
            ))}
          </div>
          <Button type="button" onClick={() => setSelectReports(false)}>
            ตกลง
          </Button>
        </DialogContent>
      </Dialog> */}
      <Dialog
        open={view !== null}
        onOpenChange={(open) => {
          if (!open) setView(null);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>ใบแจ้งสั่งแพ็ค {view?.documentNo}</DialogTitle>
            <DialogDescription>
              {view?.location} · {view ? formatThaiDate(view.date) || "—" : ""}
            </DialogDescription>
          </DialogHeader>
          {view && (
            <>
              <p className="text-sm">
                รายงานอ้างอิง {view.reportIds.map(nameFor).join(", ") || "—"}
              </p>
              <FactoryDataTable
                rows={view.items}
                rowKey={(item) => item.id}
                columns={[
                  {
                    key: "product",
                    label: "สินค้า",
                    render: (item) => item.productName,
                  },
                  {
                    key: "size",
                    label: "ขนาด",
                    render: (item) => item.sizeKg || "—",
                  },
                  {
                    key: "sizeUnit",
                    label: "หน่วยนับ(ขนาด)",
                    render: (item) => packingSizeUnit(item) || "—",
                  },
                  {
                    key: "qty",
                    label: "จำนวน",
                    render: (item) => item.quantity,
                  },
                  {
                    key: "unit",
                    label: "หน่วยนับ",
                    render: (item) => item.unit,
                  },
                  {
                    key: "remark",
                    label: "หมายเหตุ",
                    render: (item) => item.remark || "—",
                  },
                ]}
              />
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {signerFields.map(({ key, label }) => (
                  <div key={key}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{view.signers[key] || "—"}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={reportsRecord !== null}
        onOpenChange={(open) => {
          if (!open) setReportsRecord(null);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>ใบรายงานการบรรจุปุ๋ยอินทรีย์ ที่ผูกไว้</DialogTitle>
            <DialogDescription>
              ใบแจ้งสั่งแพ็คสินค้า {reportsRecord?.documentNo} • อ้างอิง{" "}
              {reportsRecord?.reportIds.length ?? 0} เอกสาร
            </DialogDescription>
          </DialogHeader>
          {reportsRecord?.reportIds.length ? (
            <FactoryDataTable
              rows={reports.filter((report) =>
                reportsRecord.reportIds.includes(report.id),
              )}
              rowKey={(report) => report.id}
              columns={[
                {
                  key: "no",
                  label: "เลขที่เอกสาร",
                  render: (report) => report.documentNumber,
                },
                {
                  key: "date",
                  label: "วันที่",
                  render: (report) =>
                    formatThaiDate(report.documentDate) || "—",
                },
                {
                  key: "status",
                  label: "สถานะ",
                  render: (report) =>
                    report.status === "DRAFT" ? "แบบร่าง" : "บันทึกแล้ว",
                },
              ]}
            />
          ) : (
            reportsRecord && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                ยังไม่พบใบรายงานการบรรจุปุ๋ยอินทรีย์ที่ผูกกับเอกสารนี้
              </p>
            )
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        {confirm && (
          <AlertDialogContent
            appearance={confirm.kind === "delete" ? "destructive" : "default"}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirm.kind === "delete"
                  ? "ต้องการลบข้อมูลนี้หรือไม่?"
                  : "ยืนยันการดาวน์โหลดไฟล์ Excel"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirm.kind === "delete"
                  ? `ใบแจ้งสั่งแพ็คสินค้า เลขที่ ${confirm.record.documentNo} จะถูกนำออกจากประวัติ และยกเลิกการผูกกับใบรายงานการบรรจุ เลขที่เอกสารนี้จะไม่ถูกนำกลับมาใช้ใหม่`
                  : `ต้องการดาวน์โหลดเอกสารเลขที่ ${confirm.record.documentNo} เป็นไฟล์ Excel ใช่หรือไม่`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <AlertDialogAction
                variant={confirm.kind === "delete" ? "destructive" : "default"}
                onClick={() =>
                  void (confirm.kind === "delete"
                    ? remove(confirm.record)
                    : exportExcel(confirm.record))
                }
              >
                {confirm.kind === "delete" ? "ลบข้อมูล" : "ดาวน์โหลด Excel"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
      {printRecord && (
        <PackingSummaryPrintPreview
          key={printRecord.id}
          record={printRecord}
          onClose={() => setPrintRecord(null)}
        />
      )}
      <DocumentNumberGeneratorDialog
        type="packing_summary"
        date={date}
        open={numberOpen}
        onOpenChange={setNumberOpen}
        onApply={(reservation) => {
          if (editing) return;
          setDate(reservation.documentDate);
          setDocumentNo(reservation.documentNo);
          setNumberReservation(reservation);
          setNumberOpen(false);
        }}
      />
      {pickerTargetId !== null && (
        <PackingSummaryStockProductModal
          key={pickerTargetId}
          documentDate={date}
          selectedItemId={pickerTargetItem?.stockItemId ?? null}
          selectedProductName={pickerTargetItem?.productName ?? ""}
          onConfirm={handleSelectStockProducts}
          onClose={() => setPickerTargetId(null)}
        />
      )}
    </div>
  );
}
