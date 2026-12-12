"use client";
import { RowActionItem, RowActionMenu } from "@/src/components/factory/row-action-menu";
import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { useProductionOrders } from "./production-orders-provider";
import { ProductionOrderEditor } from "./production-order-editor";
import { ProductionPurchasingFilter } from "./production-purchasing-filter";
import { matchesProductionPurchasingFilters, type ProductionPurchasingFilters } from "./production-purchasing-filter-domain";
import { todayInBangkok, formatThaiDate } from "@/src/lib/date/thai-date";
import {
  FactoryDataTable,
  Pagination,
  StatusBadge,
  defaultFilters,
  type Column,
} from "@/src/components/factory/patterns";
import { Tabs, TabsList, TabsTrigger } from "@/src/components/ui/tabs";
import { Button } from "@/src/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/src/components/ui/card";
import { dateTime, money, quantity } from "@/src/lib/formatters";
import { total, type ProductionOrder, type Source } from "@/src/lib/mock-data";

export const salesHubColumns: Column<ProductionOrder>[] = [
  { key: "index", label: "#", width: 64, minWidth: 64, render: (_, i) => i + 1 },
  {
    key: "number",
    label: "เลขที่คำสั่งการผลิต",
    width: 230,
    render: (r) => (
      <Link
        href={`/production-orders/${r.id}`}
        className="text-base font-bold whitespace-nowrap text-primary hover:underline"
      >
        {r.number}
      </Link>
    ),
  },
  {
    key: "company",
    label: "บริษัทต้นทาง",
    width: 230,
    textOverflow: "wrap",
    render: (r) => <p className="leading-relaxed">{r.company}</p>,
  },
  {
    key: "date",
    label: "วันที่",
    render: (r) => <span className="whitespace-nowrap">{formatThaiDate(r.date)}</span>,
  },
  {
    key: "items",
    label: "รายการ",
    render: (r) => r.items.length,
    numeric: true,
  },
  {
    key: "quantity",
    label: "จำนวนรวม",
    render: (r) => quantity(r.items.reduce((n, item) => n + item.quantity, 0)),
    numeric: true,
  },
  {
    key: "amount",
    label: "ราคารวม",
    render: (r) => money(total(r.items)),
    numeric: true,
  },
  { key: "revision", label: "Rev.", render: (r) => r.revision, numeric: true },
  {
    key: "document",
    label: "เอกสาร",
    render: (r) => <StatusBadge>{r.document}</StatusBadge>,
  },
  {
    key: "material",
    label: "วัตถุดิบ",
    render: (r) => <StatusBadge>{r.material}</StatusBadge>,
  },
  {
    key: "approval",
    label: "การอนุมัติ",
    render: (r) => <StatusBadge>{r.approval}</StatusBadge>,
  },
  {
    key: "production",
    label: "การผลิต",
    render: (r) => <StatusBadge>{r.production}</StatusBadge>,
  },
  {
    key: "updated",
    label: "อัปเดตล่าสุด",
    render: (r) => (
      <span className="whitespace-nowrap text-xs text-muted-foreground">
        {dateTime(r.updated)}
      </span>
    ),
  },
  {
    key: "actions",
    label: "จัดการ",
    render: (r) => (
      <RowActionMenu readOnly appearance="itech"><RowActionItem asChild>
        <Link href={`/production-orders/${r.id}`} aria-label={`ดู ${r.number}`}>
          ดูรายละเอียด
          <ArrowUpRight />
        </Link>
      </RowActionItem></RowActionMenu>
    ),
  },
];
export const datalinkColumns: Column<ProductionOrder>[] = [
  salesHubColumns[0],
  { ...salesHubColumns[1], label: "เลขที่ DO" },
  { key: "so", label: "อ้างอิง SO", render: (r) => r.salesOrder },
  ...salesHubColumns.slice(3, 9),
  ...salesHubColumns.slice(12),
];
export function ProductionOrderList() {
  const { orders, loading, error, refresh, busy } = useProductionOrders();
  const [creating, setCreating] = useState(false);
  const [source, setSource] = useState<Source>("Sales Hub");
  const [filters, setFilters] = useState<ProductionPurchasingFilters>({ ...defaultFilters, pickupToday: false });
  const [page, setPage] = useState(1);
  const today = todayInBangkok();
  const filtered = orders.filter(order => matchesProductionPurchasingFilters(order, source, filters, today));
  const rows = filtered;
  const count = rows.length;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(count / filters.pageSize)));
  const columns = (
    source === "Sales Hub" ? salesHubColumns : datalinkColumns
  ).map((c) =>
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
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-5 py-5">
          <div className="min-w-0 space-y-2">
            <h1 className="text-2xl font-semibold">คำสั่งการผลิต</h1>
            <p className="text-sm text-muted-foreground">รายการคำสั่งการผลิตจาก Sales Hub และ Datalink</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {process.env.NODE_ENV === "development" && <Button type="button" className="rounded-xl" disabled={busy} onClick={() => setCreating(true)}>เพิ่มคำสั่ง Local</Button>}
            <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={loading || busy} onClick={refresh}><RefreshCw className="size-4" aria-hidden="true" />รีเฟรช</Button>
          </div>
        </CardContent>
      </Card>
      {creating && <ProductionOrderEditor onClose={() => setCreating(false)} />}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <ProductionPurchasingFilter
        onApply={(f) => {
          setFilters(f);
          setPage(1);
        }}
        onPageSizeChange={(pageSize) => {
          setFilters(current => ({ ...current, pageSize }));
          setPage(1);
        }}
      />
      <Card className="min-w-0 gap-0 overflow-hidden rounded-2xl border bg-card py-0 shadow-sm">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div className="space-y-2">
            <CardTitle className="text-base">รายการคำสั่งการผลิต</CardTitle>
            <CardDescription>แยกรายการตามแหล่งที่มาของข้อมูล</CardDescription>
          </div>
          <Tabs value={source} onValueChange={(s) => {
            if (s !== "Datalink" && s !== "Sales Hub") return;
            setSource(s);
            setPage(1);
          }}>
            <TabsList aria-label="แหล่งที่มาคำสั่งการผลิต" className="factory-purchasing-tabs h-auto w-fit gap-1 rounded-xl border bg-card p-1">
              {(["Datalink", "Sales Hub"] as const).map(value => (
                <TabsTrigger key={value} value={value} className="h-9 flex-none rounded-lg px-4 font-semibold text-foreground shadow-none data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">{value}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <div className="border-b bg-surface-muted px-5 py-3 text-xs font-medium text-muted-foreground">ข้อมูลจาก {source}</div>
        <div className="@container min-w-0 [&_.factory-table]:rounded-none [&_.factory-table]:border-0 [&_.factory-table]:shadow-none [&_[data-slot=table-container]]:max-h-[min(65vh,660px)] [&_[data-slot=table-container]]:overflow-auto [&_[data-slot=table-header]]:sticky [&_[data-slot=table-header]]:top-0 [&_[data-slot=table-header]]:z-10 [&_[data-slot=empty]]:sticky [&_[data-slot=empty]]:left-0 [&_[data-slot=empty]]:w-[calc(100cqw-2rem)] [&_[data-slot=table-cell]]:py-4">
          <FactoryDataTable variant="history"
            columns={columns}
            rows={rows.slice(
              (currentPage - 1) * filters.pageSize,
              currentPage * filters.pageSize,
            )}
            rowKey={(r) => r.id}
            state={
              loading
                ? "loading"
                : error
                  ? "error"
                  : "normal"
            }
            retry={refresh}
            minWidth={source === "Sales Hub" ? 1900 : 1250}
            pagination={
              <Pagination
                page={currentPage}
                pageSize={filters.pageSize}
                total={count}
                onChange={setPage}
              />
            }
          />
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">รายการจาก Sales Hub อัปเดตเมื่อรีเฟรช</p>
    </div>
  );
}
