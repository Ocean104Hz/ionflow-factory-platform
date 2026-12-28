"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarDays, Factory, ReceiptText, RefreshCw, WalletCards } from "lucide-react";
import { LoadingState } from "@/src/components/factory/patterns";
import { Alert, AlertDescription, AlertTitle } from "@/src/components/ui/alert";
import { Button } from "@/src/components/ui/button";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { cn } from "@/src/lib/utils";
import {
  periodRange,
  type DashboardData,
  type DashboardPeriod,
  type DashboardSection,
  type DateRange,
  type SeriesKey,
} from "./dashboard-domain";
import { FactoryDailyOverviewChart } from "./factory-daily-overview-chart";
import { PeriodFilter } from "./period-filter";
import { SectionCards, type SectionCardItem } from "./section-cards";
import { TopSellingProducts } from "./top-selling-products";
import { WorkQueueCards } from "./work-queue-cards";

const sectionLabels: Record<DashboardSection, string> = {
  purchasing: "งานจัดซื้อ",
  qc: "งานตรวจวัตถุดิบ",
  sales: "ยอดขาย",
  orders: "คำสั่งการผลิต",
  production: "ยอดผลิต",
  packing: "ยอดบรรจุ",
  delivery: "ใบส่งสินค้า",
};
const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 3 });
const day = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
const time = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(value));

async function requestDashboard(range: DateRange, signal: AbortSignal, factoryId?: string): Promise<DashboardData> {
  let response: Response;
  try {
    const query = new URLSearchParams(range);
    if (factoryId) query.set("factoryId", factoryId);
    response = await fetch(`/api/dashboard?${query}`, {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
  } catch {
    throw Error("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่");
  }
  if (response.status === 401) throw Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw Error(result?.message || "อ่านข้อมูลแดชบอร์ดไม่สำเร็จ");
  return result.data;
}

function overviewCards({ totals }: DashboardData): SectionCardItem[] {
  const cards: SectionCardItem[] = [];
  if (totals.sales !== null)
    cards.push({ title: "ยอดขาย", value: `฿${number(totals.sales)}`, detail: `${number(totals.invoices ?? 0)} ใบแจ้งหนี้ที่ออกแล้ว`, icon: WalletCards, tone: "primary" });
  if (totals.orders !== null)
    cards.push({ title: "คำสั่งซื้อ", value: `${number(totals.orders)} รายการ`, detail: "นับจากคำสั่งการผลิตทุกประเภท", icon: ReceiptText, tone: "success" });
  if (totals.producedLitres !== null || totals.packedTon !== null)
    cards.push({
      title: totals.producedLitres !== null ? "ยอดผลิต" : "ยอดบรรจุ",
      value: totals.producedLitres !== null ? `${number(totals.producedLitres)} ลิตร` : `${number(totals.packedTon ?? 0)} ตัน`,
      detail: [
        totals.productionReports !== null ? `${number(totals.productionReports)} รายงานการผลิต` : "จากใบสรุปการบรรจุ",
        totals.otherUnitReports ? `ไม่รวม ${number(totals.otherUnitReports)} รายงานที่ไม่ใช่ลิตร` : "",
        totals.producedLitres !== null && totals.packedTon !== null ? `บรรจุแล้ว ${number(totals.packedTon)} ลิตร` : "",
      ].filter(Boolean).join(" · "),
      icon: Factory,
      tone: "warning",
    });
  return cards;
}

export function Dashboard({ factoryId }: { factoryId?: string }) {
  const [today] = useState(() => todayInBangkok());
  const [period, setPeriod] = useState<DashboardPeriod>("week");
  const [range, setRange] = useState<DateRange>(() => periodRange("week", today));
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    setRefresh((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    requestDashboard(range, controller.signal, factoryId).then(
      (next) => {
        if (controller.signal.aborted) return;
        setData(next);
        setError("");
        setLoading(false);
      },
      (reason: Error) => {
        if (controller.signal.aborted) return;
        // Old figures under a new date range would be misleading.
        setData(null);
        setError(reason.message);
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [range, refresh, factoryId]);

  const ordersHref = factoryId ? `/factories/${factoryId}/production-orders` : "/production-orders";
  const cards = data ? overviewCards(data) : [];
  const chartTotals: Partial<Record<SeriesKey, number>> = {};
  if (data)
    for (const key of ["sales", "orders", "producedLitres"] as const) {
      const total = data.totals[key];
      if (total !== null) chartTotals[key] = total;
    }

  return (
    <div className="factory-itech-theme min-w-0 space-y-6">
      <header className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-success">ภาพรวมการดำเนินงาน</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--primary-ink) sm:text-3xl">วันนี้เกิดอะไรขึ้นบ้าง</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <CalendarDays className="size-4" aria-hidden="true" />
            <span role="status">
              {day(range.from)} – {day(range.to)}
              {loading ? " • กำลังโหลดข้อมูล" : data ? ` • อัปเดต ${time(data.updatedAt)}` : ""}
            </span>
            <Button variant="ghost" size="sm" disabled={loading} onClick={reload} className="px-1.5 text-xs font-semibold text-success hover:text-success">
              <RefreshCw aria-hidden="true" className={cn("size-3.5", loading && "motion-safe:animate-spin")} />
              รีเฟรช
            </Button>
          </div>
        </div>
        <PeriodFilter
          period={period}
          range={range}
          anchor={today}
          onChange={(value, selectedRange) => {
            setLoading(true);
            setPeriod(value);
            setRange(selectedRange);
          }}
        />
      </header>
      {error && (
        <Alert variant="destructive" className="border-danger/20 bg-danger/5 p-5">
          <AlertCircle className="text-danger" />
          <AlertTitle>ไม่สามารถแสดงข้อมูลได้</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
          <Button variant="outline" className="col-start-2 mt-3 w-fit" disabled={loading} onClick={reload}>
            ลองใหม่
          </Button>
        </Alert>
      )}
      {!data && loading && !error && <LoadingState />}
      {data && (
        <div aria-busy={loading} className={cn("space-y-6 transition-opacity duration-200 ease-out", loading && "opacity-55")}>
          {data.failed.length > 0 && (
            <Alert variant="destructive" className="border-danger/20 bg-danger/5">
              <AlertCircle className="text-danger" />
              <AlertTitle>ข้อมูลบางส่วนโหลดไม่สำเร็จ</AlertTitle>
              <AlertDescription>
                {data.failed.map((name) => sectionLabels[name]).join(", ")} · ส่วนอื่นยังเป็นข้อมูลล่าสุด กดรีเฟรชเพื่อลองใหม่
              </AlertDescription>
            </Alert>
          )}
          {!cards.length && !data.queues.length && !data.failed.length && (
            <Alert>
              <AlertCircle />
              <AlertTitle>ยังไม่มีข้อมูลที่บัญชีนี้ดูได้</AlertTitle>
              <AlertDescription>ติดต่อผู้ดูแลระบบเพื่อขอสิทธิ์เข้าโมดูลที่เกี่ยวข้อง</AlertDescription>
            </Alert>
          )}
          {cards.length > 0 && <SectionCards items={cards} />}
          {Object.keys(chartTotals).length > 0 && (
            <FactoryDailyOverviewChart
              rows={data.rows}
              totals={chartTotals}
              ordersHref={ordersHref}
              showOrdersLink={data.queues.some((queue) => queue.key === "hub-order")}
            />
          )}
          {data.topSales && <TopSellingProducts products={data.topSales} />}
          <WorkQueueCards links={!factoryId} ordersHref={ordersHref} queues={data.queues} />
        </div>
      )}
    </div>
  );
}
