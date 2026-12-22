import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const base = new URL("../src/features/wip_receiving_issuing/", import.meta.url);
const read = (name) => readFileSync(new URL(`wip_receiving_issuing_${name}.tsx`, base), "utf8");

function compile(source, filename, dependencies = {}) {
  const result = ts.transpileModule(source, {
    fileName: filename,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });

  assert.deepEqual(
    (result.diagnostics ?? []).filter(
      d => d.category === ts.DiagnosticCategory.Error
    ),
    []
  );

  const compiledModule = { exports: {} };

  new Function(
    "require",
    "module",
    "exports",
    result.outputText
  )(
    name => Object.hasOwn(dependencies, name)
      ? dependencies[name]
      : require(name),
    compiledModule,
    compiledModule.exports
  );

  return compiledModule.exports;
}

const domain = compile(readFileSync(new URL("wip_receiving_issuing_domain.ts", base), "utf8"), "domain.ts", {
  "../../lib/date/thai-date.ts": { formatThaiDate: value => value },
});
const { WipReceivingIssuingPaper } = compile(read("paper"), "paper.tsx", { "./wip_receiving_issuing_domain": domain });
function fixture(count) {
  const master_items = Array.from({ length: count }, (_, i) => ({
    id: `wip-db-${i + 100}`, stock_item_id: String(i + 100), code_new: `WIP-${i + 100}`, code_old: null,
    name: `Saved product ${i + 100}`, unit: i % 2 ? "กก." : "ลิตร", opening_date: "2026-12-01", ledger_line_no: i + 1,
  }));
  return {
    id: "saved", doc_no: "WIP-202612001", document_date: "2026-12-22", prepared_by: "Prepared name", checked_by: "Checked name",
    created_at: "", updated_at: "", master_items,
    rows: master_items.map((item, i) => ({ item_id: item.id, opening_balance: "10.25", received: "3.5", issued_for_production: "2", issued_as_product: "1", transferred_out: "0.25", remark: `remark-${i + 100}` }))
  };
}
const render = sheet => renderToStaticMarkup(createElement(WipReceivingIssuingPaper, { sheet }));
test("paper renders saved registry names, units, all quantities and signatures without mutation", () => {
  const sheet = fixture(11), before = structuredClone(sheet), html = render(sheet);
  assert.equal((html.match(/<article/g) ?? []).length, 1);
  for (const item of sheet.master_items) assert.ok(html.includes(item.name), item.name);
  for (const row of sheet.rows) assert.ok(html.includes(row.remark));
  for (const value of ["10.25", "3.5", "0.25", "10.5", "ลิตร", "กก.", "Prepared name", "Checked name", "WIP-202612001", "2026-12-22", "FR-P2-14/Rev.00"]) assert.ok(html.includes(value), value);
  assert.deepEqual(sheet, before);
});
test("12 saved products paginate into two pages without losing rows; 11 stay on one page", () => {
  const sheet = fixture(12), html = render(sheet);
  assert.equal((html.match(/<article/g) ?? []).length, 2);
  for (const row of sheet.rows) assert.equal(html.split(row.remark).length - 1, 1);
  assert.equal((render(fixture(11)).match(/<article/g) ?? []).length, 1);
  assert.equal((html.match(/<tbody>/g) ?? []).length, 2);
});
test("history and detail use direct print, A5 landscape and isolated styles", () => {
  assert.match(read("workspace"), /setPrintSheet\(\(current\) => current \?\? sheet\)/);
  assert.match(read("workspace"), /<WipReceivingIssuingPrint/);
  assert.match(read("detail"), /onPrint\(sheet\)/);
  assert.doesNotMatch(read("detail"), /WipReceivingIssuingPaper|variant=\{print/);
  assert.match(read("print"), /useReactToPrint/);
  assert.match(read("print"), /size: A5 landscape/);
  assert.match(read("print"), /ignoreGlobalStyles: true/);
});
