import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ui = readFileSync(new URL("../src/features/raw-material-inspections/raw-material-paper-workspace.tsx", import.meta.url), "utf8");

test("QC history displays only document columns and management actions", () => {
  const start = ui.indexOf('<FactoryDataTable variant="history"');
  const end = ui.indexOf("pagination=", start);
  assert.ok(start >= 0 && end > start);
  const history = ui.slice(start, end);
  assert.deepEqual([...history.matchAll(/\{key:"([^"]+)"/g)].map(match => match[1]), ["select", "number", "document_no", "date", "material_code", "supplier_code", "line_count", "actions"]);
  assert.doesNotMatch(history, /paperChecks|HistoryResult|paperStatus/);
  assert.match(history, /minWidth=\{1000\}/);
});
