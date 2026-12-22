"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/src/components/ui/dialog";
import { DocumentHistoryActions } from "@/src/components/factory/row-action-menu";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/src/components/ui/alert-dialog";
import {
  FactoryDataTable,
  HistoryFilterBar,
  Pagination,
  type Column,
} from "@/src/components/factory/patterns";
import { warehouseRequest } from "@/src/features/inventory/warehouse-client";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { SavedReceivingDocument } from "./receiving-mock-store";
import { ReceivingPrint } from "./receiving-print";

export function ReceivingHistory({
  onOpen,
}: {
  onOpen: (document: SavedReceivingDocument) => void;
}) {
  const [result, setResult] = useState<{
    records?: SavedReceivingDocument[];
    error?: string;
  }>({});

  const [pending, setPending] = useState<SavedReceivingDocument | null>(null);
  const [report, setReport] = useState<SavedReceivingDocument | null>(null);
  const [printDocument, setPrintDocument] = useState<SavedReceivingDocument | null>(null);
  const [printError, setPrintError] = useState("");
  const [deleting, setDeleting] = useState<SavedReceivingDocument | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteLock = useRef(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const controller = new AbortController();

    warehouseRequest<SavedReceivingDocument[]>(
      "receiving",
      undefined,
      undefined,
      controller.signal,
    )
      .then((records) => {
        if (!controller.signal.aborted) {
          setResult({ records });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            error:
              error instanceof Error
                ? error.message
                : "โหลดประวัติใบรับไม่สำเร็จ",
          });
        }
      });

    return () => controller.abort();
  }, [revision]);

  function refresh() {
    setResult({});
    setRevision((current) => current + 1);
  }

  async function confirmDelete() {
    if (!deleting || deleteLock.current) return;
    deleteLock.current = true;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await warehouseRequest<null>("receiving", { action: "delete", documentNo: deleting.header.documentNo, version: deleting.savedAt });
      setDeleting(null);
      refresh();
    } catch (error: unknown) {
      setDeleteError(error instanceof Error ? error.message : "ลบใบรับไม่สำเร็จ");
      refresh();
    } finally {
      deleteLock.current = false;
      setDeleteBusy(false);
    }
  }

  const keyword = search.trim().toLowerCase();

  const filtered = (result.records ?? []).filter(
    ({ header }) => {
      const matchesDate =
        (!from || header.receiveDate >= from) &&
        (!to || header.receiveDate <= to);

      const matchesSearch = [
        header.documentNo,
        header.supplierName,
        header.supplierCode,
        header.warehouseCode,
        header.poNo,
      ].some((value) =>
        value.toLowerCase().includes(keyword),
      );

      return matchesDate && matchesSearch;
    },
  );

  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );

  const columns: Column<SavedReceivingDocument>[] = [
    {
      key: "number",
      label: "เลขที่ใบรับ",
      render: ({ header }) => (
        <span className="font-medium">
          {header.documentNo}
        </span>
      ),
    },
    {
      key: "date",
      label: "วันที่รับเข้า",
      render: ({ header }) =>
        formatThaiDate(header.receiveDate) || "—",
    },
    {
      key: "supplier",
      label: "ผู้จำหน่าย",
      render: ({ header }) => header.supplierName,
    },
    {
      key: "warehouse",
      label: "รหัสคลัง",
      render: ({ header }) => header.warehouseCode,
    },
    {
      key: "po",
      label: "เลข PO",
      render: ({ header }) => header.poNo || "—",
    },
    {
      key: "total",
      label: "มูลค่ารวม (บาท)",
      numeric: true,
      render: (row) => row.amountTotal,
    },
    {
      key: "action",
      label: "จัดการ",
      render: (row) => (
        <DocumentHistoryActions
          label={`จัดการ ${row.header.documentNo}`}
          onView={() => setReport(row)}
          onPrint={() => { setPrintError(""); setPrintDocument(current => current ?? row); }}
          onEdit={() => setPending(row)}
          onDelete={() => {
            if (deleteLock.current) return;
            setDeleteError("");
            setDeleting(row);
            deleteTrigger.current?.click();
          }}
        />
      ),
    },
  ];

  const fields = report ? (() => {
    const h = report.header;
    return [
      ["เลขที่ใบรับ", h.documentNo], ["วันที่รับเข้า", formatThaiDate(h.receiveDate)],
      ["สถานที่", h.location], ["เลข PO", h.poNo], ["วันที่ PO", formatThaiDate(h.poDate)],
      ["เลข PR", h.prNo], ["รหัสผู้จำหน่าย", h.supplierCode], ["ผู้จำหน่าย", h.supplierName],
      ["รหัสคลัง", h.warehouseCode], ["เล่มที่", h.vendorBookNo], ["เลขที่เอกสารผู้จำหน่าย", h.vendorDocumentNo],
      ["เลขเอกสาร QC", h.qcDocumentNumbers.join(", ")],
    ];
  })() : [];

  return (
    <div className="factory-itech-theme min-w-0 space-y-4">
      <HistoryFilterBar
        title="ประวัติใบรับวัตถุดิบและวัสดุ"
        search={search}
        from={from}
        to={to}
        pageSize={pageSize}
        pageSizeOptions={[5, 10, 20, 50, 100]}
        filteredCount={filtered.length}
        totalCount={result.records?.length ?? 0}
        searchPlaceholder="เลขที่ใบรับ ผู้จำหน่าย รหัสคลัง หรือเลข PO"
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

      {printError && <p role="alert" className="text-destructive">{printError}</p>}
      {printDocument && <ReceivingPrint document={printDocument} onFinish={error => { setPrintDocument(null); setPrintError(error ?? ""); }} />}
      {deleteError && <p role="alert" className="text-destructive">{deleteError}</p>}
      {deleteBusy && <p role="status" className="text-muted-foreground">กำลังลบเอกสาร...</p>}
      <ConfirmDialog
  variant="destructive"
  title="ต้องการลบเอกสารนี้หรือไม่?"
  description={`คุณกำลังจะลบเอกสารเลขที่ ${deleting?.header.documentNo ?? ""}\nการลบนี้จะนำเอกสารออกจากประวัติ`}
  confirmLabel="ลบเอกสาร"
  trigger={
    <button
      ref={deleteTrigger}
      type="button"
      className="hidden"
      aria-hidden="true"
      tabIndex={-1}
    />
  }
  onConfirm={() => {
    void confirmDelete();
  }}
  live
/>
      {result.error && (
        <p role="alert" className="text-destructive">
          {result.error}
        </p>
      )}

      <FactoryDataTable
        variant="history"
        columns={columns}
        rows={filtered.slice(
          (currentPage - 1) * pageSize,
          currentPage * pageSize,
        )}
        rowKey={(row) => row.header.documentNo}
        minWidth={780}
        state={
          result.error
            ? "error"
            : result.records
              ? "normal"
              : "loading"
        }
        retry={refresh}
        pagination={
          filtered.length > 0 ? (
            <Pagination
              variant="history"
              page={currentPage}
              pageSize={pageSize}
              total={filtered.length}
              onChange={setPage}
            />
          ) : undefined
        }
      />
      <Dialog open={report !== null} onOpenChange={(open) => { if (!open) setReport(null); }}>
        <DialogContent variant="preview" className="factory-itech-theme">
          <DialogHeader>
            <DialogTitle>รายละเอียดใบรับวัตถุดิบและวัสดุ</DialogTitle>
            <DialogDescription>{report?.header.documentNo}</DialogDescription>
          </DialogHeader>
          {report && <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <section className="rounded-xl border bg-card p-4">
          <dl className="grid gap-4 md:grid-cols-3">
            {fields.map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium">{value || "-"}</dd></div>)}
          </dl>
        </section>
        <section className="overflow-x-auto rounded-xl border bg-card p-4">
          <table className="w-full min-w-[780px] text-sm">
            <thead><tr className="border-b text-left">{["ลำดับ", "รหัสวัตถุดิบ", "รายการ", "จำนวน", "หน่วย", "ราคาต่อหน่วย", "วันที่แจ้งสั่ง"].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody>{report.items.map((item, index) => <tr key={item.id} className="border-b"><td className="p-2">{index + 1}</td><td className="p-2">{item.materialCode}</td><td className="p-2">{item.description}</td><td className="p-2">{item.quantity}</td><td className="p-2">{item.unit}</td><td className="p-2">{item.unitPrice}</td><td className="p-2">{formatThaiDate(item.orderNoticeDate) || "-"}</td></tr>)}</tbody>
          </table>
          <p className="mt-4 text-sm">จำนวนรวม: {report.quantityByUnit.map(item => item.quantity + " " + item.unit).join(", ") || "-"}</p>
          <p className="mt-2 text-sm font-semibold">มูลค่ารวม: {report.amountTotal} บาท</p>
          <p className="mt-4 whitespace-pre-wrap break-words text-sm">หมายเหตุ: {report.note || "-"}</p>
        </section>
        {report.attachments?.length ? <section className="space-y-3 rounded-xl border bg-card p-4">
          <h3 className="text-sm font-semibold">รูปภาพประกอบ</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {report.attachments.map((image) => <a key={image.id} href={`/api/warehouse-receipt-images?documentNo=${encodeURIComponent(report.header.documentNo)}&imageId=${encodeURIComponent(image.id)}`} target="_blank" rel="noreferrer" className="block space-y-1">
              <img src={`/api/warehouse-receipt-images?documentNo=${encodeURIComponent(report.header.documentNo)}&imageId=${encodeURIComponent(image.id)}`} alt={image.name} className="aspect-square w-full rounded-lg border object-cover" />
              <span className="block truncate text-xs">{image.name}</span>
            </a>)}
          </div>
        </section> : null}
        <section className="grid gap-4 rounded-xl border bg-card p-4 md:grid-cols-4">
          {[["ผู้จ่าย", report.signers.issuerName], ["ผู้อนุมัติ", report.signers.approverName], ["ผู้บันทึก", report.signers.recorderName], ["ผู้ตรวจรับ", report.signers.inspectorName]].map(([label, value]) => <div key={label}><p className="text-sm text-muted-foreground">{label}</p><p className="text-sm">{value || "-"}</p></div>)}
        </section>
          </div>}
          <DialogFooter>
            <button type="button" className="rounded-lg border bg-background px-3 py-2 text-sm" onClick={() => setReport(null)}>ปิด</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>เปิดใบรับเดิมเพื่อแก้ไข?</AlertDialogTitle>
            <AlertDialogDescription>ข้อมูลที่ยังไม่บันทึกในแบบฟอร์มปัจจุบันจะถูกแทนที่</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (pending) onOpen(pending); setPending(null); }}>ยืนยัน</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}