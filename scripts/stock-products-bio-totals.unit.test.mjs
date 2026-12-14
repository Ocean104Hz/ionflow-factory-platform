import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { STOCK_SHEET, SO_SHEETS, mapStockRow, mapSoRow, rowIdentity } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { calculateStockTotals, compareStockTotals, formatStockTotal, isStockTotalRow, sourceStockTotals } from "../src/features/stock_products_bio/stock_products_bio_totals.ts";
import { candidates, planFirstImport, saveFirstImport } from "../src/server/stock-products-bio/import-service.ts";
import { visibleRows, selectablePreviewRows } from "../src/features/stock_products_bio/stock_products_bio_client.ts";
import { newDraftRow, putDraftRow } from "../src/features/stock_products_bio/stock_products_bio_draft.ts";

const stock = (n, v = "0") => mapStockRow(n, column => ({ text: column === 1 ? String(n) : column === 4 ? "Item" : column === 6 ? v : "" }));
const footer = n => mapStockRow(n, column => column >= 6 && column <= 16 ? { text: column === 6 ? "7343" : "0", formula: `SUM(F7:F${n - 1})` } : { text: "" });
const so = mapSoRow("KA", 4, column => ({ text: column === 3 ? "SO1" : column === 5 ? "Item" : column === 6 ? "99999" : "" }));
const workbook = rows => ({ fileName: "BIO.xls", sheets: [{ name: STOCK_SHEET, headers: [[], [{ text: "ณ วันที่ 30 พฤศจิกายน 2569" }]], rows }, ...SO_SHEETS.map(name => ({ name, headers: [], rows: [] }))] });

test("recognize a formula footer without hardcoding row 489; incomplete named product remains for review", () => {
  for (const n of [10, 489, 800]) assert.equal(isStockTotalRow(footer(n)), true);
  const incomplete = footer(489); incomplete.item.name.text = "Real item without number";
  assert.equal(isStockTotalRow(incomplete), false);
  assert.equal(isStockTotalRow({ ...footer(2001), origin: "manual" }), false);
  assert.equal(isStockTotalRow(so), false);
  assert.equal(isStockTotalRow(stock(489)), false);
  assert.equal(candidates(workbook([incomplete]))[0].issue, "STOCK_ROW_REVIEW_REQUIRED");
});
test("footer cannot be imported even by direct confirmation; no SQL issued", async () => {
  const total = footer(489); const book = workbook([stock(7), total]);
  assert.equal(candidates(book)[1].issue, "BIO_STOCK_TOTAL_ROW");
  assert.throws(() => planFirstImport(book, "2026-11", [rowIdentity(total)]), /BIO_STOCK_TOTAL_ROW/);
  let queries = 0;
  await assert.rejects(saveFirstImport({ query: async () => { queries++; return []; } }, book, "2026-11", [rowIdentity(total)]), /BIO_STOCK_TOTAL_ROW/);
  assert.equal(queries, 0);
});
test("stock totals use complete data, exclude source footer and SO, and do not recalculate row balance", () => {
  const rows = Array.from({ length: 101 }, (_, i) => stock(i + 7, "1"));
  rows[100].summary.remaining_quantity = { text: "15", formula: "F107+G107" };
  const totals = calculateStockTotals([...rows, footer(489), so]);
  assert.equal(totals.balance_quantity, "101"); assert.equal(totals.remaining_quantity, "15");
  assert.equal(calculateStockTotals(rows.slice(0, 50)).balance_quantity, "50");
  assert.equal(rows[100].summary.remaining_quantity.formula, "F107+G107");
});
test("exact decimal sums, negative, zero, blanks, grouped thousands and exponent are preserved", () => {
  const totals = calculateStockTotals([stock(7, "0.1"), stock(8, "0.2"), stock(9, "1,000.30"), stock(10, "-0.6"), stock(11, "0"), stock(12, ""), stock(13, "1e-7")]);
  assert.equal(totals.balance_quantity, "1000.0000001");
  assert.equal(formatStockTotal(totals.balance_quantity), "1,000.0000001");
  assert.equal(calculateStockTotals([stock(7, "9007199254740993"), stock(8, "1")]).balance_quantity, "9007199254740994");
});
test("invalid numeric text and unresolved formula are not silently treated as zero", () => {
  for (const text of ["abc", "1,2", "1e9999", "NaN", "Infinity", "-"]) assert.equal(calculateStockTotals([stock(7, text)]).balance_quantity, null);
  const row = stock(7); row.summary.balance_quantity = { text: "", formula: "F6", error: "FORMULA_CACHE_MISSING" };
  assert.equal(calculateStockTotals([row]).balance_quantity, null);
  assert.equal(compareStockTotals(calculateStockTotals([row]), sourceStockTotals(footer(489))), "unverified");
  assert.equal(formatStockTotal(null), "ตรวจสอบ");
});
test("draft additions, edits, removal, and discard change computed totals without altering baseline", () => {
  const original = [stock(7, "7"), stock(8, "3")];
  const fresh = newDraftRow(STOCK_SHEET, original); fresh.item.no.text = "3"; fresh.item.name.text = "New"; fresh.summary.balance_quantity.text = "5";
  const edited = { ...original[0], summary: { ...original[0].summary, balance_quantity: { text: "20" } } };
  const draft = putDraftRow(putDraftRow(original, fresh), edited).filter(row => rowIdentity(row) !== rowIdentity(original[1]));
  assert.equal(calculateStockTotals(original).balance_quantity, "10");
  assert.equal(calculateStockTotals(draft).balance_quantity, "25");
  assert.equal(compareStockTotals(calculateStockTotals([stock(7, "7343.00")]), sourceStockTotals(footer(489))), "match");
  assert.equal(compareStockTotals(calculateStockTotals(draft), sourceStockTotals(footer(489))), "different");
});
test("shared TableFooter wired to filtered draft before pagination; preview retains full reconciliation", () => {
  const ui = readFileSync(new URL("../src/features/stock_products_bio/stock_products_bio_preview.tsx", import.meta.url), "utf8");
  assert.match(ui, /import \{ Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow \} from "@\/src\/components\/ui\/table"/);
  assert.match(ui, /<TableFooter>/);
  assert.match(ui, /calculateStockTotals\(rows\.filter/);
  assert.match(ui, /<BioTable totals=\{totalLines\} rows=\{pageRows\}/);
  assert.match(ui, /sourceRows\.filter\(row => !isStockTotalRow\(row\)\)/);
  assert.match(ui, /sourceStockTotals\(row\)/);
  assert.match(ui, /compareStockTotals\(chosenTotals/);
  assert.match(ui, /const filteredTotals = useMemo\(\(\) => calculateStockTotals\(filtered\), \[filtered\]\)/);
  assert.match(ui, /label: hasFilters \? "รวมตามตัวกรอง" : "รวมทั้งหมด", totals: filteredTotals/);
  assert.match(ui, /hasFilters \? \[\{ label: "รวมตามตัวกรอง \(ทุกหน้า\)", totals: filteredTotals/);
  assert.match(ui, /compareStockTotals\(readyTotals, excelTotals\[0\]\.totals\)/);
  assert.match(ui, /compareStockTotals\(chosenTotals, excelTotals\[0\]\.totals\)/);
  assert.doesNotMatch(ui, /calculateStockTotals\(pageRows/);
  assert.doesNotMatch(ui, /ไม่เปลี่ยนตาม BU หรือคำค้นหา/);
});

test("BU and search totals cover every matching row, not just the current page; clearing restores full total", () => {
  const rows = Array.from({ length: 120 }, (_, i) => {
    const row = stock(i + 7, "1");
    row.item.group.text = i < 101 ? "KA" : "TY";
    row.item.name.text = i < 60 || i >= 101 ? "Alpha" : "Beta";
    return row;
  });
  const source = [...rows, footer(489), so];
  const tableRows = source.filter(row => !isStockTotalRow(row));
  const forFilters = (bu, search) => calculateStockTotals(visibleRows(tableRows, STOCK_SHEET, search, bu)).balance_quantity;
  assert.equal(forFilters("", ""), "120");
  assert.equal(forFilters("KA", ""), "101");
  assert.equal(forFilters("TY", ""), "19");
  assert.equal(forFilters("", "Alpha"), "79");
  assert.equal(forFilters("KA", "Alpha"), "60");
  assert.equal(forFilters("KA", "Beta"), "41");
  assert.equal(forFilters("TY", "Beta"), "0");
  assert.equal(forFilters("", "unknown"), "0");
  const matches = visibleRows(tableRows, STOCK_SHEET, "Alpha", "KA");
  assert.equal(matches.slice(0, 50).length, 50);
  assert.equal(matches.slice(50, 100).length, 10);
  assert.equal(calculateStockTotals(matches).balance_quantity, "60");
  assert.equal(forFilters("", ""), "120");
});
test("filtered draft edits and BU changes affect totals without mutating the saved report", () => {
  const a = stock(7, "7"); a.item.group.text = "KA";
  const b = stock(8, "3"); b.item.group.text = "TY";
  const original = [a, b];
  const edited = { ...a, summary: { ...a.summary, balance_quantity: { text: "20" } } };
  const moved = { ...b, item: { ...b.item, group: { text: "KA" } } };
  const draft = putDraftRow(putDraftRow(original, edited), moved);
  assert.equal(calculateStockTotals(visibleRows(original, STOCK_SHEET, "", "KA")).balance_quantity, "7");
  assert.equal(calculateStockTotals(visibleRows(draft, STOCK_SHEET, "", "KA")).balance_quantity, "23");
  assert.equal(calculateStockTotals(visibleRows(draft.filter(r => rowIdentity(r) !== rowIdentity(a)), STOCK_SHEET, "", "KA")).balance_quantity, "3");
});
test("preview filtered subtotal excludes ineligible rows while full and selected totals retain their original scope", () => {
  const a = stock(7, "7"); a.item.group.text = "KA";
  const b = stock(8, "3"); b.item.group.text = "TY";
  const invalid = stock(9, "100"); invalid.item.group.text = "KA";
  const source = [a, b, invalid, footer(489), so];
  const issues = new Map([[rowIdentity(a), null], [rowIdentity(b), null], [rowIdentity(invalid), "STOCK_ROW_REVIEW_REQUIRED"], [rowIdentity(footer(489)), "BIO_STOCK_TOTAL_ROW"], [rowIdentity(so), null]]);
  const ready = selectablePreviewRows(source, issues);
  const selected = new Set([rowIdentity(a), rowIdentity(b)]);
  assert.equal(calculateStockTotals(visibleRows(ready, STOCK_SHEET, "", "KA")).balance_quantity, "7");
  assert.equal(calculateStockTotals(ready).balance_quantity, "10");
  assert.equal(calculateStockTotals(ready.filter(row => selected.has(rowIdentity(row)))).balance_quantity, "10");
  assert.equal(sourceStockTotals(source[3]).balance_quantity, "7343");
});
