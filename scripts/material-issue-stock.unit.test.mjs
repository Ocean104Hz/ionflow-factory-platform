import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    return specifier === "server-only" ? { url: "data:text/javascript,", shortCircuit: true } : next(specifier, context);
  },
});
const { readIssueMaterials, readIssueProducts } = await import("../src/server/material-issues/material-issue-stock.ts");

const row = (id, code, name, remaining, unit = "ขวด") => ({ id, period: "2026-10", code, name, unit, remaining });
const database = (rows, calls = []) => ({ calls, query: async (sql, values) => { calls.push({ sql, values }); return rows; } });

test("materials come from the newest confirmed month up to today, with their exact balance", async () => {
  const db = database([row("1", " MT-1 ", " ขวด ", "5088"), row("2", null, "ฝาไม่มีรหัส", "3"), row("3", "MT-3", "กล่อง", null)]);
  const stock = await readIssueMaterials(db, "2026-12-28");
  assert.equal(stock.period, "2026-10");
  assert.deepEqual(stock.items.map((item) => [item.materialCode, item.materialName, item.remainingQuantity]),
    [["MT-1", "ขวด", "5088"], ["MT-3", "กล่อง", ""]]);
  assert.deepEqual(db.calls[0].values, ["stock_remaining_materials_ff", "PACKAGING", "2026-12-28", "closing_quantity"]);
  assert.match(db.calls[0].sql, /m\.status='CONFIRMED'[\s\S]*m\.document_date<=\$3::date/);
});

test("the WIP ledger balance replaces the month balance and untracked products stay", async () => {
  const db = database([row("1", "WIP-1", "อะมิโน ชื่อเต็ม", "20340", ""), row("2", "WIP-2", "ยังไม่อยู่ในบัญชี", "868", "")]);
  const balance = { wip_item_id: "wip-01", code_new: "WIP-1", wip_name: "อะมิโน", unit: "ลิตร", status: "CALCULATED", stock_item_id: "9", closing_balance: "150.5" };
  const ledger = { balances: [balance, { ...balance, wip_item_id: "wip-02", code_new: "WIP-9", status: "OPENING_REQUIRED", closing_balance: null }] };
  const stock = await readIssueProducts(db, "2026-12-28", ledger);
  assert.equal(stock.period, "2026-12-28");
  assert.deepEqual(stock.items.map((item) => [item.materialCode, item.materialName, item.unit, item.remainingQuantity]),
    [["WIP-1", "อะมิโน ชื่อเต็ม", "ลิตร", "150.5"], ["WIP-2", "ยังไม่อยู่ในบัญชี", "", "868"]]);
  assert.equal((await readIssueProducts(db, "2026-12-28", null)).period, "2026-10");
});

test("no picker of the issue form reads sample data", () => {
  for (const name of ["material-issue-stock-picker-modal.tsx", "material-issue-product-picker-modal.tsx"])
    assert.doesNotMatch(readFileSync(new URL(`../src/features/material-issues/${name}`, import.meta.url), "utf8"), /mock-data/);
});
