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
import { TopOrderedProducts, TopSellingComingSoon, TopSellingProducts } from "./top-selling-products";
import { WorkQueueCards } from "./work-queue-cards";

/** Sales, orders and best sellers are closed for now. Set to false to show their real figures again. */
const SALES_COMING_SOON: boolean = true;
const hiddenSections: DashboardSection[] = SALES_COMING_SOON ? ["sales", "salesOrders"] : [];

const sectionLabels: Record<DashboardSection, string> = {
  purchasing: "งานจัดซื้อ",
  qc: "งานตรวจวัตถุดิบ",
  sales: "ยอดขาย",
  orders: "คำสั่งการผลิต",
  production: "ยอดผลิต",
  packing: "ยอดบรรจุ",
  delivery: "ใบส่งสินค้า",
  salesOrders: "ใบสั่งขาย",
  rawUse: "การเบิกวัตถุดิบ",
  stock: "สต็อกคงเหลือ",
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

const shortDay = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

function overviewCards(data: DashboardData, showMonth: (day: string) => void): SectionCardItem[] {
  const { totals, latest, previous, previousRange, range } = data;
  const cards: SectionCardItem[] = [];
  function add(key: SeriesKey, card: Omit<SectionCardItem, "change" | "hint">) {
    const total = totals[key] ?? 0, before = previous[key] ?? 0, last = latest[key];
    // No data in the range usually means the file is not imported yet, so it is not reported as a fall of 100%.
    if (last && last < range.from)
      cards.push({ ...card, hint: { text: `ยังไม่มีข้อมูลช่วงนี้ ล่าสุด ${day(last)}`, action: "ดูเดือนนั้น", onClick: () => showMonth(last) } });
    else
      cards.push({
        ...card,
        change: before > 0 && previousRange
          ? { percent: ((total - before) / before) * 100, against: `จาก ${shortDay(previousRange.from)} – ${shortDay(previousRange.to)}` }
          : undefined,
      });
  }
  // Until the first invoice is issued, sales are shown as sales orders; those have no price.
  const orderDetail = [
    `${number(totals.salesCustomers ?? 0)} ลูกค้า`,
    totals.undatedSalesOrders ? `ไม่รวม ${number(totals.undatedSalesOrders)} ใบที่ไม่มีวันที่` : "",
  ].filter(Boolean).join(" · ");
  if (SALES_COMING_SOON)
    cards.push(
      { title: "ยอดขาย", value: "Coming soon", detail: "เตรียมดึงยอดจากใบแจ้งหนี้ (Invoices)", icon: WalletCards, tone: "primary" },
      { title: "คำสั่งซื้อ", value: "Coming soon", detail: "เตรียมนับรายการจากคำสั่งการผลิต", icon: ReceiptText, tone: "success" },
    );
  else if (totals.sales !== null && latest.sales)
    add("sales", {
      title: "ยอดขาย", value: `฿${number(totals.sales)}`,
      detail: [`${number(totals.invoices ?? 0)} ใบแจ้งหนี้ที่ออกแล้ว`, totals.salesOrders ? `${number(totals.salesOrders)} ใบสั่งขาย` : ""].filter(Boolean).join(" · "),
      icon: WalletCards, tone: "primary",
    });
  else if (totals.salesOrders !== null)
    add("salesOrders", { title: "ยอดขาย", value: `${number(totals.salesOrders)} ใบสั่งขาย`, detail: orderDetail, icon: WalletCards, tone: "primary" });
  if (!SALES_COMING_SOON && totals.orders !== null)
    add("orders", {
      title: "คำสั่งผลิต", value: `${number(totals.orders)} ใบ`,
      detail: [
        "นับจากใบสั่งผลิตทุกประเภท",
        totals.packedLitres ? `แจ้งแพ็ค ${number(totals.packedLitres)} ลิตร` : "",
        totals.packedKg ? `แจ้งแพ็ค ${number(totals.packedKg)} กก.` : "",
      ].filter(Boolean).join(" · "),
      icon: ReceiptText, tone: "success",
    });
  if (totals.producedLitres !== null)
    add("producedLitres", {
      title: "ยอดผลิต", value: `${number(totals.producedLitres)} ลิตร`,
      detail: [
        "จากสินค้าเข้าคลัง",
        totals.producedKg ? `ผง/เม็ดอีก ${number(totals.producedKg)} กก.` : "",
        totals.producedUnknown ? `ไม่รวม ${number(totals.producedUnknown)} รายการที่ไม่ระบุขนาด` : "",
      ].filter(Boolean).join(" · "),
      icon: Factory, tone: "warning",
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
  const showMonth = (value: string) => {
    setLoading(true);
    setPeriod("custom");
    setRange(periodRange("month", value));
  };
  const cards = data ? overviewCards(data, showMonth) : [];
  const failed = data?.failed.filter((name) => !hiddenSections.includes(name)) ?? [];
  const nothingToSee = data && !failed.length && !data.stock.length && !data.queues.length && Object.values(data.totals).every((total) => total === null);
  const chartTotals: Partial<Record<SeriesKey, number>> = {};
  if (data)
    for (const key of SALES_COMING_SOON ? (["producedLitres", "rawUsedKg"] as const) : (["producedLitres", "rawUsedKg", "salesOrders", "orders", "sales"] as const)) {
      const total = data.totals[key];
      if (total !== null && (key !== "sales" || data.latest.sales)) chartTotals[key] = total;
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
          {failed.length > 0 && (
            <Alert variant="destructive" className="border-danger/20 bg-danger/5">
              <AlertCircle className="text-danger" />
              <AlertTitle>ข้อมูลบางส่วนโหลดไม่สำเร็จ</AlertTitle>
              <AlertDescription>
                {failed.map((name) => sectionLabels[name]).join(", ")} · ส่วนอื่นยังเป็นข้อมูลล่าสุด กดรีเฟรชเพื่อลองใหม่
              </AlertDescription>
            </Alert>
          )}
          {nothingToSee && (
            <Alert>
              <AlertCircle />
              <AlertTitle>ยังไม่มีข้อมูลที่บัญชีนี้ดูได้</AlertTitle>
              <AlertDescription>ติดต่อผู้ดูแลระบบเพื่อขอสิทธิ์เข้าโมดูลที่เกี่ยวข้อง</AlertDescription>
            </Alert>
          )}
          {!nothingToSee && cards.length > 0 && <SectionCards items={cards} />}
          {Object.keys(chartTotals).length > 0 && (
            <FactoryDailyOverviewChart
              rows={data.rows}
              totals={chartTotals}
              ordersHref={ordersHref}
              salesComingSoon={SALES_COMING_SOON}
              showOrdersLink={data.queues.some((queue) => queue.key === "hub-order")}
            />
          )}
          {SALES_COMING_SOON
            ? !nothingToSee && <TopSellingComingSoon />
            : data.topSales && data.latest.sales
            ? <TopSellingProducts products={data.topSales} />
            : data.orderedProducts && <TopOrderedProducts products={data.orderedProducts} />}
          <WorkQueueCards queues={data.queues} refill={data.refill} stock={data.stock} today={data.today} />
        </div>
      )}
    </div>
  );
}
