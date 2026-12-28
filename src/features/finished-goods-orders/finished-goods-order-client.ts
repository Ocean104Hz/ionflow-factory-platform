import { businessFetch } from "@/src/lib/factory-path";
import type { NumberReservation } from "../../lib/document-number/contract";
import type { FinishedGoodsOrder, FinishedGoodsOrderDraft } from "./finished-goods-order-domain";

type HistoryFilters = { search: string; from: string; to: string };
export function hasUsableFinishedGoodsNumber(value: NumberReservation | null, date: string, now = Date.now()): boolean {
  return Boolean(value && value.documentNo && value.documentDate === date && Date.parse(value.expiresAt) > now);
}
export function sortFinishedGoodsOrders(records: readonly FinishedGoodsOrder[]): FinishedGoodsOrder[] {
  return [...records].sort((a,b) => b.date.localeCompare(a.date) || b.documentNumber.localeCompare(a.documentNumber));
}
export function filterFinishedGoodsOrders(records: readonly FinishedGoodsOrder[], filters: HistoryFilters): FinishedGoodsOrder[] {
  if (filters.from && filters.to && filters.from > filters.to) return [];
  const keyword = filters.search.trim().toLowerCase();
  return records.filter(row => (!filters.from || row.date >= filters.from) && (!filters.to || row.date <= filters.to) &&
    [row.documentNumber, row.locationName, row.reason, ...row.items.flatMap(item => [item.code,item.name])].some(value => value.toLowerCase().includes(keyword)));
}
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : null;
}
function isOrder(value: unknown): value is FinishedGoodsOrder {
  const row = object(value);
  return Boolean(row && typeof row.id === "string" && row.id && typeof row.documentNumber === "string" && typeof row.date === "string" && typeof row.location === "string" && typeof row.locationName === "string" && typeof row.reason === "string" && Array.isArray(row.items) && row.items.every((item:unknown) => { const entry=object(item); return entry && typeof entry.code === "string" && typeof entry.name === "string"; }));
}
async function request(init: RequestInit): Promise<unknown> {
  const response = await businessFetch("/api/finished-goods-orders", { cache:"no-store", credentials:"same-origin", ...init });
  const body = object(await response.json().catch(() => null));
  if (!response.ok || body?.ok !== true) throw new Error(typeof body?.message === "string" ? body.message : "เชื่อมต่อใบสั่งผลิตสินค้าสำเร็จรูปไม่สำเร็จ");
  return body.data;
}
export async function loadFinishedGoodsOrders(signal?: AbortSignal): Promise<FinishedGoodsOrder[]> {
  const data = await request({ signal });
  if (!Array.isArray(data) || !data.every(isOrder)) throw new Error("ข้อมูลประวัติเอกสารไม่ถูกต้อง");
  return data;
}
export async function saveFinishedGoodsOrder(document: FinishedGoodsOrderDraft, numberReservationId: string, csrfToken: string): Promise<FinishedGoodsOrder> {
  const data = await request({ method:"POST", headers:{ "Content-Type":"application/json", "x-csrf-token":csrfToken }, body:JSON.stringify({ action:"save", document, numberReservationId }) });
  if (!isOrder(data) || data.documentNumber !== document.documentNumber || data.date !== document.date || data.location !== document.location) throw new Error("ผลการบันทึกไม่ตรงกับเอกสาร กรุณาตรวจประวัติก่อนลองใหม่");
  return data;
}
export async function updateFinishedGoodsOrder(id: string, document: FinishedGoodsOrderDraft, csrfToken: string): Promise<FinishedGoodsOrder> {
  const data = await request({ method:"POST", headers:{ "Content-Type":"application/json", "x-csrf-token":csrfToken }, body:JSON.stringify({ action:"update", id, document }) });
  if (!isOrder(data) || data.id !== id || data.documentNumber !== document.documentNumber) throw new Error("ผลการแก้ไขไม่ตรงกับเอกสาร กรุณาตรวจประวัติก่อนลองใหม่");
  return data;
}
export async function deleteFinishedGoodsOrder(id: string, csrfToken: string): Promise<void> {
  const data = object(await request({ method:"POST", headers:{ "Content-Type":"application/json", "x-csrf-token":csrfToken }, body:JSON.stringify({ action:"delete", id }) }));
  if (data?.id !== id) throw new Error("ผลการลบไม่ตรงกับเอกสาร กรุณาตรวจประวัติก่อนลองใหม่");
}
