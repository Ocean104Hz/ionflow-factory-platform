import assert from "node:assert/strict";
import test from "node:test";
import { filterReceiptHistory, paginateReceiptHistory } from "../src/features/production-receipts-v1/production-receipt-v1-history.ts";

const records = [
  { id: "a", documentNumber: "REC-001", documentDate: "2026-11-01", location: "Plant A", productionOrderNumber: "PO-21" },
  { id: "b", documentNumber: "REC-002", documentDate: "2026-11-30", location: "Plant B", productionOrderNumber: "PO-22" },
  { id: "c", documentNumber: "REC-003", documentDate: "2026-12-01", location: "Plant B", productionOrderNumber: "PO-23" },
  { id: "d", documentNumber: "REC-004", documentDate: "", location: "Plant C", productionOrderNumber: "" },
];
const empty = { search: "", from: "", to: "" };
const ids = (rows) => rows.map((row) => row.id);

test("history searches the actual receipt number, site and order number", () => {
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, search: " rec-001 " })), ["a"]);
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, search: "PLANT B" })), ["b", "c"]);
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, search: "po-22" })), ["b"]);
});
test("history date range is inclusive, supports open bounds and excludes missing dates", () => {
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, from: "2026-11-01", to: "2026-11-30" })), ["a", "b"]);
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, to: "2026-11-30" })), ["a", "b"]);
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, from: "2026-11-30", search: "plant b" })), ["b", "c"]);
  assert.deepEqual(ids(filterReceiptHistory(records, { ...empty, from: "2026-12-01", to: "2026-11-01" })), []);
  assert.deepEqual(ids(filterReceiptHistory(records, empty)), ["a", "b", "c", "d"]);
});
test("history pagination clamps stale pages and preserves ordering without mutating rows", () => {
  assert.deepEqual(paginateReceiptHistory(records, 2, 2), { page: 2, total: 4, rows: records.slice(2) });
  assert.deepEqual(paginateReceiptHistory(records.slice(0, 1), 8, 2), { page: 1, total: 1, rows: records.slice(0, 1) });
  assert.deepEqual(paginateReceiptHistory([], 99, 10), { page: 1, total: 0, rows: [] });
  assert.deepEqual(ids(records), ["a", "b", "c", "d"]);
});
