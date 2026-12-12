import type { Filters } from "@/src/components/factory/patterns";
import type { ProductionOrder, Source } from "@/src/lib/mock-data";

export type ProductionPurchasingFilters = Filters & { pickupToday: boolean };

const bangkokDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok", calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit",
});

function localDay(value: string): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = bangkokDate.formatToParts(date);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value ?? "").join("-");
}

export function matchesProductionPurchasingFilters(
  order: ProductionOrder,
  source: Source,
  filters: ProductionPurchasingFilters,
  today: string,
): boolean {
  if (order.source !== source) return false;
  if (filters.from && filters.to && filters.from > filters.to) return false;
  const search = `${order.number} ${order.customer} ${order.company} ${order.salesOrder} ${order.items.map(item => item.sku).join(" ")}`.toLowerCase();
  if (!search.includes(filters.search.trim().toLowerCase())) return false;
  if (filters.status !== "all" && order.document !== filters.status) return false;
  if (filters.from || filters.to) {
    const received = localDay(order.received);
    if (!received || (filters.from && received < filters.from) || (filters.to && received > filters.to)) return false;
  }
  if (filters.pickupToday && (!today || localDay(order.pickup) !== today)) return false;
  return filters.cancellation === "all" || (filters.cancellation === "none" ? !order.cancellation : order.cancellation?.status === "รอพิจารณา");
}
