import type { OrderedProduct, RefillList, StockPosition } from "./dashboard-stock.ts";

export type DashboardPeriod = "today" | "week" | "month" | "year" | "custom";
export type DateRange = { from: string; to: string };
export type AnalyticsRow = {
  date: string;
  sales: number;
  orders: number;
  /** Finished goods entering stock, worked out from the size in each product name. */
  producedLitres: number;
  rawUsedKg: number;
  salesOrders: number;
};
export type SeriesKey = Exclude<keyof AnalyticsRow, "date">;
export type TrendEntry = { date: string; key: SeriesKey; value: number };
export type QueueKey =
  | "pr-approval" | "po-approval" | "po-receipt"
  | "qc-raw" | "hub-order" | "production" | "packing" | "delivery";
export type DashboardQueue = { key: QueueKey; total: number; warning: number; overdue: number };
export type SalesLine = { sku: string; name: string; unit: string; quantity: number; amount: number };
export type DashboardSection = "purchasing" | "qc" | "sales" | "orders" | "production" | "packing" | "delivery"
  | "salesOrders" | "rawUse" | "stock";
export type DashboardData = {
  today: string;
  range: DateRange;
  updatedAt: string;
  rows: AnalyticsRow[];
  /** null means the user has no permission, or the section could not be read. */
  totals: {
    sales: number | null;
    invoices: number | null;
    orders: number | null;
    salesOrders: number | null;
    /** Orders without a date; they belong to no period. */
    undatedSalesOrders: number | null;
    salesCustomers: number | null;
    producedLitres: number | null;
    producedKg: number | null;
    /** Receipts whose product name has no size, so they are in neither figure. */
    producedUnknown: number | null;
    rawUsedKg: number | null;
    packedLitres: number | null;
    packedKg: number | null;
  };
  /** The same number of days just before the range; null for a range in the future. */
  previousRange: DateRange | null;
  previous: Partial<Record<SeriesKey, number>>;
  /** Newest day with data in each source, whatever the range. */
  latest: Partial<Record<SeriesKey, string | null>>;
  orderedProducts: OrderedProduct[] | null;
  stock: StockPosition[];
  refill: { raw: RefillList | null; packaging: RefillList | null };
  topSales: SalesLine[] | null;
  queues: DashboardQueue[];
  failed: DashboardSection[];
};

export const MAX_RANGE_DAYS = 366;
export const WARNING_DAYS = 1;
export const OVERDUE_DAYS = 3;

const dayMs = 86_400_000;
const iso = (value: Date) => value.toISOString().slice(0, 10);
const parse = (value: string) => new Date(`${value}T00:00:00Z`);
export const daysBetween = (from: string, to: string) =>
  Math.round((parse(to).getTime() - parse(from).getTime()) / dayMs);

function validDay(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(parse(value).getTime()) &&
    iso(parse(value)) === value
  );
}
export function validRange(range: DateRange) {
  return (
    validDay(range.from) &&
    validDay(range.to) &&
    range.from <= range.to &&
    daysBetween(range.from, range.to) < MAX_RANGE_DAYS
  );
}
export function periodRange(
  period: Exclude<DashboardPeriod, "custom">,
  anchor: string,
): DateRange {
  const today = parse(anchor);
  if (period === "today") return { from: anchor, to: anchor };
  if (period === "week")
    return { from: iso(new Date(today.getTime() - 6 * dayMs)), to: anchor };
  const year = today.getUTCFullYear(),
    month = today.getUTCMonth();
  return period === "month"
    ? {
        from: iso(new Date(Date.UTC(year, month, 1))),
        to: iso(new Date(Date.UTC(year, month + 1, 0))),
      }
    : { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Quantities are stored as text in several documents; unreadable values count as zero. */
export function toNumber(value: unknown) {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value.replaceAll(",", ""))
        : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}
/** Removes float noise such as 0.30000000000000004 after summing. */
export const round = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/** Zero-filled day buckets, or month buckets for ranges longer than 62 days. */
export function buildTrend(
  range: DateRange,
  entries: TrendEntry[],
): AnalyticsRow[] {
  if (!validRange(range)) throw new Error("Invalid dashboard date range");
  const monthly = daysBetween(range.from, range.to) + 1 > 62;
  const bucketOf = (day: string) => (monthly ? day.slice(0, 7) : day);
  const buckets = new Map<string, AnalyticsRow>();
  for (let day = range.from; day <= range.to; day = iso(new Date(parse(day).getTime() + dayMs)))
    if (!buckets.has(bucketOf(day)))
      buckets.set(bucketOf(day), { date: bucketOf(day), sales: 0, orders: 0, producedLitres: 0, rawUsedKg: 0, salesOrders: 0 });
  for (const entry of entries) {
    if (entry.date < range.from || entry.date > range.to) continue;
    const bucket = buckets.get(bucketOf(entry.date))!;
    bucket[entry.key] = round(bucket[entry.key] + entry.value);
  }
  return [...buckets.values()];
}

/** Ranks by sales amount. The same product sold in two units stays as two rows. */
export function topSales(lines: SalesLine[]): SalesLine[] {
  const products = new Map<string, SalesLine>();
  for (const line of lines) {
    const key = JSON.stringify([line.sku || line.name, line.unit]);
    const product = products.get(key) ?? { ...line, quantity: 0, amount: 0 };
    product.quantity = round(product.quantity + line.quantity);
    product.amount = round(product.amount + line.amount);
    products.set(key, product);
  }
  return [...products.values()].filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5);
}

/** Ages a work queue by the Bangkok day each document started waiting. */
export function ageQueue(key: QueueKey, since: string[], today: string): DashboardQueue {
  const ages = since.map((day) => daysBetween(day, today));
  return {
    key,
    total: ages.length,
    warning: ages.filter((age) => age >= WARNING_DAYS && age < OVERDUE_DAYS).length,
    overdue: ages.filter((age) => age >= OVERDUE_DAYS).length,
  };
}

type PoLine = { code: string; name: string; unit: string; ordered: string; received: string };
type ReceiptLine = { code: string; name: string; unit: string; quantity: string };
/** Receipts point to a PO by number; the PO itself does not store what was received. */
export function awaitingReceipt(lines: PoLine[], receipts: ReceiptLine[]) {
  const key = (line: { code: string; name: string; unit: string }) =>
    `${(line.code || line.name).trim().toLowerCase()}|${line.unit.trim().toLowerCase()}`;
  const ordered = new Map<string, number>();
  const received = new Map<string, number>();
  const add = (map: Map<string, number>, id: string, value: number) =>
    map.set(id, round((map.get(id) ?? 0) + value));
  const stored = new Map<string, number>();
  for (const line of lines) {
    add(ordered, key(line), toNumber(line.ordered));
    add(stored, key(line), toNumber(line.received));
  }
  for (const line of receipts) add(received, key(line), toNumber(line.quantity));
  return [...ordered].some(
    ([id, amount]) => Math.max(stored.get(id) ?? 0, received.get(id) ?? 0) < amount,
  );
}
