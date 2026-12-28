import { daysBetween, round, toNumber, type DateRange } from "./dashboard-domain.ts";

export type ProductSize = { measure: "litre" | "kg"; amount: number };
export type StockKey = "raw" | "wip" | "products" | "products-bio" | "packaging" | "customer-materials";
export type UnitTotal = { unit: string; quantity: number };
export type StockPosition = {
  key: StockKey;
  /** First day of the newest report month, or null when nothing was recorded yet. */
  asOf: string | null;
  items: number;
  inStock: number;
  negative: number;
  /** Largest first. Different units are never added together. */
  quantities: UnitTotal[];
  /** Baht. Only raw materials store an average price. */
  value: number | null;
  litres: number | null;
  kg: number | null;
};
export type StockLine = {
  code: string; name: string; unit: string; period: string; quantity: string | null;
  price?: string | null; safety?: string | null;
};
export type RefillItem = {
  code: string; name: string; unit: string; remaining: number;
  /** Average use per day; null for packaging, which is compared with its safety stock. */
  dailyUse: number | null;
  daysLeft: number | null;
  safety: number | null;
};
export type RefillList = { asOf: string | null; items: RefillItem[] };
export type SalesOrderLine = { document: string; date: string; customer: string; product: string; unit: string; quantity: string | null };
export type OrderedProduct = { name: string; unit: string; quantity: number; orders: number };

export const REFILL_DAYS = 30;

const sizeUnits: Record<string, ProductSize> = {
  "ลิตร": { measure: "litre", amount: 1 }, "ล": { measure: "litre", amount: 1 }, l: { measure: "litre", amount: 1 },
  "ซีซี": { measure: "litre", amount: 0.001 }, cc: { measure: "litre", amount: 0.001 }, ml: { measure: "litre", amount: 0.001 },
  "มล": { measure: "litre", amount: 0.001 }, "มิลลิลิตร": { measure: "litre", amount: 0.001 },
  "กิโลกรัม": { measure: "kg", amount: 1 }, "กก": { measure: "kg", amount: 1 }, kg: { measure: "kg", amount: 1 },
  "กรัม": { measure: "kg", amount: 0.001 }, g: { measure: "kg", amount: 0.001 }, "ตัน": { measure: "kg", amount: 1000 },
};
export function sizeOf(quantity: unknown, unit: string): ProductSize | null {
  const base = sizeUnits[unit.replace(/[.\s]/g, "").toLowerCase()];
  const amount = toNumber(quantity);
  return base && amount > 0 ? { measure: base.measure, amount: amount * base.amount } : null;
}

/** Reads "ขนาด 250 ซีซี" from a product name: how much one counted unit holds, or null when the name does not say. */
export function productSize(name: string, unit = ""): ProductSize | null {
  const match = /(\d+(?:\.\d+)?)\s*(มิลลิลิตร|ลิตร|ซีซี|มล|cc|ml|กิโลกรัม|กก|กรัม)/i.exec(name.replace(/(\d),(?=\d{3})/g, "$1"));
  const size = match && sizeOf(match[1], match[2]);
  if (!size) return null;
  // One set or box holds several pieces, e.g. "1 ลิตร * 2 ขวด" or "( 3 เม็ด/กล่อง)".
  const pieces =
    unit.trim() === "ชุด" ? /[*xX×]\s*(\d+)\s*(?:ขวด|ซอง|ถุง|แกลลอน)/.exec(name)
    : unit.trim() === "กล่อง" ? /(\d+)\s*(?:เม็ด|ซอง|ขวด)\s*\/\s*กล่อง/.exec(name)
    : null;
  return { ...size, amount: size.amount * (pieces ? Number(pieces[1]) : 1) };
}

export function measureTotals(rows: { quantity: unknown; size: ProductSize | null }[]) {
  const totals = { litre: 0, kg: 0, unknown: 0 };
  for (const { quantity, size } of rows) {
    const amount = toNumber(quantity);
    if (!amount) continue;
    if (size) totals[size.measure] += amount * size.amount;
    else totals.unknown += 1;
  }
  return { litre: round(totals.litre), kg: round(totals.kg), unknown: totals.unknown };
}

const itemKey = (line: StockLine) => line.code.trim() || `${line.name.trim()}|${line.unit.trim()}`;

/** The BIO report starts a new month with only the products that moved, so each product keeps its own newest month. */
export function newestPerItem(lines: StockLine[]): StockLine[] {
  const newest = new Map<string, string>();
  for (const line of lines)
    if (line.period > (newest.get(itemKey(line)) ?? "")) newest.set(itemKey(line), line.period);
  return lines.filter((line) => line.period === newest.get(itemKey(line)));
}

export function stockPosition(key: StockKey, lines: StockLine[]): StockPosition {
  const units = new Map<string, number>();
  for (const line of lines) {
    const quantity = toNumber(line.quantity);
    if (quantity) units.set(line.unit.trim(), round((units.get(line.unit.trim()) ?? 0) + quantity));
  }
  const products = key === "products" || key === "products-bio";
  const measured = products
    ? measureTotals(lines.map((line) => ({ quantity: line.quantity, size: productSize(line.name, line.unit) })))
    : null;
  return {
    key,
    asOf: lines.reduce<string | null>((latest, line) => (!latest || line.period > latest ? line.period : latest), null),
    items: lines.length,
    inStock: lines.filter((line) => toNumber(line.quantity) > 0).length,
    negative: lines.filter((line) => toNumber(line.quantity) < 0).length,
    quantities: [...units].map(([unit, quantity]) => ({ unit, quantity })).sort((a, b) => b.quantity - a.quantity),
    // Issues posted by the app change the weight but not the stored value, so the value is worked out again here.
    value: key === "raw" ? round(lines.reduce((sum, line) => sum + toNumber(line.quantity) * toNumber(line.price), 0)) : null,
    litres: measured?.litre ?? null,
    kg: measured?.kg ?? null,
  };
}

export type UsageLine = { code: string; period: string; used: string | null };
/**
 * Raw materials that last less than 30 days. Use per day comes from the three newest finished months in which the
 * material was used; months without use are skipped so a month nobody has filled in yet does not hide a shortage.
 */
export function rawRefill(stock: StockLine[], usage: UsageLine[], today: string): RefillList {
  const months = new Map<string, { period: string; used: number }[]>();
  for (const line of usage) {
    const used = toNumber(line.used);
    if (used > 0 && line.period.slice(0, 7) < today.slice(0, 7))
      months.set(line.code, [...(months.get(line.code) ?? []), { period: line.period, used }]);
  }
  const items = stock.flatMap((line): RefillItem[] => {
    const recent = (months.get(line.code) ?? []).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 3);
    if (!recent.length) return [];
    const days = recent.reduce((sum, { period }) => sum + daysInMonth(period), 0);
    const dailyUse = recent.reduce((sum, { used }) => sum + used, 0) / days;
    const remaining = toNumber(line.quantity);
    const daysLeft = Math.max(0, Math.floor(remaining / dailyUse));
    return daysLeft < REFILL_DAYS
      ? [{ code: line.code, name: line.name, unit: line.unit, remaining, dailyUse: round(dailyUse), daysLeft, safety: null }]
      : [];
  }).sort((a, b) => a.daysLeft! - b.daysLeft! || b.dailyUse! - a.dailyUse!);
  return { asOf: stock[0]?.period ?? null, items };
}
const daysInMonth = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();

/** Packaging below the safety stock typed on its stock page. Items without one cannot be judged. */
export function packagingRefill(stock: StockLine[]): RefillList {
  const items = stock.flatMap((line): RefillItem[] => {
    const remaining = toNumber(line.quantity), safety = toNumber(line.safety);
    return safety > 0 && remaining < safety
      ? [{ code: line.code, name: line.name, unit: line.unit, remaining, dailyUse: null, daysLeft: null, safety }]
      : [];
  }).sort((a, b) => a.remaining / a.safety! - b.remaining / b.safety! || b.safety! - a.safety!);
  return { asOf: stock[0]?.period ?? null, items };
}

// The source file spells ำ as two characters in some rows.
const clean = (value: string) => value.replaceAll("\u0e4d\u0e32", "\u0e33").replace(/\s+/g, " ").trim();
/** One order number can fill several rows, so orders are counted by number and dated by their first row. */
export function salesOrders(lines: SalesOrderLine[]) {
  const documents = new Map<string, string>();
  const products = new Map<string, OrderedProduct & { documents: Set<string> }>();
  const customers = new Set<string>();
  for (const line of lines) {
    const document = clean(line.document);
    const first = documents.get(document);
    if (!first || line.date < first) documents.set(document, line.date);
    const name = clean(line.product), unit = clean(line.unit), customer = clean(line.customer);
    const id = `${name}|${unit}`;
    const product = products.get(id) ?? { name, unit, quantity: 0, orders: 0, documents: new Set<string>() };
    product.quantity = round(product.quantity + toNumber(line.quantity));
    product.documents.add(document);
    products.set(id, product);
    if (customer) customers.add(customer);
  }
  const ranked = [...products.values()].filter((row) => row.quantity > 0)
    .map(({ documents: found, ...row }): OrderedProduct => ({ ...row, orders: found.size }))
    .sort((a, b) => b.quantity - a.quantity);
  // Bottles and sachets are not comparable, so every unit has its own top five.
  const units = [...new Set(ranked.map((row) => row.unit))]
    .map((unit) => ({ unit, rows: ranked.filter((row) => row.unit === unit).slice(0, 5) }))
    .sort((a, b) => b.rows.reduce((sum, row) => sum + row.quantity, 0) - a.rows.reduce((sum, row) => sum + row.quantity, 0));
  return {
    dates: [...documents.values()],
    products: units.flatMap(({ rows }) => rows),
    customerCount: customers.size,
  };
}

/** The same number of days just before the range. Days that have not happened yet are left out of both sides. */
export function previousRange(range: DateRange, today: string): DateRange | null {
  const to = range.to < today ? range.to : today;
  if (range.from > to) return null;
  const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return { from: shift(range.from, -(daysBetween(range.from, to) + 1)), to: shift(range.from, -1) };
}
