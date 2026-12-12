import assert from "node:assert/strict";
import test from "node:test";
import { matchesProductionPurchasingFilters as matches } from "../src/features/production-orders/production-purchasing-filter-domain.ts";

const order = { source: "Sales Hub", number: "PDO-TEST", company: "Test Factory", customer: "Test Customer", salesOrder: "SO-TEST", items: [{ sku: "SKU-42" }], date: "2026-11-01", received: "2026-12-02T18:00:00Z", pickup: "2026-12-03T09:00:00+07:00", document: "รับข้อมูลแล้ว", cancellation: null };
const filters = { search: "", status: "all", from: "", to: "", pageSize: 10, cancellation: "all", productType: "all", pickupToday: false };
const today = "2026-12-03";
const check = (patch = {}, row = order, source = "Sales Hub") => matches(row, source, { ...filters, ...patch }, today);

test("source and existing search fields are preserved; SKU search is case insensitive", () => {
  assert.equal(check(), true);
  assert.equal(check({ search: "sku-42" }), true);
  assert.equal(check({ search: "so-test" }), true);
  assert.equal(check({ search: "missing" }), false);
  assert.equal(check({}, order, "Datalink"), false);
});
test("receipt date range uses Bangkok dates, not document dates", () => {
  assert.equal(check({ from: today, to: today }), true);
  assert.equal(check({ to: "2026-12-02" }), false);
  assert.equal(check({ from: today, to: "2026-12-02" }), false);
  assert.equal(check({ from: today }, { ...order, received: "" }), false);
});
test("pickup today uses original scheduled pickup in Bangkok and ignores proposals", () => {
  assert.equal(check({ pickupToday: true }), true);
  assert.equal(check({ pickupToday: true }, { ...order, pickup: "2026-12-02T18:00:00Z" }), true);
  assert.equal(check({ pickupToday: true }, { ...order, pickup: "2026-12-04", proposal: { pickup: today } }), false);
  assert.equal(check({ pickupToday: true }, { ...order, pickup: "invalid" }), false);
});
test("document and cancellation filters retain existing semantics", () => {
  assert.equal(check({ status: "ยกเลิกแล้ว" }), false);
  assert.equal(check({ cancellation: "none" }), true);
  assert.equal(check({ cancellation: "pending" }), false);
  assert.equal(check({ cancellation: "pending" }, { ...order, cancellation: { status: "รอพิจารณา" } }), true);
});
