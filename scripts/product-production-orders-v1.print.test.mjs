import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const requireLocal = createRequire(import.meta.url);
const feature = new URL("../src/features/product-production-orders-v1/", import.meta.url);
const read = (name) => readFileSync(new URL(name, feature), "utf8");
function compile(source, dependencies = {}) {
  const result = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true });
  assert.equal(result.diagnostics?.filter((entry) => entry.category === ts.DiagnosticCategory.Error).length ?? 0, 0);
  const compiledModule = { exports: {} };
  new Function("require", "module", "exports", result.outputText)((id) => Object.hasOwn(dependencies, id) ? dependencies[id] : requireLocal(id), compiledModule, compiledModule.exports);
  return compiledModule.exports;
}
const dates = compile(readFileSync(new URL("../src/lib/date/thai-date.ts", import.meta.url), "utf8"));
const { ProductionOrderPaper } = compile(read("production-order-paper.tsx"), { "@/src/lib/date/thai-date": dates });
const row = (id) => ({ id, date: "2026-12-22", lineT1Qty: "1.25", lineT1Lot: `LOT-T1-${id}-END`, lineT2Qty: "2.5", lineT2Lot: `LOT-T2-${id}-END`, lineT4Qty: "3", lineT4Lot: `LOT-T4-${id}-END`, shift: "SHIFT-A", producer: "PRODUCER-A" });
const fixture = (count) => ({ id: "order-1", documentNumber: "PRD-2612031", date: "2026-12-22", location: "Plant", amount: "5.00", note: "NOTE-SAVED", sheet: { lines: [{ formulaName: "FORMULA-SAVED", productName: "PRODUCT-SAVED" }] }, rows: Array.from({ length: count }, (_, index) => row(String(index))), signers: { preparedBy: "SIGN-1", qaOfficer: "SIGN-2", productionOfficer: "SIGN-3", manager: "SIGN-4" } });
const render = (order) => renderToStaticMarkup(React.createElement(ProductionOrderPaper, { order }));

test("saved order renders original template fields, totals and 30 body rows", () => {
  const order = fixture(2);
  const before = structuredClone(order);
  const html = render(order);
  for (const value of ["PRD-2612031", "FORMULA-SAVED", "5.00", "22/12/2569", "22 ธันวาคม 2569", "LOT-T1-0-END", "LOT-T2-0-END", "LOT-T4-0-END", "SHIFT-A", "PRODUCER-A", "NOTE-SAVED", "SIGN-1", "SIGN-2", "SIGN-3", "SIGN-4", "FR-PI-30/Rev.30"]) assert.ok(html.includes(value), value);
  assert.match(html, /<tfoot><tr><td>รวม<\/td><td>2\.5<\/td><td>ตัน<\/td><td>5<\/td><td>ตัน<\/td><td>6<\/td>/);
  assert.equal((html.match(/<tbody>(.*?)<\/tbody>/s)[1].match(/<tr>/g) ?? []).length, 30);
  assert.deepEqual(order, before);
});

test("31 rows paginate without losing or duplicating lots; final page has grand totals", () => {
  const html = render(fixture(31));
  assert.equal((html.match(/class="prd-print-page"/g) ?? []).length, 2);
  for (let index = 0; index < 31; index++) for (const line of [1, 2, 4]) assert.equal(html.split(`LOT-T${line}-${index}-END`).length - 1, 1);
  assert.ok(html.includes("รวมทั้งหมด T1: 38.75 ตัน / T2: 77.5 ตัน / T4: 93 ตัน"));
  assert.equal(html.split("NOTE-SAVED").length - 1, 1);
});

test("empty document prints blank rows and zero totals", () => {
  const html = render(fixture(0));
  assert.match(html, /<tfoot><tr><td>รวม<\/td><td>0<\/td><td>ตัน<\/td><td>0<\/td><td>ตัน<\/td><td>0<\/td>/);
  assert.equal((html.match(/<tbody>(.*?)<\/tbody>/s)[1].match(/<tr>/g) ?? []).length, 30);
});

test("direct print uses isolated A4 layout and no legacy preview iframe", () => {
  const workspace = read("workspace.tsx");
  const print = read("production-order-print.tsx");
  assert.match(workspace, /onPrint=\{\(\) => printOrder\(order\)\}/);
  assert.match(workspace, /onClick=\{\(\) => printOrder\(view\)\}/);
  assert.match(workspace, /<ProductionOrderPrint order=\{printRecord\}/);
  assert.doesNotMatch(workspace, /printPreview|printFrame|createElement\("iframe"\)/);
  assert.match(print, /useReactToPrint\(/);
  assert.match(print, /size: A4 portrait/);
  assert.match(print, /ignoreGlobalStyles: true/);
  assert.match(print, /onAfterPrint: \(\) => finish\(\)/);
  assert.match(print, /onPrintError: \(\) => finish\(/);
});
