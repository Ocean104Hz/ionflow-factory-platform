import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const base = new URL("../src/features/material-issues/", import.meta.url);
const read = name => readFileSync(new URL(`material-issue-${name}.tsx`, base), "utf8");
const result = ts.transpileModule(read("paper"), { fileName: "paper.tsx", reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
assert.deepEqual((result.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error), []);
const compiledModule = { exports: {} };
new Function("require", "module", "exports", result.outputText)(name => name === "@/src/lib/date/thai-date" ? { formatThaiDate: value => value } : require(name), compiledModule, compiledModule.exports);
const { MaterialIssuePaper } = compiledModule.exports;
function fixture(count) {
  return { id: "saved", documentNo: "MI-123", version: "1", header: { location: "Saved location", productName: "Saved product", quantity: "247.0000", issueDate: "2026-12-22", department: "Saved department" },
    signers: { requestedBy: "Requester", issuedBy: "Issuer", inspectedBy: "Inspector" },
    items: Array.from({ length: count }, (_, i) => ({ id: String(i), materialCode: `CODE-${i+100}`, materialName: `Material-${i+100}`, quantity: "1.2345", unit: "kg", isDamaged: i === 0, isAdditional: i === 1 })) };
}
const render = record => renderToStaticMarkup(createElement(MaterialIssuePaper, { record }));
test("saved headers, item values and signers are printed without mutation", () => {
  const record = fixture(11), before = structuredClone(record), html = render(record);
  for (const value of [record.documentNo, ...Object.values(record.header), ...Object.values(record.signers), ...record.items.flatMap(item => [item.materialCode, item.materialName, item.quantity, item.unit])]) assert.ok(html.includes(value), value);
  assert.equal(html.split("✓").length - 1, 2);
  assert.deepEqual(record, before);
  assert.equal((html.match(/<article/g) ?? []).length, 1);
});
test("12 rows are printed across two pages without losing or duplicating material lines", () => {
  const record = fixture(12), html = render(record);
  assert.equal((html.match(/<article/g) ?? []).length, 2);
  for (const row of record.items) assert.equal(html.split(row.materialCode).length - 1, 1);
  assert.equal((render(fixture(0)).match(/<article/g) ?? []).length, 1);
});
test("menu and report use the same fresh-record direct print path with isolated A5 styles", () => {
  assert.match(read("history"), /onPrint=\{\(\) => onPrint\(record\)\}/);
  assert.match(read("detail-modal"), /onPrint\(record\)/);
  assert.match(read("workspace"), /async function handlePrintRecord[\s\S]*?await fetchRecord\(record.id\)[\s\S]*?setPrintRecord\(latest\)/);
  assert.equal((read("workspace").match(/onPrint=\{handlePrintRecord\}/g) ?? []).length, 2);
  assert.match(read("print"), /useReactToPrint/);
  assert.match(read("print"), /size: A5 landscape/);
  assert.match(read("print"), /ignoreGlobalStyles: true/);
  assert.match(read("print"), /\.mi-print-table td \{[^}]*border: 0\.7px solid black;/);
  assert.doesNotMatch(read("print"), /\.mi-print-table[^}]*(?:dotted|dashed)/);
  assert.match(read("print"), /onPrintError:/);
  assert.doesNotMatch(read("paper"), /FR-P2-14/);
});
