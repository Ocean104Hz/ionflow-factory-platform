import assert from "node:assert/strict";
import { test } from "node:test";
import { documentPeriod, formatDocumentNumber, parseNumberFormat, normalizeNumberPrefix, normalizeWarehouseCode, warehouseNumberSegment, matchesReservedNumber, selectNextNumber, validDocumentDate, resolveNumberDate, canApplyNumberDate, documentNumberTypes, purchasingNumberKind, numberMatchesDraft, purchasingReservationDocumentId } from "../src/lib/document-number/contract.ts";
const date="2026-12-03";
test("separate document sequences can both start at 001",()=>{
  assert.deepEqual(selectNextNumber("INB-",date,0,[],[]),{documentNo:"INB-2612001",sequence:1});
  assert.deepEqual(selectNextNumber("PRD-",date,0,[],[]),{documentNo:"PRD-2612001",sequence:1});
});
test("calendar month is Gregorian, based on document date",()=>{
  assert.equal(documentPeriod(date),"202612");assert.equal(formatDocumentNumber("NC-","2027-01-01",1),"NC-2701001");
  assert.equal(validDocumentDate("2026-02-29"),false);assert.equal(validDocumentDate("2024-02-29"),true);
});
test("existing and deleted documents keep their number; legacy prefix stays intact",()=>{
  assert.equal(selectNextNumber("NC-",date,0,[" nc-2612005 ","NC-0001"],[]).documentNo,"NC-2612006");
  assert.equal(selectNextNumber("NC-",date,6,["NC-2612002"],[2,3]).documentNo,"NC-2612003");
});
test("expired reservations can be reused, but never an occupied number",()=>{
  assert.equal(selectNextNumber("NC-",date,8,["NC-2612001","NC-2612003"],[1,2,3]).sequence,2);
  assert.equal(selectNextNumber("NC-",date,8,["NC-2612002"],[2]).sequence,9);
});
test("prefix changes do not reset the counter; other reservations block collisions",()=>{
  assert.equal(selectNextNumber("NCR-",date,8,[],[],["NCR-2612009"]).sequence,10);
  assert.equal(normalizeNumberPrefix(" nc- "),"NC-");assert.equal(normalizeNumberPrefix("NC';"),null);
  assert.throws(()=>formatDocumentNumber("NC-",date,0));assert.throws(()=>selectNextNumber("NC-",date,999999999,[],[]));
});

test("year and sequence settings affect actual numbers, without resetting the counter",()=>{
  const format={yearFormat:"YYYY",sequenceDigits:4};
  assert.equal(formatDocumentNumber("NC-",date,1,format),"NC-2026120001");
  assert.equal(selectNextNumber("NC-",date,8,[],[],[],format).documentNo,"NC-2026120009");
  assert.equal(selectNextNumber("NC-",date,8,[],[],["NC-2026120009"],format).sequence,10);
  assert.equal(formatDocumentNumber("NC-",date,1),"NC-2612001");
});
test("only supported year and sequence settings are accepted",()=>{
  assert.deepEqual(parseNumberFormat("YYYY","5"),{yearFormat:"YYYY",sequenceDigits:5});
  assert.equal(parseNumberFormat("BE",3),null);
  assert.equal(parseNumberFormat("YY",2),null);
  assert.equal(parseNumberFormat("YY",null),null);
});

test("warehouse code is included only when explicitly supplied and shares the document monthly counter",()=>{
  const format={yearFormat:"YYYY",sequenceDigits:3,warehouseCode:"RM01"};
  assert.equal(formatDocumentNumber("NC-",date,1,format),"NC-RM01202612001");
  assert.equal(formatDocumentNumber("NC-",date,1),"NC-2612001");
  assert.equal(selectNextNumber("NC-",date,8,[],[],[],format).sequence,9);
  assert.equal(selectNextNumber("NC-",date,9,[],[],[],{...format,warehouseCode:"FG01"}).sequence,10);
  assert.equal(normalizeWarehouseCode(" rm01 "),"RM01");
  assert.equal(normalizeWarehouseCode("RM/01"),null);
  assert.throws(()=>formatDocumentNumber("NC-",date,1,{...format,warehouseCode:"RM/01"}));
});


test("master warehouse code uses iCON last segment while the monthly counter remains shared",()=>{
  const format={yearFormat:"YY",sequenceDigits:3,warehouseCode:"W2-FF"};
  assert.equal(warehouseNumberSegment("W2-FF"),"FF");
  assert.equal(warehouseNumberSegment("P2-F2"),"F2");
  assert.equal(warehouseNumberSegment("WC"),"WC");
  assert.equal(formatDocumentNumber("NC-",date,1,format),"NC-FF2612001");
  assert.equal(selectNextNumber("NC-",date,1,["NC-FF2612001"],[],[],{...format,warehouseCode:"C2-FF"}).documentNo,"NC-FF2612002");
  assert.throws(()=>warehouseNumberSegment("---"));
});
test("previous V3 reservations keep their exact full warehouse number",()=>{
  const format={yearFormat:"YY",sequenceDigits:3,warehouseCode:"W2-FF"};
  assert.equal(matchesReservedNumber("NC-W2-FF2612001","NC-",date,1,format),true);
  assert.equal(matchesReservedNumber("NC-FF2612001","NC-",date,1,format),true);
  assert.equal(matchesReservedNumber("NC-FF2612002","NC-",date,1,format),false);
  assert.equal(matchesReservedNumber("NC-W1-IT2612001","NC-",date,1,format),false);
  assert.equal(matchesReservedNumber("NC----2612001","NC-",date,1,{...format,warehouseCode:"---"}),true);
});


test("empty date defaults to Bangkok Gregorian day including UTC month and year boundaries",()=>{
  assert.equal(resolveNumberDate("",new Date("2026-12-31T16:59:59Z")),"2026-12-31");
  assert.equal(resolveNumberDate("",new Date("2026-12-31T17:00:00Z")),"2027-01-01");
  assert.equal(resolveNumberDate("",new Date("2026-11-30T17:00:00Z")),"2026-12-01");
});
test("explicit document date stays unchanged and invalid input is not silently replaced",()=>{
  const now=new Date("2026-12-03T10:00:00Z");
  assert.equal(resolveNumberDate("2026-11-15",now),"2026-11-15");
  assert.equal(resolveNumberDate("2026-02-30",now),"2026-02-30");
  assert.equal(validDocumentDate(resolveNumberDate("2026-02-30",now)),false);
});
test("a reservation fills an empty document date but cannot replace an explicit different date",()=>{
  assert.equal(canApplyNumberDate("","2026-12-03"),true);
  assert.equal(canApplyNumberDate("2026-12-03","2026-12-03"),true);
  assert.equal(canApplyNumberDate("2026-11-15","2026-12-03"),false);
  assert.equal(canApplyNumberDate("","2026-02-30"),false);
  assert.equal(canApplyNumberDate("",""),false);
  assert.equal(canApplyNumberDate("2026-02-30","2026-02-30"),false);
});

test("PR and PO use distinct authorized module keys and purchasing table kinds",()=>{
  assert.deepEqual(documentNumberTypes,["nc_reports","pr","purchase_orders","qc_raw_material","sample_submission_log","qc_product_weight_check","wip_receiving_issuing","material_issues","product_production_orders_v1","production_reports","sample_submissions","qc_organic_fertilizer","raw_material_receiving","production_receipts_v1","material_requisitions","fertilizer_powder_mixing","production_quality","packaging_report","packing_summary","finished_goods_orders","finished_goods_movements","material_receiving_inspection","organic_extraction_material_ledger","effervescent_material_ledger","lab_sample_receiving"]);
  assert.equal(purchasingNumberKind("pr"),"pr");assert.equal(purchasingNumberKind("purchase_orders"),"po");assert.equal(purchasingNumberKind("nc_reports"),null);
  assert.equal(selectNextNumber("PR-",date,2,["PR-2026120005"],[],[],{yearFormat:"YYYY",sequenceDigits:4}).documentNo,"PR-2026120006");
  assert.equal(selectNextNumber("PO-",date,0,[],[]).documentNo,"PO-2612001");
});
test("purchase reservations reject a stale date, number, warehouse or expiry",()=>{
  const r={id:"id",documentNo:"PR-FF2612001",documentDate:date,warehouseCode:"W2-FF",expiresAt:"2026-12-03T00:10:00Z"};
  const now=Date.parse("2026-12-03T00:00:00Z");
  assert.equal(numberMatchesDraft(r,r.documentNo,date,"W2-FF",now),true);
  assert.equal(numberMatchesDraft(r,r.documentNo,date,"C2-FF",now),false);
  assert.equal(numberMatchesDraft(r,r.documentNo,"2026-12-04","W2-FF",now),false);
  assert.equal(numberMatchesDraft(r,"PR-OTHER",date,"W2-FF",now),false);
  assert.equal(numberMatchesDraft(r,r.documentNo,date,"W2-FF",Date.parse(r.expiresAt)),false);
  assert.equal(numberMatchesDraft({...r,warehouseCode:""},r.documentNo,date,"WC",now),true);
  assert.equal(numberMatchesDraft(null,r.documentNo,date,"W2-FF",now),false);
});
test("PR text identifier preserves the underlying reservation document UUID",()=>{
  const uuid="01234567-89ab-4cde-8fab-0123456789ab";
  assert.equal(purchasingReservationDocumentId("pr",`pr-${uuid}`),uuid);
  assert.equal(purchasingReservationDocumentId("purchase_orders",uuid),uuid);
  assert.throws(()=>purchasingReservationDocumentId("pr",uuid));
  assert.throws(()=>purchasingReservationDocumentId("purchase_orders",`pr-${uuid}`));
});

test("QC raw material keeps its own numbering and never reuses archived numbers",()=>{
  assert.equal(purchasingNumberKind("qc_raw_material"),null);
  const format={yearFormat:"YYYY",sequenceDigits:3,warehouseCode:"C2-FF"};
  assert.equal(selectNextNumber("QA-",date,0,[],[],[],format).documentNo,"QA-FF202612001");
  assert.equal(selectNextNumber("QA-",date,0,["QA-FF202612001"],[],[],format).documentNo,"QA-FF202612002");
});
