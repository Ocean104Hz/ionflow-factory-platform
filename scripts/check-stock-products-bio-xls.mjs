// Read-only smoke check. Never import, connect to DB, or modify the source workbook.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { previewBioLegacyExcel } from "../src/server/stock-products-bio/excel-legacy-reader.ts";
import { STOCK_SHEET, SO_SHEETS, rowIdentity } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { calculateStockTotals, compareStockTotals, isStockTotalRow, sourceStockTotals } from "../src/features/stock_products_bio/stock_products_bio_totals.ts";
import { verifyPeriod, candidates, planFirstImport } from "../src/server/stock-products-bio/import-service.ts";
const file = process.argv[2];
if (!file || !/\.xls$/i.test(file)) throw new Error('Usage: node --experimental-strip-types scripts/check-stock-products-bio-xls.mjs "path/to/BIO.xls"');
const buffer = readFileSync(file);
const workbook = previewBioLegacyExcel(basename(file), Uint8Array.from(buffer).buffer);
assert.deepEqual(workbook.sheets.map(s=>s.name),[STOCK_SHEET,...SO_SHEETS]);
verifyPeriod(workbook,"2026-11");
assert.deepEqual(workbook.sheets.map(s=>s.rows.length),[487,2,4,8,3,4,16,1,10,25,13,2,3,4,4,1,1], "Row coverage must match the inspected source");
const countFormulas = value => {
  if (!value || typeof value !== "object") return 0;
  if (typeof value.formula === "string") return 1;
  return Object.values(value).reduce((n,entry)=>n+countFormulas(entry),0);
};
const expected = [4563,1,1,2,1,1,1,1,1,1,1,1,1,1,1,1,1];
const formulas = workbook.sheets.map(countFormulas);
assert.deepEqual(formulas, expected, "Formula coverage must match the independently inspected original BIO workbook");
const first = workbook.sheets[0].rows.find(r=>r.source_row===7);
assert.equal(first?.kind,"stock");
assert.equal(first?.item.no.text,"1");
assert.equal(first?.summary.balance_quantity.text,"0");
assert.equal(first?.summary.received_in.text,"36");
assert.equal(first?.summary.issued_customer.text,"36");
assert.equal(first?.summary.remaining_quantity.text,"0");
assert.equal(first?.daily.length,31);
const review = candidates(workbook);
assert.equal(review.length, 588);
assert.equal(review.filter(r => r.issue === null).length, 567);
assert.equal(review.filter(r => r.issue !== null).length, 21);
console.log(JSON.stringify({ok:true,sheets:17,period:"2026-11",formulaRecords:formulas.reduce((a,b)=>a+b,0),rows:review.length,eligible:review.filter(r=>r.issue===null).length,reviewRequired:review.filter(r=>r.issue!==null).length},null,2));
// This script is a fixture-specific smoke check for the original November workbook.
// Production recognition is structural, not based on the known row number or amounts.
const allRows = workbook.sheets.flatMap(s => s.rows);
const footers = allRows.filter(isStockTotalRow);
assert.deepEqual(footers.map(row => row.source_row), [489]);
assert.equal(review.find(row => row.key === rowIdentity(footers[0]))?.issue, "BIO_STOCK_TOTAL_ROW");
const ready = new Set(review.filter(row => row.issue === null).map(row => row.key));
const actual = calculateStockTotals(allRows.filter(row => ready.has(rowIdentity(row))));
const original = sourceStockTotals(footers[0]);
assert.equal(original.balance_quantity, "7343");
assert.equal(original.received_in, "42721");
assert.equal(original.issued_customer, "34684");
assert.equal(original.remaining_quantity, "15380");
const recovered = [279, 280, 300, 333, 336, 338, 386, 487];
for (const sourceRow of recovered) {
  const row = workbook.sheets[0].rows.find(r => r.source_row === sourceRow);
  assert.equal(row?.kind, "stock");
  assert.equal(row.item.no.text.trim(), "");
  assert.ok(row.item.name.text.trim() && row.item.unit.text.trim());
  assert.ok(ready.has(rowIdentity(row)));
}
const plan = planFirstImport(workbook, "2026-11", [...ready]);
assert.equal(plan.filter(row => row.document_type === "SNAPSHOT").length, 482);
assert.equal(plan.filter(row => row.document_type === "SO").length, 85);
assert.equal(actual.received_in, "42721");
assert.equal(actual.issued_customer, "34684");
assert.equal(compareStockTotals(actual, original), "match");
console.log(JSON.stringify({ sourceFooter: footers[0].source_row, recoveredRows: recovered, plannedStock: 482, plannedSO: 85, originalTotals: original, readyTotals: actual, comparison: "match" }, null, 2));
console.log("PASS: original workbook preview and totals checked; no DB access or writes.");
