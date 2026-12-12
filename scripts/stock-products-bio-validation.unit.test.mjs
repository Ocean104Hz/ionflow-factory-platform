import assert from "node:assert/strict";
import test from "node:test";
import { STOCK_SHEET, SO_SHEETS, mapStockRow, mapSoRow, rowIdentity, stockGroup } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { newDraftRow, validDraftRow, putDraftRow } from "../src/features/stock_products_bio/stock_products_bio_draft.ts";
import { rowIssue, planFirstImport, saveFirstImport } from "../src/server/stock-products-bio/import-service.ts";
import { draftRevision, saveBioDraft } from "../src/server/stock-products-bio/draft-service.ts";
import { calculateStockTotals, compareStockTotals, sourceStockTotals } from "../src/features/stock_products_bio/stock_products_bio_totals.ts";
const period = "2026-11";
const stock = (n, no = "", name = "Product", unit = "pack", qty = "0") => mapStockRow(n, c => ({ text: c === 1 ? no : c === 4 ? name : c === 5 ? unit : c === 7 || c === 9 ? qty : "" }));
const footer = (n, qty) => mapStockRow(n, c => c >= 6 && c <= 16 ? { text: c === 7 || c === 9 ? qty : "0", formula: `SUM(F7:F${n-1})` } : { text: "" });
const book = rows => ({ fileName: "BIO.xls", sheets: [{ name: STOCK_SHEET, headers: [[], [{ text: "\u0e13 \u0e27\u0e31\u0e19\u0e17\u0e35\u0e48 30 \u0e1e\u0e24\u0e28\u0e08\u0e34\u0e01\u0e32\u0e22\u0e19 2569" }]], rows }, ...SO_SHEETS.map(name => ({ name, headers: [], rows: [] }))] });
test("unnumbered Excel items with name and unit keep source identity and blank BU/code/no", () => {
  const row = stock(279, "", "Product", "pack", "25");
  const another = stock(280, "", "Product", "pack", "25");
  assert.equal(rowIssue(row), null);
  assert.equal(validDraftRow(row), true);
  const plan = planFirstImport(book([row, another]), period, [rowIdentity(row), rowIdentity(another)]);
  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map(x => x.source_cell_range), ["A279:IB279", "A280:IB280"]);
  assert.deepEqual(plan[0].source_data, row);
  for (const k of ["no", "group", "code"]) assert.equal(plan[0].source_data.item[k].text, "");
});
test("missing name/unit and nonnumeric nonblank sequence remain rejected; numbered rules unchanged", () => {
  for (const row of [stock(7,"","","pack"), stock(8,"","Product"," "), stock(9,"TOTAL"), stock(10,"1.5")]) {
    assert.equal(rowIssue(row), "STOCK_ROW_REVIEW_REQUIRED");
    assert.equal(validDraftRow(row), false);
  }
  assert.equal(rowIssue(stock(11,"1","Product","")), null);
  assert.equal(validDraftRow(stock(11,"1","Product","")), true);
});
test("manual items still require numeric sequence even when unit and name are present", () => {
  const row = newDraftRow(STOCK_SHEET, []);
  row.item.name.text = "Manual"; row.item.unit.text = "pack"; row.item.no = { text: "" };
  assert.equal(validDraftRow(row), false);
  assert.throws(() => putDraftRow([], row), /BIO_INVALID_DRAFT_ROW/);
  row.item.no.text = "1";
  assert.equal(validDraftRow(row), true);
});
test("footer, note, SO footer and invalid formula still refuse import", async () => {
  const total = footer(489,"2274");
  const error = stock(279); error.summary.received_in = { text: "", formula: "T279", error: "FORMULA_CACHE_MISSING" };
  const note = stock(493,"","Signature", "");
  const so = mapSoRow("KA",4,c=>({text:c===5?"Total":""}));
  assert.equal(rowIssue(total), "BIO_STOCK_TOTAL_ROW");
  assert.equal(rowIssue(error), "SOURCE_CELL_REVIEW_REQUIRED");
  assert.equal(rowIssue(note), "STOCK_ROW_REVIEW_REQUIRED");
  assert.equal(rowIssue(so), "SO_ROW_REVIEW_REQUIRED");
  assert.equal(validDraftRow(error), false);
  let calls = 0;
  for (const row of [total, error, note]) await assert.rejects(saveFirstImport({query:async()=>{calls++;return[];}},book([row]),period,[rowIdentity(row)]));
  assert.equal(calls,0);
});
test("eight unnumbered item fixture reconciles 2274 without summing footer twice", () => {
  const recovered = [25,25,24,1000,1000,200,0,0].map((q,i)=>stock(279+i,"","Product","pack",String(q)));
  const total = footer(489,"2274");
  const rows = [...recovered,total];
  const accepted = rows.filter(row=>rowIssue(row)===null);
  assert.equal(accepted.length,8);
  assert.equal(compareStockTotals(calculateStockTotals(accepted),sourceStockTotals(total)),"match");
  assert.equal(calculateStockTotals(rows).received_in,"2274");
});
test("stored unnumbered row can be updated; forged imported row remains blocked", async () => {
  const row=stock(279);
  const stored=[{id:"1",document_type:"SNAPSHOT",document_date:`${period}-01`,source_group_code:stockGroup(period),source_sheet_name:STOCK_SHEET,source_data:row,note:null}];
  const actor="actor";const revision=draftRevision(stored,period,actor);
  const edited=structuredClone(row);edited.item.name.text="Edited";
  const calls=[];const db={async query(sql,values=[]){calls.push({sql,values});if(sql.includes("current_database"))return[{valid:true}];if(sql.includes("UPDATE"))return[{id:"1"}];return[];}};
  const read=async()=>stored;
  assert.deepEqual(await saveBioDraft(db,{period,revision,changes:{upsert:[edited],remove:[]}},actor,read),{saved:1,cancelled:0});
  assert.equal(JSON.parse(calls[3].values[6]).item.no.text,"");
  calls.length=0;
  await assert.rejects(saveBioDraft(db,{period,revision,changes:{upsert:[stock(280)],remove:[]}},actor,read),/BIO_INVALID_DRAFT/);
  assert.equal(calls.length,3);
});

test("new manual stock rows get the next sequence number automatically", () => {
  assert.equal(newDraftRow(STOCK_SHEET, []).item.no.text, "1");
  assert.equal(newDraftRow(STOCK_SHEET, [stock(7, "57", "Product", "pcs")]).item.no.text, "58");
});
