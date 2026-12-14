import test from "node:test";
import assert from "node:assert/strict";
import { mapStockRow } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { aggregateYear } from "../src/features/stock_products_bio/stock_products_bio_year.ts";

const row = (code, source) => mapStockRow(7, column => ({ text: column === 3 ? code : column === 4 ? `สินค้า ${code}` : column === 5 ? "ซอง" : (source[column] ?? "") }));
// columns: 6 ยอด, 7 รับเข้า, 8 รับคืน, 9 จ่ายลูกค้า, 10 ส่งเสริม, 13 ชำรุด
test("yearly rows sum amounts, take the first month's opening balance and recompute remaining", () => {
  const rows = aggregateYear([
    { period: "2026-02", rows: [row("A", { 6: "10", 7: "100", 9: "30" })] },
    { period: "2026-01", rows: [row("A", { 6: "5", 7: "50", 9: "20", 13: "2" }), row("B", { 7: "7" })] },
  ]);
  const a = rows.find(r => r.item.code.text === "A");
  assert.equal(a.summary.balance_quantity.text, "5");
  assert.equal(a.summary.received_in.text, "150");
  assert.equal(a.summary.issued_customer.text, "50");
  assert.equal(a.summary.damaged.text, "2");
  assert.equal(a.summary.remaining_quantity.text, "105");
  assert.equal(rows.find(r => r.item.code.text === "B").summary.remaining_quantity.text, "7");
  assert.equal(rows.length, 2);
});
test("a non numeric month is flagged instead of treated as zero", () => {
  const [a] = aggregateYear([{ period: "2026-01", rows: [row("A", { 7: "abc" })] }]);
  assert.equal(a.summary.received_in.error, "ตรวจสอบ");
});
import { summarizeMonths } from "../src/features/stock_products_bio/stock_products_bio_year.ts";
test("monthly summary always has 12 months and sums each month's products", () => {
  const list = summarizeMonths("2026", [{ period: "2026-03", rows: [row("A", { 6: "10", 7: "5" }), row("B", { 7: "7" })] }]);
  assert.equal(list.length, 12);
  assert.equal(list[2].count, 2);
  assert.equal(list[2].summary.received_in.text, "12");
  assert.equal(list[0].count, 0);
  assert.equal(list[0].summary.received_in.text, "0");
});
test("a code listed twice in its first month adds both opening balances", () => {
  const [a] = aggregateYear([{ period: "2026-01", rows: [row("A", { 6: "4", 7: "1" }), row("A", { 6: "6", 7: "2" })] }]);
  assert.equal(a.summary.balance_quantity.text, "10");
  assert.equal(a.summary.received_in.text, "3");
  assert.equal(a.summary.remaining_quantity.text, "13");
});
