# เอกสาร QC และห้องปฏิบัติการ • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** บันทึก ตรวจสอบ และเปิดประวัติ Lab, NC, QC น้ำหนัก และบันทึกส่งตัวอย่าง ดู [Production Quality](production-quality-architecture.md) แยกเมื่อแก้การตรวจในสายผลิต

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/lab_sample_receiving/lab_sample_receiving_workspace.tsx`](../src/features/lab_sample_receiving/lab_sample_receiving_workspace.tsx) | จัดการใบรับและ draft ของ lab_sample_receiving | ตรวจวันที่เอกสารและรักษาเลขจองเมื่อบันทึกไม่สำเร็จ |
| [`src/features/nc-reports/nc-report-workspace.tsx`](../src/features/nc-reports/nc-report-workspace.tsx) | จัดการ nc_reports | รักษาลำดับผู้ลงนาม การยืนยันก่อนทิ้ง draft และ reset เมื่อสำเร็จ |
| [`src/features/qc_product_weight_check/qc_product_weight_check_workspace.tsx`](../src/features/qc_product_weight_check/qc_product_weight_check_workspace.tsx) | จัดการ qc_product_weight_check | รักษาวันและเวลารายรอบ ไม่แปลงค่าที่จัดเก็บตามภาษาหน้าจอ |
| [`src/features/sample_submission_log/submission_log_workspace.tsx`](../src/features/sample_submission_log/submission_log_workspace.tsx) | จัดการ sample_submission_log | ตั้งวันกรุงเทพฯ สำหรับใบใหม่ คงวันที่ใบเดิม |
| [`src/features/qc-documents/use-qc-documents.ts`](../src/features/qc-documents/use-qc-documents.ts) | useQcDocuments จัดการ records, versions และ persist | ส่ง version จาก snapshot เดิม คงรูปแบบคำสั่ง attachment |
| [`app/api/qc-documents/route.ts`](../app/api/qc-documents/route.ts) | scopedRequest ตรวจผู้ใช้และ kind | ตรวจชนิด ขนาด payload และ CSRF |
| [`app/api/sample-submission-log/attachments/route.ts`](../app/api/sample-submission-log/attachments/route.ts) | รับและเปิดไฟล์ประกอบตัวอย่าง | ผูกสิทธิ์กับเอกสารและโรงงาน ห้ามเปิด path สาธารณะ |
| [`src/server/qc-documents.ts`](../src/server/qc-documents.ts) | qcKinds, readQcDocuments และ writeQcDocument | ตรวจ id, version, วันที่ ใช้เลขและเก็บ audit ใน transaction |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ useQcDocuments กับ [DocumentViewActions และ HistoryFilterBar](../src/components/factory/patterns.tsx), [DocumentHistoryActions](../src/components/factory/row-action-menu.tsx) ทั้งสี่ workspace เปิด history ก่อน
- **IMPLEMENTED · Context และฐานข้อมูล** businessFetch ไปยัง dispatcher และ service ใช้ getFactoryDatabasePool ใน request ที่ตรวจแล้ว ไฟล์ตัวอย่างใช้เส้นทาง attachments ตามชนิดคำขอ
- **IMPLEMENTED · API** GET `/api/qc-documents?kind=...` อ่าน records และ versions ส่วน POST save ส่ง document, version และ numberReservationId ตามชนิด ใบใหม่ version=null แก้ใช้เลข version เดิม คำสั่ง delete ส่ง id กับ version
- **REQUIRED · RBAC และ tenant** ตรวจ module ตาม kind บน server ทั้งอ่านและเขียน ห้ามยืมสิทธิ์ QC อีกชนิด ตรวจ [Security](SECURITY.md) ตอนเปิดไฟล์ ห้าม fallback ไปหาไฟล์ Foliar เมื่อบริการปิด
- **REQUIRED · Transaction และข้อมูล** ตรวจเลขจอง เจ้าของ วัน หมดอายุและ stale version ก่อนบันทึก [ใช้เลข](DOCUMENT-NUMBER.md) เฉพาะครั้งสร้าง เก็บบันทึกและ audit ด้วย client เดียว ใช้ deleted_at เมื่อยกเลิก เก็บ draft หากเกิดข้อผิดพลาด
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [QC](../migrations/0009_factory_qc.up.sql), [Sample และ Weight](../migrations/0021_sample_and_weight_document_numbers.up.sql), [LAB](../migrations/0040_lab_sample_receiving_document_numbers.up.sql) ถ้าแก้เอกสารตรวจรับวัตถุดิบให้ตรวจ [0034](../migrations/0034_qc_receiving_sheet_material_name.up.sql) เพิ่มตามชนิด
- **LEGACY EXCEPTION** ใบเก่าที่ไม่มีข้อมูลวันที่ตามรูปแบบใหม่ใช้ withLogDocumentDate ใน qc-documents.ts ตามข้อมูลเดิม ห้ามใช้วันนี้ทับทุกครั้งที่เปิด เอกสาร production-quality ใช้ [route ของตัวเอง](../app/api/production-quality/route.ts)

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [nc-report-workspace.tsx](../src/features/nc-reports/nc-report-workspace.tsx) ภายในบริบทของไฟล์นั้น

```ts
await persist(report, report.id ? undefined : numberReservation?.id);
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `setNumberReservation(null)` ก่อนทราบผล persist เพราะทำให้ draft สูญเสียเลขเมื่อบันทึกล้มเหลว

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [lab-sample-receiving.form.test.mjs](../scripts/lab-sample-receiving.form.test.mjs) — วันที่และ action ใบรับ
- [nc-reports.unit.test.mjs](../scripts/nc-reports.unit.test.mjs) — เลือก save การรักษา draft เมนูและ filter ที่กระทบ
- [qc-product-weight-check.form.test.mjs](../scripts/qc-product-weight-check.form.test.mjs) — วันที่ เวลาและประวัติ
- [sample-submission-log.unit.test.mjs](../scripts/sample-submission-log.unit.test.mjs) — วันจอง เลขจอง และการบันทึกผิดพลาด
- [document-number-qc-inb-transaction.unit.test.mjs](../scripts/document-number-qc-inb-transaction.unit.test.mjs) — การใช้เลข QC และ audit เมื่อเปลี่ยน service

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ตรวจสร้าง แก้ ลบ รายการค้างและตัวกรองเมื่อวันที่กลับลำดับ
- [ ] เปิด draft แล้วกลับ history ต้องไม่ทิ้งงานโดยไม่ยืนยัน ตรวจผู้ไม่มีสิทธิ์กับไฟล์ต่างโรงงาน
