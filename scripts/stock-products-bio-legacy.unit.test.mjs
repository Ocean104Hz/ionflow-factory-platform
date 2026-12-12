import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { STOCK_SHEET, SO_SHEETS } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { verifyPeriod, candidates, planFirstImport } from "../src/server/stock-products-bio/import-service.ts";
import { stockHeaders, soHeaders, legacySourceCell, mapLegacyBioWorkbook } from "../src/server/stock-products-bio/excel-legacy-layout.ts";
function entry(address, cell) {
  const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address);
  return { row: Number(row), column: [...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0), cell };
}
const fixture = () => [STOCK_SHEET, ...SO_SHEETS].map(name => {
  const stock = name === STOCK_SHEET;
  const headers = Object.entries(stock ? stockHeaders : { ...soHeaders, G3: "หน่วยนับ" }).map(([address,text])=>entry(address,{text}));
  return { name, cells: [...headers, ...(stock ? [entry("A2",{text:"ณ วันที่  30 พฤศจิกายน 2569"}),entry("A7",{text:"1"}),entry("D7",{text:"สินค้า"}),entry("F7",legacySourceCell({t:"n",v:0,w:"-"})),entry("N7",legacySourceCell({t:"n",v:0,f:"SUM(F7:M7)"})),entry("IB7",{text:"3"}),entry("IC7",{text:""}),entry("A9",{text:"รวม"})] : [entry("C4",{text:"SO-1"}),entry("E4",{text:"สินค้า"}),entry("F4",{text:"0"}),entry("O4",{text:""})])] };
});
test("legacy numeric values preserve zero, precision, blanks and formula cache",()=>{
  assert.deepEqual(legacySourceCell({t:"n",v:0,w:"-",f:"A1+A2"}),{text:"0",formula:"A1+A2"});
  assert.deepEqual(legacySourceCell({t:"n",v:1.23456789,w:"1.23"}),{text:"1.23456789"});
  assert.deepEqual(legacySourceCell({t:"z"}),{text:""});
  assert.deepEqual(legacySourceCell({t:"n",f:"A1"}),{text:"",formula:"A1",error:"FORMULA_CACHE_MISSING"});
  assert.deepEqual(legacySourceCell({t:"e",v:7,w:"#DIV/0!",f:"A1/0"}),{text:"#DIV/0!",formula:"A1/0",error:"#DIV/0!"});
  assert.equal(legacySourceCell({t:"n",v:1,F:"A1:A2"}).error,"FORMULA_UNRESOLVED");
  assert.deepEqual(legacySourceCell({t:"n",v:46356,w:"30/11/26"},true),{text:"30/11/26"});
});
test("legacy workbook preserves 17 sheets, period, all 31 days, footer review, and independent SO rows",()=>{
  const wb=mapLegacyBioWorkbook("bio.xls",fixture()); verifyPeriod(wb,"2026-11");
  assert.equal(wb.sheets.length,17); const row=wb.sheets[0].rows[0];
  assert.equal(row.item.name.text,"สินค้า"); assert.equal(row.summary.balance_quantity.text,"0");
  assert.equal(row.summary.remaining_quantity.formula,"SUM(F7:M7)"); assert.equal(row.daily[30].values.damaged.text,"3");
  assert.equal(wb.sheets[0].rows[1].source_row,9); assert.equal(candidates(wb)[1].issue,"STOCK_ROW_REVIEW_REQUIRED");
  assert.equal(wb.sheets[1].rows[0].values.quantity.text,"0");
  const plan=planFirstImport(wb,"2026-11",[candidates(wb)[0].key,candidates(wb)[2].key]);
  assert.deepEqual(plan.map(r=>r.document_type),["SNAPSHOT","SO"]);
  assert.throws(()=>verifyPeriod(wb,"2026-12"));
});
test("blank formatting padding allowed but nonempty, zero and formula outside mapping refused",()=>{
  for (const cell of [{text:"outside"},{text:"0"},{text:"",formula:"A1"},{text:"",error:"EXCEL_CELL_ERROR"}]) {
    const sheets=fixture(); sheets[0].cells.push(entry("IC8",cell));
    assert.throws(()=>mapLegacyBioWorkbook("bio.xls",sheets),/SHEET_SIZE_UNSUPPORTED/);
  }
  const sheets=fixture(); sheets[0].cells.push(entry("A2001",{text:"1"}));
  assert.throws(()=>mapLegacyBioWorkbook("bio.xls",sheets),/SHEET_SIZE_UNSUPPORTED/);
});
test("strict names, headers and duplicate cells remain checked",()=>{
  assert.throws(()=>mapLegacyBioWorkbook("bio.xls",fixture().slice(1)),/SHEET_LAYOUT_MISMATCH/);
  const bad=fixture(); bad[0].cells=bad[0].cells.filter(c=>!(c.row===4&&c.column===1));
  assert.throws(()=>mapLegacyBioWorkbook("bio.xls",bad),/HEADER_MISMATCH/);
  const dup=fixture(); dup[0].cells.push(entry("A7",{text:"2"}));
  assert.throws(()=>mapLegacyBioWorkbook("bio.xls",dup),/DUPLICATE_CELL/);
});
test("legacy import routes to SheetJS only for .xls; xlsx and existing safeguards remain wired",()=>{
  const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),"utf8");
  const ui=read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const api=read("app/api/stock/products-bio/route.ts");
  const parser=read("src/server/stock-products-bio/excel-preview.ts");
  const reader=read("src/server/stock-products-bio/excel-legacy-reader.ts");
  assert.ok(ui.includes('accept=".xls,.xlsx,')); assert.ok(ui.includes("selectImportFile")); assert.ok(ui.includes("<DialogContent"));
  assert.ok(api.includes("(xls|xlsx)")); assert.ok(api.includes("assertCsrf(request)")); assert.ok(api.includes("previewFingerprint")); assert.ok(api.includes("saveFirstImport"));
  assert.ok(parser.includes("previewBioLegacyExcel(file.name, bytes)")); assert.ok(parser.includes("wb.xlsx.load(bytes)"));
  assert.ok(reader.includes('from "xlsx"')); assert.ok(reader.includes("cellFormula: true")); assert.ok(reader.includes("OLE_SIGNATURE"));
});
