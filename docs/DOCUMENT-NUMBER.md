# เลขเอกสาร • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** แยกการแสดงเลขถัดไป การจอง และการใช้เลขจริงเมื่อบันทึกเอกสารของแต่ละโรงงาน

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/lib/document-number/contract.ts`](../src/lib/document-number/contract.ts) | documentNumberTypes, NumberReservation และการตรวจ format | รักษา YY หรือ YYYY จำนวนหลักและ warehouse ตามชนิด |
| [`src/components/factory/document-number-generator.tsx`](../src/components/factory/document-number-generator.tsx) | DocumentNumberGenerator และ dialog เรียก API | แยก preview ออกจาก reserve ไม่ถือเลขในหน้าจอเป็นสิทธิ์ใช้ |
| [`src/components/factory/document-number-field.tsx`](../src/components/factory/document-number-field.tsx) | DocumentNumberField แสดงเลขกับวันที่ | ห้ามสร้างเลขใหม่ทับเอกสารที่บันทึกแล้ว |
| [`app/api/document-number/route.ts`](../app/api/document-number/route.ts) | parseNumberType แล้ว dispatch ตาม action | ตรวจวัน รูปแบบ expected และ CSRF |
| [`src/server/document-number/service.ts`](../src/server/document-number/service.ts) | readNumberState, reserveNumber, saveNumberSettings และ consumeNumber | ตรวจเจ้าของ สิทธิ์ วัน หมดอายุ และล็อกก่อนใช้ |
| [`src/server/production-v1.ts`](../src/server/production-v1.ts) | นำ reservation ไปใช้กับ PRD รายงานและใบรับ | ส่ง client เดียวกับการเขียนและรักษาชื่อฟิลด์ตามชนิด |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ DocumentNumberField และ DocumentNumberGenerator กับ NumberReservation เช่น documentNo, documentDate, expiresAt และ id รีเซ็ตการจองเมื่อวันไม่ตรง ไม่ทิ้ง draft ถ้าการบันทึกล้มเหลว
- **IMPLEMENTED · Context และฐานข้อมูล** businessFetch ส่งคำขอเข้า dispatcher ใช้ getFactoryDatabasePool สำหรับจอง เมื่อบันทึกให้ใช้ consumeNumber บน client เดิม หรือ consumeWriteNumber ตามรูปแบบ repository
- **IMPLEMENTED · API** GET `/api/document-number?type=...` อ่าน state ตาม date/format ส่วน POST reserve ใช้ date, prefix, expected และค่ารูปแบบตามชนิด POST settings แก้ค่าของชนิดนั้น ส่ง id ของการจองผ่านคำขอบันทึกของโมดูล
- **REQUIRED · RBAC และ tenant** ตรวจ module ตาม type สิทธิ์ของ qc_raw_material และ material_issues ตรวจ factory_admin เพิ่ม การตั้งค่าต้องตรวจ factory_admin ห้ามนำเลขหรือ reservation จากโรงงานอื่นมาใช้
- **REQUIRED · Transaction และข้อมูล** ตรวจ id, reserved_by, document_type, document_no, document_date, status และเวลาจริงจากฐาน ล็อกก่อนเปลี่ยนเป็น used ถ้าการเขียนเอกสารล้มเหลวการใช้เลขต้อง rollback พร้อมกัน อย่าสรุปว่ายกเลิกการจองเดิมที่ commit แล้ว
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [0016](../migrations/0016_document_numbers.up.sql), [0017](../migrations/0017_document_number_formats.up.sql), [0018](../migrations/0018_document_number_warehouse.up.sql) และ seed รายชนิด เช่น [LAB](../migrations/0040_lab_sample_receiving_document_numbers.up.sql) ห้ามคัด counter ของ Foliar ไปโรงงานใหม่
- **LEGACY EXCEPTION** PRD ยังรองรับ preview_doc_no และ reserve_doc_no ผ่าน production-v1 กับ reservationId เดิม ส่วน PRD ทางกลางใช้ numberReservationId รายงานใช้ reservationId ตรวจ caller ก่อนเปลี่ยนชื่อ

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [production-v1.ts](../src/server/production-v1.ts) ภายในบริบทของไฟล์นั้น

```ts
await consumeNumber(client, user, "product_production_orders_v1", {
      reservationId: centralReservationId,
      documentNo: number,
      date: head.date,
      documentId: id,
    });
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `const next = records.length + 1` หรือใช้ preview แทน reservation

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [document-number.unit.test.mjs](../scripts/document-number.unit.test.mjs) — รูปแบบและลำดับแยกตามชนิด
- [document-number-qc-inb-transaction.unit.test.mjs](../scripts/document-number-qc-inb-transaction.unit.test.mjs) — เลข QC และใบรับใน transaction
- [production-reports-document-number.unit.test.mjs](../scripts/production-reports-document-number.unit.test.mjs) — กรณีบันทึกไม่สำเร็จและการแก้เอกสาร
- [factory-gateway.postgres.test.mjs](../scripts/factory-gateway.postgres.test.mjs) — FGM เลขเดียวกันในคนละโรงงาน

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ตรวจ owner ผิด วันผิด เลขหมดอายุ การจองพร้อมกัน และ retry หลัง rollback
- [ ] ยืนยันว่าแก้เอกสารเดิมไม่ใช้เลขใหม่และเคารพ format ตามชนิด
