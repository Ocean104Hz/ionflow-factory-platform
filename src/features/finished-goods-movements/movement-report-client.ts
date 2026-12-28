import { businessFetch } from "@/src/lib/factory-path";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import type { MovementReport, MovementReportInput, ProductOption } from "./movement-report-domain";

const url = "/api/finished-goods-movements";
async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await businessFetch(path, { cache: "no-store", credentials: "same-origin", ...init });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; message?: string } | null;
  if (!response.ok || !body?.ok) throw new Error(body?.message ?? "เชื่อมต่อใบรายงานรับ-จ่ายสินค้าสำเร็จรูปไม่สำเร็จ");
  return body.data as T;
}
async function post<T>(command: object): Promise<T> {
  return request<T>(url, { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": await readFactoryCsrfToken() }, body: JSON.stringify(command) });
}

export const loadReports = (signal: AbortSignal) => request<MovementReport[]>(url, { signal });
export const loadProducts = (signal: AbortSignal) => request<ProductOption[]>(`${url}?view=products`, { signal });
export const saveReport = (report: MovementReportInput, current: MovementReport | null, numberReservationId?: string) =>
  post<MovementReport>({ action: "save", report, ...(current ? { id: current.id, revision: current.revision } : { numberReservationId }) });
export const deleteReport = (report: MovementReport) => post<{ id: string }>({ action: "delete", id: report.id, revision: report.revision });
