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
const units = compile(read("order-unit.ts"));
const { ProductionOrderPaper } = compile(read("production-order-paper.tsx"), { "@/src/lib/date/thai-date": dates, "./order-unit": units });
const material = (code, name, quantity, unit = "กิโลกรัม") => ({ materialId: `id-${code || name}`, code, name, quantity, unit, remarks: "" });
// The filled-in FR-P2-34 sheet supplied by the factory.
const reference = [material("1403", "0-40-54", 0.792), material("1401", "12-60-0", 0.154), material("1201", "46-0-0", 0.121), material("4102", "สีม่วง", 0.00006), material("", "น้ำ", 0.693, "ลิตร")];
const fixture = (ingredients = reference, line = { plannedQuantity: 1, plannedUnit: "ลิตร" }) => ({ id: "order-1", documentNumber: "PRD-6710007", date: "2024-10-02", location: "Plant", amount: "1", note: "NOTE", sheet: { lines: [{ formulaName: "เคมี 4-24-24 (สีม่วง)", productName: "PRODUCT", ingredients, packaging: [], ...line }] }, rows: [], signers: { preparedBy: "SIGN-1", qaOfficer: "", productionOfficer: "", manager: "" } });
const render = (order) => renderToStaticMarkup(React.createElement(ProductionOrderPaper, { order }));
const cells = (html) => [...html.matchAll(/<tr>(.*?)<\/tr>/gs)].map(([, tr]) => [...tr.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map((match) => match[1]));

test("print matches every field and value of the factory FR-P2-34 form", () => {
  const order = fixture();
  const before = structuredClone(order);
  const html = render(order);
  for (const value of ["ใบสั่งผลิต / เบิกวัตถุดิบ", "เลขที่ PRD-6710007", "สูตร", "เคมี 4-24-24 (สีม่วง)", "วันที่ผลิต", ">2/10/67<", "ปริมาณการผลิต", ">1.0<", ">ลิตร<", "ผู้สั่งผลิต", "SIGN-1", "FR-P2-34/Rev.00"]) assert.ok(html.includes(value), value);
  assert.deepEqual(cells(html), [
    ["รหัส", "วัตถุดิบ", "อัตรา", "ปริมาณที่ใช้", "หน่วย"],
    ["1403", "0-40-54", "79.2%", "0.792", "กิโลกรัม"],
    ["1401", "12-60-0", "15.4%", "0.154", "กิโลกรัม"],
    ["1201", "46-0-0", "12.1%", "0.121", "กิโลกรัม"],
    ["4102", "สีม่วง", "0.0%", "0.00006", "กิโลกรัม"],
    ["", "น้ำ", "69.3%", "0.693", "ลิตร"],
  ]);
  assert.deepEqual(order, before);
});

test("rates come straight from the usage; only tonne orders are divided by their output", () => {
  const rates = (rows, ...output) => units.materialRates(rows.map(([quantity, unit]) => ({ quantity, unit })), ...output).map(units.formatRate).join();
  assert.equal(rates([[0.254, "กิโลกรัม"], [754, "กรัม"], [0.21, "ลิตร"], [3, "ขวด"], [0, "กิโลกรัม"]], 1000, "ซอง"), "25.4%,75.4%,21.0%,—,—");
  assert.equal(rates([[0.508, "กิโลกรัม"], [1.508, "กิโลกรัม"]], 2, "ลิตร"), "50.8%,150.8%");
  assert.equal(rates([[30, "ตัน"]], 75, "ตัน"), "40.0%");
});

test("print names the unit only when the typed amount is a real output", () => {
  assert.match(render(fixture(reference, { plannedQuantity: 1 })), />ตัน</);
  const sachets = render(fixture(reference, { plannedQuantity: 1000, plannedUnit: "ซอง" }));
  assert.match(sachets, />1\.0<\/strong><div>เท่าของสูตร</); assert.doesNotMatch(sachets, /ซอง/);
});

test("long formulas paginate without losing or repeating a material; only the last page is signed", () => {
  const html = render(fixture(Array.from({ length: 25 }, (_, index) => material(`C${index}-END`, `N${index}`, 1))));
  assert.equal((html.match(/class="prd-print-page"/g) ?? []).length, 2);
  for (let index = 0; index < 25; index++) assert.equal(html.split(`>C${index}-END<`).length - 1, 1);
  assert.equal(html.split("SIGN-1").length - 1, 1);
  assert.ok(html.includes("หน้า 2/2"));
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
