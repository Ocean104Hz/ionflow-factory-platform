# สินค้ารอบรรจุ • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** คำนวณยอดรับและจ่ายของสินค้าที่ยังไม่บรรจุ แยกที่มาจากใบสั่งและการทำรายการด้วยมือ

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/production_pending_packing/production_pending_packing_workspace.tsx`](../src/features/production_pending_packing/production_pending_packing_workspace.tsx) | ProductionPendingPackingWorkspace โหลดรายงานและกรองสินค้า | รักษา businessFetch และตารางอ่านอย่างเดียว ไม่สรุปว่ามี UI เขียนจากการมี API |
| [`src/features/production_pending_packing/production_pending_packing_report.ts`](../src/features/production_pending_packing/production_pending_packing_report.ts) | สร้าง URL และ buildPendingPackingReport | แยกยอดก่อนช่วงวันที่และ movement ภายในช่วง รองรับสินค้าไม่มีรหัสใหม่ |
| [`app/api/production-pending-packing/route.ts`](../app/api/production-pending-packing/route.ts) | authorize, readWriteRequest และ withPendingPackingTransaction | ตรวจ MANUAL ตัวตน ประเภท และเอกสารซ้ำก่อนเขียน |
| [`src/server/production-pending-packing.ts`](../src/server/production-pending-packing.ts) | lockPendingPacking, savePendingPackingMovement และ cancelPendingPackingSource | รักษาคีย์ต้นทาง ประวัติ และ assertNonNegativeBalance สำหรับสินค้าที่ได้รับผล |
| [`src/server/production-v1.ts`](../src/server/production-v1.ts) | syncOrderPendingPacking และ cancelOrderPendingPacking | รับเฉพาะใบสั่งที่เชื่อมจริงและยกเลิกก่อน soft delete |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ getPendingPackingReportUrl และ buildPendingPackingReport กับ ProductionPendingPackingWorkspace และ service เดียวสำหรับการย้ายยอด
- **IMPLEMENTED · Context และฐานข้อมูล** readCurrentFactoryUser และ getFactoryDatabasePool ใน scope เดียวกัน GET ใช้ REPEATABLE READ READ ONLY ฝั่งเขียนใช้ client ที่ถือ lock ส่วนใบสั่งส่ง client เดิมเข้ามา
- **IMPLEMENTED · API** GET `/api/production-pending-packing` ส่ง start_date, end_date รับ opening_balances และ movements ส่วน POST รับรายการเดียวหรือ movements 1–218 รายการ ส่ง document_id, code_new, name, unit, movement_date, movement_type และ quantity การแก้ใช้ PATCH และยกเลิกใช้ DELETE อ้าง document_id
- **REQUIRED · RBAC และ tenant** ใช้ production_pending_packing สำหรับ API นี้ MANUAL ห้ามใช้ RECEIVED หรือแก้รายการจาก PRODUCTION_ORDER การรับจาก [ใบสั่ง](PRODUCTION-ORDERS.md) ตรวจสิทธิ์ผ่านโมดูลใบสั่ง
- **REQUIRED · Transaction และข้อมูล** ล็อก (20261203,35) ก่อน (20261203,41) ที่ระดับ transaction ตรวจ source_type, source_document_id, source_line_id, movement_type ร่วมกัน การ replay ค่าเดิมใน service ห้ามเพิ่ม audit ส่วน POST manual ที่ใช้ document_id ซ้ำถูกปฏิเสธ ห้ามฟื้น CANCELLED ห้ามทำให้ยอดรายวันติดลบ เก็บ CREATE/UPDATE/CANCEL
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ FK, source unique, opening index และ ACL ตาม [0041](../migrations/0041_production_pending_packing.up.sql) เทียบ [0042](../migrations/0042_pending_packing_compatibility.up.sql) เฉพาะ Foliar ห้ามขยายสิทธิ์ DELETE ประวัติ
- **LEGACY EXCEPTION** ใบสั่งมีรหัสเดียวจึงค้นได้ทั้ง code_new และ code_old ต้องตรงเพียงสินค้าเดียว ส่วน manual ยังต้องส่ง code_new ข้อพิพาทยอดจริงอ้าง [Release A](release-verification.md) ห้ามกรองทิ้งหรือแก้ยอดโดยไม่มีหลักฐานจากคลัง

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [production-pending-packing.ts](../src/server/production-pending-packing.ts) ภายในบริบทของไฟล์นั้น

```ts
await lockPendingPacking(client);
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `UPDATE production_pending_packing_movements SET status = 'CONFIRMED'` เพื่อฟื้นรายการยกเลิกหรือข้าม audit

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [foliar-packing.postgres.test.mjs](../scripts/foliar-packing.postgres.test.mjs) — ทดสอบ ACL, replay, ยกเลิกและ mapping สองรหัส
- [finished-goods-movements.unit.test.mjs](../scripts/finished-goods-movements.unit.test.mjs) — เลือกชื่อขึ้นต้น pending packing เฉพาะ draft และสิทธิ์
- [factory-gateway.postgres.test.mjs](../scripts/factory-gateway.postgres.test.mjs) — เมื่อเปลี่ยน scope หรือ SQL ตรวจยอดและ audit ข้ามสอง schema

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] รหัสกำกวมถูกปฏิเสธ รับซ้ำไม่เพิ่มยอดและไม่เขียนข้ามโรงงาน
- [ ] ตรวจยอดก่อนวันแรก หลังยกเลิกและเมื่อ transaction ถูก rollback
