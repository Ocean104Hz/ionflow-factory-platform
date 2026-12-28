import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync(
  new URL(
    "../src/features/product-production-orders-v1/workspace.tsx",
    import.meta.url,
  ),
  "utf8",
);

test("production order V1 keeps the complete iTECH document UI scaffold", () => {
  for (const label of [
    "<DocumentViewActions",
    "ประวัติใบสั่งผลิต",
    "เลขที่เอกสาร",
    "ผลิตปุ๋ย",
    "รายการเบิกวัตถุดิบ",
    "ปริมาณการผลิต",
    "หมายเหตุ",
    "ผู้ออกใบสั่งผลิต",
    "ฝ่ายตรวจสอบคุณภาพ",
    "ฝ่ายผลิต",
    "ผู้จัดการ",
    "ค้นหา (เลขที่เอกสาร/โรงงาน/สูตรปุ๋ย)",
    "จัดการ",
    "สร้างเลข PRD",
    "เลือก ใบรายงานผสมปุ๋ยผง",
    "ตรวจสอบรายการนำเข้า Excel",
  ]) {
    assert.ok(workspace.includes(label), `missing UI label: ${label}`);
  }

  assert.match(
    workspace,
    /<DocumentNumberGeneratorDialog type="product_production_orders_v1"/
  );

  assert.match(
    workspace,
    /onOpenChange=\{setDocNumberOpen\}/
  );
});

test("machine-line table is gone from the form but older rows survive an edit", () => {
  assert.doesNotMatch(workspace, /LINE - T|newLine|เพิ่มแถวผลิต/);
  assert.match(workspace, /rows: editing\?\.rows \?\? \[\]/);
  assert.match(workspace, /view\.rows\.some\(.*&& <Table>/);
});

test("the BOM formula, version and every sub-item are linked to the requisition", () => {
  const picker = readFileSync(new URL("../src/features/product-production-orders-v1/order-formula-picker.tsx", import.meta.url), "utf8");
  assert.match(picker, /row\.ingredients/);
  assert.match(picker, /row\.packaging/);
  assert.match(picker, /row\.version/);
  assert.match(workspace, /เวอร์ชัน BOM/);
  assert.match(workspace, /<OrderPackagingTable rows=\{packaging\}/);
  assert.equal(workspace.match(/chooseFormula\(/g).length, 3);
});

test("production order V1 writes through its API and reads its stored document history", () => {
  assert.doesNotMatch(workspace, /fetch\s*\(/);
  assert.doesNotMatch(workspace, /\/api\//);
  assert.match(workspace, /productionRequest<ManagedProductionOrder>\("order"/);
  assert.match(workspace, /useProductionV1Data<[^\n]+>\("order"\)/);
  assert.match(workspace, /<ProductionFormulaDocument sheet=\{view.sheet\}/);
});

test("history keeps only required columns and standard document actions", () => {
  const columns = workspace.match(
    /const historyColumns = \[([\s\S]*?)\];/
  );

  assert.ok(columns);

  assert.deepEqual(
    [...columns[1].matchAll(/"([^"]+)"/g)].map(
      (match) => match[1]
    ),
    [
      "#",
      "เลขที่เอกสาร",
      "โรงงานผลิต",
      "วันที่ผลิต",
      "ผลิตปุ๋ย",
      "จำนวน",
      "ผลิตแล้ว",
      "จัดการ",
    ]
  );

  assert.match(workspace, /<DocumentHistoryActions/);
  assert.match(workspace, /onView=\{\(\) => openOrderDetails\(order\)\}/);
  assert.match(workspace, /onPrint=\{\(\) => printOrder\(order\)\}/);
  assert.match(workspace, /beginEdit\(order\)/);
  assert.match(workspace, /setDeleteTarget\(order\)/);
  assert.doesNotMatch(workspace, /<RowActionMenu/);
});
