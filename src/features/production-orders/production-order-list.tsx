"use client";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
} from "lucide-react";
import { useProductionOrders } from "./production-orders-provider";
import { ProductionPurchasingFilter } from "./production-purchasing-filter";
import {
  matchesProductionPurchasingFilters,
  type ProductionPurchasingFilters,
} from "./production-purchasing-filter-domain";
import {
  exportProductionOrderXlsx,
  reportXlsxError,
} from "./production-order-xlsx";
import { todayInBangkok, formatThaiDate } from "@/src/lib/date/thai-date";
import {
  FactoryDataTable,
  StatusBadge,
  defaultFilters,
  type Column,
} from "@/src/components/factory/patterns";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/src/components/ui/card";
import { dateTime, money, quantity } from "@/src/lib/formatters";
import { total, type ProductionOrder, type Source } from "@/src/lib/mock-data";

function documentTone(status: ProductionOrder["document"]) {
  return status === "ยกเลิกแล้ว" ? "destructive" : "info";
}

function materialTone(status: ProductionOrder["material"]) {
  if (status === "รอตรวจสอบวัตถุดิบ") return "warning";
  if (status === "วัตถุดิบพร้อม") return "success";
  return "destructive";
}

function approvalTone(status: ProductionOrder["approval"]) {
  if (status === "รอการอนุมัติจากโรงงาน") return "warning";
  if (status === "โรงงานอนุมัติ") return "success";
  return "destructive";
}

function productionTone(status: ProductionOrder["production"]) {
  if (status === "ยังไม่เริ่มผลิต") return "neutral";
  if (status === "กำลังผลิต") return "info";
  return "success";
}

export const salesHubColumns: Column<ProductionOrder>[] = [
  { key: "index", label: "#", width: 56, minWidth: 48, render: (_, i) => i + 1 },
  {
    key: "number",
    label: "เลขที่คำสั่งการผลิต",
    width: 190,
    render: (r) => (
      <Link
        href={`/production-orders/${encodeURIComponent(r.id)}`}
        className="font-semibold whitespace-nowrap text-foreground hover:text-primary hover:underline"
      >
        {r.number || "-"}
      </Link>
    ),
  },
  {
    key: "company",
    label: "บริษัทต้นทาง",
    width: 260,
    textOverflow: "wrap",
    render: (r) => <p className="leading-relaxed">{r.company || "-"}</p>,
  },
  {
    key: "date",
    label: "วันที่",
    width: 150,
    render: (r) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {formatThaiDate(r.date) || "-"}
      </span>
    ),
  },
  {
    key: "items",
    label: "รายการ",
    width: 100,
    render: (r) => r.items.length,
    numeric: true,
  },
  {
    key: "quantity",
    label: "จำนวนรวม",
    width: 130,
    render: (r) => quantity(r.items.reduce((n, item) => n + item.quantity, 0)),
    numeric: true,
  },
  {
    key: "amount",
    label: "ราคารวม",
    width: 130,
    render: (r) =>
      r.source === "Sales Hub" || total(r.items) === 0
        ? "—"
        : money(total(r.items)),
    numeric: true,
  },
  {
    key: "revision",
    label: "Rev.",
    width: 80,
    render: (r) => r.revision,
    numeric: true,
  },
  {
    key: "document",
    label: "เอกสาร",
    width: 150,
    render: (r) => (
      <StatusBadge tone={documentTone(r.document)}>{r.document}</StatusBadge>
    ),
  },
  {
    key: "material",
    label: "วัตถุดิบ",
    width: 180,
    render: (r) => (
      <StatusBadge tone={materialTone(r.material)}>{r.material}</StatusBadge>
    ),
  },
  {
    key: "approval",
    label: "การอนุมัติ",
    width: 200,
    render: (r) => (
      <StatusBadge tone={approvalTone(r.approval)}>{r.approval}</StatusBadge>
    ),
  },
  {
    key: "production",
    label: "การผลิต",
    width: 160,
    render: (r) => (
      <StatusBadge tone={productionTone(r.production)}>
        {r.production}
      </StatusBadge>
    ),
  },
  {
    key: "updated",
    label: "อัปเดตล่าสุด",
    width: 180,
    render: (r) => (
      <span className="whitespace-nowrap text-xs text-muted-foreground">
        {dateTime(r.updated)}
      </span>
    ),
  },
  {
    key: "actions",
    label: "จัดการ",
    width: 120,
    minWidth: 112,
    hideable: false,
    render: (r) => (
      <RowActionMenu readOnly appearance="itech" label={`จัดการ ${r.number}`}>
        <RowActionItem asChild>
          <Link
            href={`/production-orders/${encodeURIComponent(r.id)}`}
            aria-label={`ดู ${r.number}`}
          >
            ดูรายละเอียด
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </RowActionItem>
        <RowActionItem
          type="button"
          onClick={() => {
            void exportProductionOrderXlsx(r).catch(reportXlsxError);
          }}
        >
          ส่งออก Excel
          <Download className="size-4" aria-hidden="true" />
        </RowActionItem>
      </RowActionMenu>
    ),
  },
];

export const datalinkColumns: Column<ProductionOrder>[] = [
  salesHubColumns[0],
  { ...salesHubColumns[1], label: "เลขที่ DO" },
  {
    key: "so",
    label: "อ้างอิง SO",
    width: 180,
    render: (r) => (
      <span className="whitespace-nowrap">{r.salesOrder || "-"}</span>
    ),
  },
  ...salesHubColumns.slice(3, 9),
  ...salesHubColumns.slice(12),
];

export function ProductionOrderList() {
  const { orders, loading, error, refresh, busy } = useProductionOrders();
  const [source, setSource] = useState<Source>("Sales Hub");
  const [filters, setFilters] = useState<ProductionPurchasingFilters>({
    ...defaultFilters,
    pickupToday: false,
  });
  const [page, setPage] = useState(1);
  const today = todayInBangkok();
  const rows = orders.filter((order) =>
    matchesProductionPurchasingFilters(order, source, filters, today),
  );
  const totalPages = Math.max(1, Math.ceil(rows.length / filters.pageSize));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = rows.slice(
    (currentPage - 1) * filters.pageSize,
    currentPage * filters.pageSize,
  );
  const isDatalink = source === "Datalink";
  const columns = (isDatalink ? datalinkColumns : salesHubColumns).map((c) =>
    c.key === "index"
      ? {
          ...c,
          render: (_: ProductionOrder, i: number) =>
            (currentPage - 1) * filters.pageSize + i + 1,
        }
      : c,
  );

  return (
    <div className="factory-itech-theme min-w-0 space-y-5">
      <Card className="gap-0 rounded-2xl border bg-card py-0 shadow-sm">
        <CardContent className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-foreground">คำสั่งการผลิต</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              รายการคำสั่งการผลิตจาก Sales Hub และ Datalink
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-xl"
            disabled={loading || busy}
            onClick={refresh}
          >
            <RefreshCw
              className={`size-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            รีเฟรช
          </Button>
        </CardContent>
      </Card>

      <ProductionPurchasingFilter
        onApply={(f) => {
          setFilters(f);
          setPage(1);
        }}
        onPageSizeChange={(pageSize) => {
          setFilters((current) => ({ ...current, pageSize }));
          setPage(1);
        }}
      />

      <Card className="min-w-0 gap-0 overflow-hidden rounded-2xl border bg-card py-0 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-bold">
              รายการคำสั่งการผลิต
            </CardTitle>
            <CardDescription className="mt-0.5">
              แยกรายการตามแหล่งที่มาของข้อมูล
            </CardDescription>
          </div>
          <Tabs
            value={source}
            onValueChange={(value) => {
              if (value !== "Datalink" && value !== "Sales Hub") return;
              setSource(value);
              setPage(1);
            }}
          >
            <TabsList
              aria-label="แหล่งที่มาคำสั่งการผลิต"
              className="factory-purchasing-tabs h-auto w-fit gap-1 rounded-xl border bg-card p-1"
            >
              {(["Datalink", "Sales Hub"] as const).map((value) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-9 flex-none rounded-lg px-4 font-semibold text-foreground shadow-none data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
                >
                  {value}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>

        <div className="border-b bg-surface-muted px-5 py-2 text-xs font-semibold text-muted-foreground">
          ข้อมูลจาก {source}
        </div>

        {error ? (
          <div
            role="alert"
            className="m-4 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger"
          >
            <p>{error}</p>
            <Button
              type="button"
              variant="link"
              className="mt-2 h-auto px-0 text-danger underline"
              onClick={refresh}
            >
              ลองใหม่
            </Button>
          </div>
        ) : loading && orders.length === 0 ? (
          <div
            role="status"
            className="p-10 text-center text-sm text-muted-foreground"
          >
            กำลังโหลดรายการ...
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="font-semibold text-foreground">
              {isDatalink
                ? "ยังไม่มีคำสั่งการผลิตจาก Datalink"
                : "ไม่พบคำสั่งการผลิตจาก Sales Hub"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {isDatalink
                ? "เมื่อเชื่อม Datalink แล้ว รายการ DO จะมาแสดงในส่วนนี้"
                : "ลองปรับคำค้นหาหรือตัวกรอง"}
            </p>
          </div>
        ) : (
          <div className="@container min-w-0 [&_.factory-table]:rounded-none [&_.factory-table]:border-0 [&_.factory-table]:shadow-none **:data-[slot=table-container]:max-h-[min(65vh,660px)] **:data-[slot=table-container]:overflow-auto **:data-[slot=table-header]:sticky **:data-[slot=table-header]:top-0 **:data-[slot=table-header]:z-10 **:data-[slot=table-cell]:py-3.5">
            <FactoryDataTable
              variant="history"
              columns={columns}
              rows={visibleRows}
              rowKey={(r) => r.id}
              minWidth={isDatalink ? 1470 : 1990}
            />
          </div>
        )}

        <div className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            หน้า {currentPage} จาก {totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-xl"
              disabled={loading || currentPage <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              ก่อนหน้า
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-xl"
              disabled={loading || currentPage >= totalPages}
              onClick={() =>
                setPage((value) => Math.min(totalPages, value + 1))
              }
            >
              ถัดไป
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}