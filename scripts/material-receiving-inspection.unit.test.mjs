import assert from "node:assert/strict";
import { test } from "node:test";
import { blankInspection, INSPECTION_GROUPS, inspectionQuantity, summarizeInspection, summarizeDocument, validateInspection, saveInspection } from "../src/features/material-receiving-inspection/material-receiving-inspection-domain.ts";

function example() {
  const draft = blankInspection("2026-12-02");
  Object.assign(draft, { doc_no: "PO-TEST", supplier: "supplier", quantity: "30", inspector: "inspector" });
  draft.groups.carton.spec = "spec";
  draft.groups.carton.rows[0].measurements.width = "12.5";
  draft.groups.carton.rows[0].result = "pass";
  return draft;
}
test("paper form has three distinct groups, exact measurement order, and 15 independent rows each", () => {
  const blank = blankInspection();
  assert.deepEqual(INSPECTION_GROUPS.map((group) => group.fields), [["width", "length", "height"], ["width", "length", "height", "weight", "id", "od"], ["id", "od", "height"]]);
  for (const group of Object.values(blank.groups)) assert.equal(group.rows.length, 15);
  blank.groups.carton.rows[0].measurements.width = "1";
  assert.equal(blank.groups.carton.rows[1].measurements.width, "");
  assert.equal(blank.groups.bottle.rows[0].measurements.width, "");
});
test("count only rows with explicit pass/fail, not unfilled rows", () => {
  const draft = example();
  draft.groups.carton.rows[2].result = "fail";
  assert.deepEqual(summarizeInspection(draft.groups.carton), { pass: 1, fail: 1, checked: 2 });
  assert.deepEqual(summarizeDocument(draft), { pass: 1, fail: 1, checked: 2 });
});
test("valid completed row saves without forcing unused groups or requiring all 45 rows", () => {
  const draft = example();
  assert.deepEqual(validateInspection(draft, []), {});
  const { saved } = saveInspection([], draft, "id-1", "2026-12-02T00:00:00Z");
  assert.equal(saved.id, "id-1");
  assert.equal(saved.doc_no, "PO-TEST");
  assert.equal(draft.id, "");
});
test("reject incomplete or spoofed results, hidden measurement fields, bad dates and row counts", () => {
  const draft = example();
  draft.receive_date = "2026-02-30";
  draft.quantity = "-2";
  draft.groups.carton.rows[0].result = "other";
  draft.groups.carton.rows[0].measurements.weight = "3";
  draft.groups.cap.rows.pop();
  draft.groups.carton.spec = "";
  const errors = validateInspection(draft, []);
  for (const key of ["receive_date", "quantity", "carton.0.result", "carton.0.weight", "carton.spec", "cap", "results"]) assert.ok(errors[key], key);
  assert.throws(() => saveInspection([], draft, "id-1", "now"));
});
test("updates preserve identity and creation timestamp, and the same PR/PO may have multiple receipts", () => {
  const draft = example();
  const first = saveInspection([], draft, "id-1", "first").saved;
  const edited = { ...first, inspector: "updated", created_at: "tampered" };
  const saved = saveInspection([first], edited, "id-2", "second").saved;
  assert.equal(saved.id, "id-1");
  assert.equal(saved.created_at, "first");
  assert.equal(saved.updated_at, "second");
  assert.equal(saved.inspector, "updated");
  assert.deepEqual(validateInspection(draft, [first]), {});
  assert.ok(validateInspection({ ...draft, id: "missing" }, [first]).id);
});


test("purchasing reference rows use the saved numbers for each document type", async () => {
  const { inspectionReferenceRows } = await import("../src/features/material-receiving-inspection/inspection-purchasing-reference-domain.ts");
  const prs = [{ id: "pr-1", number: "PR-001", date: "2026-12-04" }, { id: "empty", number: "", date: "2026-12-04" }];
  const pos = [{ id: "po-1", po_no: "PO-002", po_date: "2026-12-04" }];
  assert.deepEqual(inspectionReferenceRows(prs, pos, "pr"), [{ id: "pr-1", code: "PR-001", name: "PR", detail: "2026-12-04" }]);
  assert.deepEqual(inspectionReferenceRows(prs, pos, "po"), [{ id: "po-1", code: "PO-002", name: "PO", detail: "2026-12-04" }]);
  assert.deepEqual(inspectionReferenceRows([], pos, "pr"), []);
  assert.deepEqual(inspectionReferenceRows(prs, [], "po"), []);
  assert.deepEqual(inspectionReferenceRows([{ id: "long", number: "A".repeat(101), date: "" }], [], "pr"), []);
});

test("inspection form keeps its header, measurement and signer fields and connects the lookup to doc_no", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const form = read("../src/features/material-receiving-inspection/material-receiving-inspection-form.tsx");
  const picker = read("../src/features/material-receiving-inspection/inspection-purchasing-reference.tsx");
  assert.match(form, /value=\{draft\.receive_date\}/);
  for (const name of ["quantity", "supplier", "inspector"]) assert.ok(form.includes(`field("${name}"`));
  assert.match(form, /<InspectionPurchasingReference value=\{draft\.doc_no\}[^\n]*updateHeader\("doc_no", value\)/);
  for (const field of ["group.spec", "row.measurements[key]", "row.result", "row.note"]) assert.ok(form.includes(field));
  assert.match(picker, /usePR\(\)/);
  assert.match(picker, /allowed \? inspectionReferenceRows\(prs, pos, kind\) : \[\]/);
  assert.match(picker, /onSelect=\{row => choose\(row\.code\)\}/);
  assert.doesNotMatch(picker, /inspection-manual-reference|setManual|choose\(manual/);
  assert.match(picker, /onClick=\{\(\) => setOpen\(true\)\}/);
  assert.match(picker, /readOnly \? <Input/);
  assert.match(picker, /<PurchasingLookupField/);
});

test("printed FR-P2-21 is one A4 landscape sheet using the factory's own heading and every saved field", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const paper = read("../src/features/material-receiving-inspection/material-receiving-inspection-paper.tsx");
  const print = read("../src/features/material-receiving-inspection/material-receiving-inspection-print.tsx");
  const workspace = read("../src/features/material-receiving-inspection/material-receiving-inspection-workspace.tsx");
  assert.match(paper, /size: A4 landscape/);
  assert.match(paper, /useDocumentHeading\(\)/);
  assert.doesNotMatch(paper, /บริษัท|กาญจนบุรี/);
  for (const field of ["receive_date", "doc_no", "supplier", "inspector"]) assert.ok(paper.includes(`record.${field}`), field);
  assert.match(paper, /inspectionQuantity\(record\)/);
  for (const field of ["row?.measurements[field]", 'row?.result === "pass"', 'row?.result === "fail"', "row?.note", "INSPECTION_ROW_COUNT", "INSPECTION_FORM_CODE"]) assert.ok(paper.includes(field), field);
  assert.match(print, /useReactToPrint\(/);
  assert.match(workspace, /onPrint=\{printing \? undefined : \(\) => setPrinting\(row\)\}/);
  assert.match(workspace, /onClick=\{\(\) => setPrinting\(detail\)\}/);
  // Column widths fill the sheet exactly: 24 columns plus two gaps.
  const widths = [...paper.matchAll(/^  (?:carton|bottle|cap): \[([^\]]+)\]/gm)].map(match => match[1].split(",").map(Number));
  const total = widths.reduce((sum, [number, measurement, ...rest], index) =>
    sum + number + measurement * INSPECTION_GROUPS[index].fields.length + rest.reduce((a, b) => a + b, 0), 2);
  assert.ok(Math.abs(total - 100) < 0.5, String(total));
});

test("quantity stays a number, its optional unit is saved, and documents without a unit still work", async () => {
  const draft = { ...example(), quantity: "2808", quantity_unit: "ขวด" };
  assert.deepEqual(validateInspection(draft, []), {});
  assert.equal(saveInspection([], draft, "id-1", "now").saved.quantity_unit, "ขวด");
  assert.equal(inspectionQuantity(draft), "2808 ขวด");
  assert.ok(validateInspection({ ...draft, quantity: "2808 ขวด" }, []).quantity);
  assert.ok(validateInspection({ ...draft, quantity_unit: "x".repeat(101) }, []).quantity_unit);
  const old = { ...draft };
  delete old.quantity_unit;
  assert.deepEqual(validateInspection(old, []), {});
  assert.equal(inspectionQuantity(old), "2808");
  const { readFileSync } = await import("node:fs");
  const form = readFileSync(new URL("../src/features/material-receiving-inspection/material-receiving-inspection-form.tsx", import.meta.url), "utf8");
  assert.match(form, /<MasterSelect kind="units"[^\n]*quantity_unit/);
});
