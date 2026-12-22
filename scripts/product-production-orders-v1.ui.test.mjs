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
    "สร้างใบสั่งผลิต",
    "ประวัติใบสั่งผลิต",
    "เลขที่เอกสาร",
    "ผลิตปุ๋ย",
    "อ้างอิงเอกสาร ใบรายงานผสมปุ๋ยผง",
    "LINE - T1",
    "LINE - T2",
    "LINE - T4",
    "หมายเหตุ — แก้ไขได้",
    "ผู้ออกใบสั่งผลิต",
    "ฝ่ายตรวจสอบคุณภาพ",
    "ฝ่ายผลิต",
    "ผู้จัดการ",
    "ค้นหา (เลขที่เอกสาร/โรงงาน/สูตรปุ๋ย)",
    "ยอดค้าง (ตัน)",
    "จัดการ",
    "สร้างเลข PRD",
    "เลือกสูตรจาก BOM",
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
      "วันที่",
      "ผลิตปุ๋ย",
      "จำนวน (ตัน)",
      "ผลิตแล้ว (ตัน)",
      "ยอดค้าง (ตัน)",
      "วันที่ผลิต",
      "จัดการ",
    ]
  );

  assert.match(workspace, /<DocumentHistoryActions/);
  assert.match(workspace, /onView=\{\(\) => openOrderDetails\(order\)\}/);
  assert.match(workspace, /onPrint=\{\(\) => openOrderDetails\(order, true\)\}/);
  assert.match(workspace, /beginEdit\(order\)/);
  assert.match(workspace, /setDeleteTarget\(order\)/);
  assert.doesNotMatch(workspace, /<RowActionMenu/);
});
