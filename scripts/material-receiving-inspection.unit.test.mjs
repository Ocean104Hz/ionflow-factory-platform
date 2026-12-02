import assert from "node:assert/strict";
import { test } from "node:test";
import { blankInspection, INSPECTION_GROUPS, summarizeInspection, summarizeDocument, validateInspection, saveInspection } from "../src/features/material-receiving-inspection/material-receiving-inspection-domain.ts";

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
