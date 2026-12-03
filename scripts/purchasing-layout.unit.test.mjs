import assert from "node:assert/strict";
import { test } from "node:test";
import { filterPurchasingRows } from "../src/features/purchasing/purchasing-search.ts";

const rows = [{ id: "1", code: "RM-01", name: "ปุ๋ยผง", detail: "คลังหลัก" }, { id: "2", code: "RM-02", name: "ปุ๋ยเม็ด", detail: "คลังรอง" }, { id: "3", code: "PR-01", name: "ใบขอซื้อ" }];
test("lookup filters by code, name and detail without changing source rows", () => {
  assert.deepEqual(filterPurchasingRows(rows, "  rm-01  ").map(row => row.id), ["1"]);
  assert.deepEqual(filterPurchasingRows(rows, "ปุ๋ย คลังกอง"), []);
  assert.deepEqual(filterPurchasingRows(rows, "RM ปุ๋ยเม็ด คลังรอง").map(row => row.id), ["2"]);
  assert.deepEqual(filterPurchasingRows(rows, "").map(row => row.id), ["1", "2", "3"]);
  assert.equal(rows.length, 3);
  assert.deepEqual(filterPurchasingRows([], "PR"), []);
});
