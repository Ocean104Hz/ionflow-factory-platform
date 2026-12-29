import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    if (specifier.startsWith("./") && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { documentRows, excelNumber, historyFileName, historySheet } = await import("../src/components/factory/history-export.ts");
const { materialIssueExport } = await import("../src/features/material-issues/material-issue-export.ts");
const { purchaseOrderExport } = await import("../src/features/purchase-orders/po-export.ts");

test("amounts become numbers; codes, blanks and very long amounts are not altered", () => {
  assert.equal(excelNumber("12.50"), 12.5);
  assert.equal(excelNumber("1,234.5"), 1234.5);
  assert.equal(excelNumber("-3"), -3);
  assert.equal(excelNumber(""), "");
  assert.equal(excelNumber(null), "");
  assert.equal(excelNumber("0"), 0);
  assert.equal(excelNumber("1,2"), "1,2");
  assert.equal(excelNumber("=1+1"), "=1+1");
  assert.equal(excelNumber("12345678901234567890"), "12345678901234567890");
});

test("a document repeats its header on every item, and still appears without items", () => {
  assert.deepEqual(documentRows({ no: "A" }, ["x", "y"], (item, index) => ({ line: index + 1, item })), [
    { no: "A", line: 1, item: "x" }, { no: "A", line: 2, item: "y" },
  ]);
  assert.deepEqual(documentRows({ no: "A" }, [], () => ({ line: 1 })), [{ no: "A" }]);
  assert.deepEqual(historySheet([{ no: "A" }, { no: "B", line: 0 }]), { headings: ["no", "line"], values: [["A", ""], ["B", 0]] });
});

test("the file is named after the only document, or after today", () => {
  assert.equal(historyFileName("PO", "PO/2569:001"), "PO-PO_2569_001.xlsx");
  assert.match(historyFileName("PO"), /^PO-\d{4}-\d{2}-\d{2}\.xlsx$/);
});

test("real mappings give one row per item with the document number on each", () => {
  const issue = {
    id: "1", version: "1", documentNo: "MI-1",
    header: { location: "L", productName: "P", quantity: "5", issueDate: "2026-12-29", department: "D" },
    signers: { requestedBy: "a", issuedBy: "b", inspectedBy: "c" },
    items: [
      { id: "i", materialCode: "001", materialName: "M", quantity: "2.5", unit: "kg", isDamaged: true, isAdditional: false },
      { id: "j", materialCode: "002", materialName: "N", quantity: "1", unit: "kg", isDamaged: false, isAdditional: false },
    ],
  };
  const rows = materialIssueExport.exportRows(issue);
  assert.deepEqual(rows.map((row) => [row["เลขที่เอกสาร"], row["รหัสวัสดุ"], row["จำนวนเบิก"], row["ชำรุด"]]), [["MI-1", "001", 2.5, "ใช่"], ["MI-1", "002", 1, ""]]);
  assert.equal(rows[0]["วันที่"], "29/12/2569");

  const item = { material_code_snapshot: "C", material_name_snapshot: "N", ordered_qty: "3", received_qty: "0", unit: "u", unit_price: "10.50", discount_amount: "1.00", tax_amount: "0", expected_delivery_date: "", remarks: "" };
  const [line] = purchaseOrderExport.exportRows({ po_no: "PO-1", po_date: "", status: "draft", items: [item] });
  assert.equal(line["ยอดก่อนภาษี"], 30.5);
});

test("stock pages and BOM do not get the checkbox column", () => {
  const root = new URL("../src/features/", import.meta.url);
  assert.doesNotMatch(readFileSync(new URL("bom/bom-list.tsx", root), "utf8"), /selection=\{\{/);
  const stock = readdirSync(root).filter((name) => name.startsWith("stock_"));
  assert.ok(stock.length > 0);
  for (const folder of stock)
    for (const file of readdirSync(new URL(`${folder}/`, root)).filter((name) => name.endsWith(".tsx")))
      assert.doesNotMatch(readFileSync(new URL(`${folder}/${file}`, root), "utf8"), /selection=\{\{|useHistorySelection/, file);
});
