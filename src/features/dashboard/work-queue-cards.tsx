import { usePathname } from "next/navigation";
import { businessHref } from "@/src/lib/factory-path";
import Link from "next/link";
import {
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Container,
  Droplets,
  Factory,
  FlaskConical,
  Leaf,
  Package,
  PackageCheck,
  PackageOpen,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Card } from "@/src/components/ui/card";
import { cn } from "@/src/lib/utils";
import { OVERDUE_DAYS, WARNING_DAYS, type DashboardQueue, type QueueKey } from "./dashboard-domain";
import { REFILL_DAYS, type RefillItem, type RefillList, type StockKey, type StockPosition } from "./dashboard-stock";

type QueueView = { code: string; label: string; detail: string; href: string; icon: LucideIcon };
const procurement: Partial<Record<QueueKey, QueueView>> = {
  "pr-approval": { code: "PR", label: "รออนุมัติ", detail: "ใบขอซื้อที่รอการตัดสินใจ", href: "/pr", icon: ClipboardCheck },
  "po-approval": { code: "PO", label: "รออนุมัติ", detail: "ใบสั่งซื้อที่รอการตัดสินใจ", href: "/purchase-orders", icon: ShoppingCart },
  "po-receipt": { code: "PO", label: "รอรับสินค้า", detail: "อนุมัติแล้วและยังมียอดค้างรับ", href: "/purchase-orders", icon: PackageCheck },
};
const operations: Partial<Record<QueueKey, QueueView>> = {
  "qc-raw": { code: "QC", label: "รอตรวจ", detail: "ผลตรวจวัตถุดิบที่ยังไม่สรุป", href: "/qc_raw_material", icon: FlaskConical },
  "hub-order": { code: "คำสั่ง", label: "รออนุมัติ", detail: "คำสั่งจาก Sales Hub ที่รอโรงงานตัดสินใจ", href: "/production-orders", icon: ClipboardList },
  production: { code: "ผลิต", label: "งานค้าง", detail: "ยังรับยอดผลิตไม่ครบ", href: "/product-production-orders-v1", icon: Factory },
  packing: { code: "แพ็ค", label: "รอดำเนินการ", detail: "รายงานบรรจุที่ยังไม่ทำใบสรุป", href: "/packing-summary", icon: PackageOpen },
  delivery: { code: "ส่ง", label: "ฉบับร่าง", detail: "ใบส่งสินค้าที่ยังไม่ส่งข้อมูล", href: "/delivery-orders", icon: Truck },
};

const stockViews: Record<StockKey, Omit<QueueView, "detail">> = {
  raw: { code: "RM", label: "วัตถุดิบ", href: "/stock_rm_ff", icon: Leaf },
  wip: { code: "WIP", label: "งานระหว่างผลิต", href: "/stock_wip_ff", icon: Droplets },
  products: { code: "FG", label: "สินค้าสำเร็จรูป", href: "/stock_products", icon: Package },
  "products-bio": { code: "BIO", label: "สินค้า BIO", href: "/stock_products_bio", icon: Boxes },
  packaging: { code: "PK", label: "บรรจุภัณฑ์", href: "/stock_remaining_materials_ff", icon: PackageOpen },
  "customer-materials": { code: "ลูกค้า", label: "วัสดุของลูกค้า", href: "/stock_customer_materials", icon: Container },
};

const number = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 0 });
const month = (value: string) =>
  new Intl.DateTimeFormat("th-TH", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

type Tag = { text: string; tone: "warning" | "danger" };
type Row = QueueView & { key: string; value: string; tags?: Tag[] };
const queueRow = (view: QueueView, queue: DashboardQueue, showAge: boolean): Row => ({
  ...view, key: queue.key, value: number(queue.total),
  tags: showAge
    ? [{ text: `เริ่มล่าช้า ${number(queue.warning)}`, tone: "warning" }, { text: `เกินกำหนด ${number(queue.overdue)}`, tone: "danger" }]
    : undefined,
});

/** Names the most urgent item that can still be reordered in time. */
function refillRow(key: string, view: Omit<QueueView, "detail">, list: RefillList, about: string, describe: (item: RefillItem) => string): Row {
  const left = list.items.filter((item) => item.remaining > 0);
  return {
    ...view, key, value: number(list.items.length),
    detail: left.length ? `${about} · ด่วนสุด ${left[0].name.trim()} ${describe(left[0])}` : about,
    tags: [{ text: `ใกล้หมด ${number(left.length)}`, tone: "warning" }, { text: `หมดแล้ว ${number(list.items.length - left.length)}`, tone: "danger" }],
  };
}

function stockRow(stock: StockPosition, today: string): Row {
  const units = stock.quantities.slice(0, 3).map(({ unit, quantity }) => `${number(quantity)} ${unit}`.trim()).join(" · ");
  const sizes = [stock.litres ? `${number(stock.litres)} ลิตร` : "", stock.kg ? `${number(stock.kg)} กก.` : ""].filter(Boolean);
  const count = `มีของ ${number(stock.inStock)} จาก ${number(stock.items)} รายการ`;
  const figures =
    stock.key === "raw" ? { value: `฿${number(stock.value ?? 0)}`, detail: `${units || "0 กก."} · ${count}` }
    : stock.key === "wip" ? { value: units || "0", detail: `${count}${stock.quantities.some(({ unit }) => !unit) ? " · ต้นทางไม่ได้ระบุหน่วย" : ""}` }
    : stock.key === "products" || stock.key === "products-bio" ? { value: sizes[0] ?? "0", detail: [sizes[1] && `ผง/เม็ดอีก ${sizes[1]}`, count].filter(Boolean).join(" · ") }
    : { value: `${number(stock.inStock)} รายการ`, detail: count };
  if (!stock.asOf) return { ...stockViews[stock.key], key: stock.key, value: "—", detail: "ยังไม่มีข้อมูลสต็อก" };
  const tags: Tag[] = [];
  if (stock.asOf.slice(0, 7) < today.slice(0, 7)) tags.push({ text: `ข้อมูลถึงงวด ${month(stock.asOf)}`, tone: "warning" });
  if (stock.negative) tags.push({ text: `ติดลบ ${number(stock.negative)} รายการ`, tone: "danger" });
  return { ...stockViews[stock.key], ...figures, key: stock.key, tags };
}

function QueueCard({ id, eyebrow, title, note, rows, tone, wide = false }: {
  id: string;
  eyebrow: string;
  title: string;
  note: React.ReactNode;
  rows: Row[];
  tone: "primary" | "success";
  wide?: boolean;
}) {
  const pathname = usePathname();
  const accent = tone === "primary" ? "text-(--primary-ink)" : "text-success";
  return (
    <Card role="region" aria-labelledby={id} className="h-full gap-0 rounded-3xl p-5 shadow-[0_8px_30px_rgba(24,56,90,0.06)] sm:p-6">
      <div className="flex items-start justify-between gap-4 border-b pb-4">
        <div>
          <p className={cn("text-[11px] font-bold tracking-[0.2em] uppercase", accent)}>{eyebrow}</p>
          <h3 id={id} className="mt-1.5 text-xl font-bold text-(--primary-ink)">{title}</h3>
        </div>
        {note}
      </div>
      <ul className={wide ? "grid xl:grid-cols-2 xl:gap-x-10 [&>li]:border-b xl:[&>li:nth-last-child(-n+2)]:border-b-0 [&>li:last-child]:border-b-0" : "divide-y"}>
        {rows.map((row) => (
          <li key={row.key}>
            <Link
              href={businessHref(row.href, pathname)}
              aria-label={[`${row.code} ${row.label} ${row.value}`, ...(row.tags ?? []).map((tag) => tag.text)].join(" ")}
              className="group grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg py-4 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                className={cn(
                  "flex size-10 items-center justify-center rounded-xl transition-colors duration-200",
                  accent,
                  tone === "primary" ? "bg-primary/7 group-hover:bg-primary/12" : "bg-success/8 group-hover:bg-success/15",
                )}
              >
                <row.icon className="size-4.5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-(--primary-ink)">
                  <span className={cn("mr-1.5", accent)}>{row.code}</span>
                  {row.label}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{row.detail}</span>
                {!!row.tags?.length && (
                  <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold">
                    {row.tags.map((tag) => <span key={tag.text} className={tag.tone === "warning" ? "text-warning" : "text-danger"}>{tag.text}</span>)}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                <span className={cn("text-right font-bold text-(--primary-ink) tabular-nums", wide ? "text-lg sm:text-xl" : "text-2xl")}>{row.value}</span>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground/50 transition-transform duration-200 group-hover:text-(--primary-ink) motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function WorkQueueCards({ queues, refill, stock, today }: {
  queues: DashboardQueue[];
  refill: { raw: RefillList | null; packaging: RefillList | null };
  stock: StockPosition[];
  today: string;
}) {
  const rowsOf = (views: Partial<Record<QueueKey, QueueView>>, showAge: boolean) =>
    queues.flatMap((queue) => { const view = views[queue.key]; return view ? [queueRow(view, queue, showAge)] : []; });
  const buying = rowsOf(procurement, false);
  if (refill.raw)
    buying.push(refillRow("raw-refill", { ...stockViews.raw, label: "ต้องสั่งเพิ่ม" }, refill.raw, `เหลือใช้ไม่ถึง ${REFILL_DAYS} วัน`,
      (item) => `อีก ${number(item.daysLeft ?? 0)} วัน`));
  if (refill.packaging)
    buying.push(refillRow("packaging-refill", { ...stockViews.packaging, label: "ต้องสั่งเพิ่ม" }, refill.packaging, "ต่ำกว่า Safety stock",
      (item) => `เหลือ ${number(item.remaining)} ${item.unit}`));
  const working = rowsOf(operations, true);
  if (!buying.length && !working.length && !stock.length) return null;
  return (
    <section aria-labelledby="current-queues-title" className="space-y-5">
      <div>
        <p className="text-xs font-bold tracking-[0.16em] text-muted-foreground">คิวงาน</p>
        <h2 id="current-queues-title" className="mt-1 text-xl font-bold">สถานะจัดซื้อและหน้างาน</h2>
        <p className="mt-1 text-sm text-muted-foreground">จำนวนรายการที่ยังต้องติดตามในแต่ละกระบวนการ</p>
      </div>
      <div className={cn("grid gap-5", buying.length > 0 && working.length > 0 && "xl:grid-cols-2")}>
        {buying.length > 0 && (
          <QueueCard
            id="procurement-queue-title" eyebrow="Procurement flow" title="คิวงานจัดซื้อ" tone="primary" rows={buying}
            note={<Badge variant="secondary" className="rounded-full px-3 py-1">ตามสิทธิ์ของคุณ</Badge>}
          />
        )}
        {working.length > 0 && (
          <QueueCard
            id="operations-queue-title" eyebrow="Operations flow" title="คิวหน้างาน" tone="success" rows={working}
            note={<span className="text-right text-[11px] font-medium text-muted-foreground">SLA {WARNING_DAYS} วัน / {OVERDUE_DAYS} วัน</span>}
          />
        )}
      </div>
      {stock.length > 0 && (
        <QueueCard
          id="stock-title" eyebrow="Stock flow" title="สต็อกคงเหลือ" tone="primary" wide rows={stock.map((row) => stockRow(row, today))}
          note={<span className="text-right text-[11px] font-medium text-muted-foreground">งวดล่าสุดของแต่ละหน้า</span>}
        />
      )}
    </section>
  );
}
