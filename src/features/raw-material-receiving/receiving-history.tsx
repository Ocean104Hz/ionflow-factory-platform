"use client";

import { useEffect, useState } from "react";
import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import { ConfirmDialog } from "@/src/components/factory/confirm-dialog";
import {
  FactoryDataTable,
  HistoryFilterBar,
  Pagination,
  type Column,
} from "@/src/components/factory/patterns";
import { warehouseRequest } from "@/src/features/inventory/warehouse-client";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { SavedReceivingDocument } from "./receiving-mock-store";

export function ReceivingHistory({
  onOpen,
}: {
  onOpen: (document: SavedReceivingDocument) => void;
}) {
  const [result, setResult] = useState<{
    records?: SavedReceivingDocument[];
    error?: string;
  }>({});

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
        <RowActionMenu
          containsDialog
          label={`จัดการ ${row.header.documentNo}`}
        >
          <ConfirmDialog
            title="เปิดใบรับเดิมเพื่อแก้ไข?"
            description="ข้อมูลที่ยังไม่บันทึกในแบบฟอร์มปัจจุบันจะถูกแทนที่"
            onConfirm={() => onOpen(row)}
            trigger={
              <RowActionItem>
                เปิดใบรับเพื่อแก้ไข
              </RowActionItem>
            }
          />
        </RowActionMenu>
      ),
    },
  ];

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
    </div>
  );
}