# Stock Movement และรายงานรับจ่าย • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** ดูแลยอดวัตถุดิบ RM การคืนวัตถุดิบจากใบสั่งและรายงานรับจ่ายสินค้าสำเร็จรูป FGM ตาม [กฎธุรกิจ](BUSINESS_RULES.md) แยกจาก [รอบรรจุ](PENDING-PACKING.md) และ [บัญชีคลัง](inventory-ledger-schema.md)

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/stock_rm_ff/stock_rm_ff_workspace.tsx`](../src/features/stock_rm_ff/stock_rm_ff_workspace.tsx) | StockRmWorkspace โหลดทะเบียนรายงวด | คง businessFetch และงวดของข้อมูลที่กำลังแก้ |
| [`app/api/stock/rm-ff/route.ts`](../app/api/stock/rm-ff/route.ts) | อ่านรายงวด save_sheet และนำเข้า Excel | ตรวจ expected_revision, ข้อมูลอ้างอิงและ preview_token ก่อนแทนที่ |
| [`app/api/stock/_lib/stock-write-database.ts`](../app/api/stock/_lib/stock-write-database.ts) | withStockWriteTransaction ครอบชุด query | เลือก scoped pool ก่อนเสมอและห้าม commit บางแถวเมื่อชุดล้มเหลว |
| [`src/server/production-rm-stock.ts`](../src/server/production-rm-stock.ts) | stockWeight และ moveMaterialStock แปลงหน่วยและคืนยอดตาม posting | ไม่ตัด packaging เป็นวัตถุดิบ เก็บ stockSkipped และ stockShort |
| [`src/server/material-issues/material-issue-stock.ts`](../src/server/material-issues/material-issue-stock.ts) | readIssueMaterials และ readIssueProducts เลือกข้อมูลใบเบิก | ตรวจงวดและชนิดวัตถุดิบหรือสินค้า ไม่ดึงอีกโรงงานมาเติม |
| [`src/features/finished-goods-movements/movement-report-client.ts`](../src/features/finished-goods-movements/movement-report-client.ts) | loadReports, loadProducts, saveReport และ deleteReport | แยก revision ตอนแก้จาก numberReservationId ตอนสร้าง |
| [`app/api/finished-goods-movements/route.ts`](../app/api/finished-goods-movements/route.ts) | รับคำสั่งรายงาน FGM | รักษา action และการตรวจสิทธิ์ผ่าน service |
| [`src/server/finished-goods-movements.ts`](../src/server/finished-goods-movements.ts) | saveMovementReport และ deleteMovementReport | ล็อก revision ใช้เลขตอนสร้างและลบแบบเก็บประวัติ |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ StockRmWorkspace และ withStockWriteTransaction ฝั่ง RM ส่วน FGM ใช้ movement-report-client กับ [เลขเอกสาร](DOCUMENT-NUMBER.md)
- **IMPLEMENTED · Context และฐานข้อมูล** ทั้งสองผ่าน businessFetch และ dispatcher โดย stock writer ใช้ businessContext().pool เมื่อมี scope ส่วนการตัด RM จากใบสั่งใช้ client ของ withProduction
- **IMPLEMENTED · API** GET `/api/stock/rm-ff` ใช้ view YEAR หรือ MONTH กับ year_be และ month สำหรับรายเดือน หรือ action=list_years ส่วน POST ใช้ save_sheet, import_preview หรือ import_confirm สำหรับ FGM ใช้ GET `/api/finished-goods-movements` หรือ view=products และ POST save/delete
- **REQUIRED · RBAC และ tenant** ตรวจ stock_rm_ff หรือ finished_goods_movements ตามงาน ห้ามใช้สิทธิ์เห็นรายการสินค้าเป็นสิทธิ์แก้ทะเบียน ตรวจไฟล์นำเข้าและการอ้างอิงเฉพาะโรงงาน
- **REQUIRED · Transaction และข้อมูล** ถือ lock งวดตามลำดับ ตรวจข้อมูลอีกครั้งหลัง preview คืนยอด RM เดิมก่อนลงผลใหม่ ป้องกัน replay แยกเอกสาร FGM จากการตัด RM โดยไม่สร้างผลทางบัญชีซ้ำ
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [ทะเบียน Stock](../migrations/0002_foliar_fertilizer_stock.up.sql), [รายงาน](../migrations/0035_finished_goods_movement_reports.up.sql), [เลข FGM](../migrations/0036_finished_goods_movement_document_numbers.up.sql) และ [group_code](../migrations/0038_finished_goods_movement_group_code.up.sql)
- **LEGACY EXCEPTION** stock_rm_ff เป็น key เดิม ไม่ใช่ตัวเลือกโรงงาน moveMaterialStock แจ้ง stockShort และอาจติดลบ กรณีจับคู่ไม่ได้เก็บ stockSkipped ต่างจากรอบรรจุที่ปฏิเสธยอดลบ ส่วนการลบแถว RM มี confirm_hard_delete ห้ามขยายไปลบประวัติส่วนอื่น

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [route.ts](../app/api/stock/rm-ff/route.ts) ภายในบริบทของไฟล์นั้น

```ts
for (const sheet of ordered) await lockPeriod(db, sheet.period);
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `await Promise.all(sheets.map(sheet => lockPeriod(db, sheet.period)))` แทนลำดับ lock เดิม

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [production-v1-order-actions.unit.test.mjs](../scripts/production-v1-order-actions.unit.test.mjs) — เลือก saving an order issues สำหรับคืน RM
- [material-issue-stock.unit.test.mjs](../scripts/material-issue-stock.unit.test.mjs) — เลือกวัตถุดิบตามงวด
- [finished-goods-movements.unit.test.mjs](../scripts/finished-goods-movements.unit.test.mjs) — ยอดและเอกสาร FGM
- [factory-gateway.postgres.test.mjs](../scripts/factory-gateway.postgres.test.mjs) — ขอบเขตต่างโรงงานเมื่อแตะ pool หรือ SQL

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] แนบผลเทียบก่อนและหลังแก้งวด หน่วยที่แปลงไม่ได้และกรณีไม่มีรหัสตรง
- [ ] ทวนการนำเข้าที่ข้อมูลเปลี่ยนหลัง preview และแยกเลข FGM ระหว่างโรงงาน
