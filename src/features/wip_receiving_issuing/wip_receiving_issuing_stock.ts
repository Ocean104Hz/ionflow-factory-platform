import { businessFetch } from "@/src/lib/factory-path";
import {
  WIP_MASTER_ITEMS,
  type WipItemId,
} from "./wip_receiving_issuing_domain";

const STOCK_API = "/api/stock/wip-ff/balances";

export type WipStockReferenceStatus =
  | "REFERENCE_ONLY"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNCONFIRMED_CODE"
  | "NO_MONTHLY_SNAPSHOT";

/** Historical reference only, not the current live stock balance. */
export type WipStockReferenceBalance = Readonly<{
  wip_item_id: WipItemId;
  wip_name: string;
  code_new: string | null;
  source_name: string | null;
  status: WipStockReferenceStatus;
  period_date: string | null;
  opening_balance: string | null;
  closing_balance: string | null;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonblankText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNullableText(value: unknown): value is string | null {
  return value === null || isNonblankText(value);
}

function isAmount(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))
  );
}

function isReferenceStatus(value: unknown): value is WipStockReferenceStatus {
  return (
    value === "REFERENCE_ONLY" ||
    value === "NOT_FOUND" ||
    value === "CONFLICT" ||
    value === "UNCONFIRMED_CODE" ||
    value === "NO_MONTHLY_SNAPSHOT"
  );
}

function invalidResponse(): never {
  throw new Error("รูปแบบข้อมูล Stock WIP ไม่ถูกต้อง");
}

/** Validate only the display projection, never the historic raw snapshots. */
export function readWipStockReferenceBalances(
  payload: unknown,
): WipStockReferenceBalance[] {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.status !== "SETUP_REQUIRED" ||
    !Array.isArray(payload.reference_balances) ||
    payload.reference_balances.length !== WIP_MASTER_ITEMS.length
  ) {
    return invalidResponse();
  }

  const rows: unknown[] = payload.reference_balances;
  const balances = new Map<WipItemId, WipStockReferenceBalance>();
  const referenceCodes = new Set<string>();

  for (const row of rows) {
    if (!isRecord(row)) return invalidResponse();

    const item = WIP_MASTER_ITEMS.find(
      (master) => master.id === row.wip_item_id,
    );
    const {
      wip_name,
      code_new,
      source_name,
      status,
      period_date,
      opening_balance,
      closing_balance,
    } = row;

    if (
      !item ||
      balances.has(item.id) ||
      !isNonblankText(wip_name) ||
      !isNullableText(code_new) ||
      !isNullableText(source_name) ||
      !isReferenceStatus(status) ||
      !isAmount(opening_balance) ||
      !isAmount(closing_balance) ||
      (period_date !== null &&
        (typeof period_date !== "string" ||
          !/^\d{4}-(?:0[1-9]|1[0-2])-01$/.test(period_date)))
    ) {
      return invalidResponse();
    }

    if (status === "REFERENCE_ONLY") {
      if (
        code_new === null ||
        source_name === null ||
        period_date === null ||
        referenceCodes.has(code_new.trim())
      ) {
        return invalidResponse();
      }
      referenceCodes.add(code_new.trim());
    } else if (
      source_name !== null ||
      period_date !== null ||
      opening_balance !== null ||
      closing_balance !== null
    ) {
      return invalidResponse();
    }

    balances.set(item.id, {
      wip_item_id: item.id,
      wip_name,
      code_new,
      source_name,
      status,
      period_date,
      opening_balance,
      closing_balance,
    });
  }

  return WIP_MASTER_ITEMS.map((item) => {
    const balance = balances.get(item.id);
    if (!balance) return invalidResponse();
    return balance;
  });
}

/** Same-origin authenticated GET; never changes a document or stock quantity. */
export async function loadWipStockReferenceBalances(
  signal: AbortSignal,
): Promise<WipStockReferenceBalance[]> {
  const response = await businessFetch(STOCK_API, {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  if (response.status === 401) {
    throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนโหลดยอด Stock WIP");
  }
  if (response.status === 403) {
    throw new Error("บัญชีนี้ไม่มีสิทธิ์อ่านข้อมูล Stock WIP");
  }
  if (!response.ok) {
    throw new Error("ไม่สามารถโหลดข้อมูล Stock WIP ได้");
  }

  const payload: unknown = await response.json();
  return readWipStockReferenceBalances(payload);
}
