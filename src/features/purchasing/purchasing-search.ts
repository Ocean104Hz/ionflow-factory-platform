export type PurchasingLookupRow = { id: string; code: string; name: string; detail?: string };

export function filterPurchasingRows<T extends PurchasingLookupRow>(rows: readonly T[], query: string): T[] {
  const terms = query.trim().toLocaleLowerCase("th").split(/\s+/).filter(Boolean);
  return rows.filter(row => {
    const text = `${row.code} ${row.name} ${row.detail ?? ""}`.toLocaleLowerCase("th");
    return terms.every(term => text.includes(term));
  });
}
