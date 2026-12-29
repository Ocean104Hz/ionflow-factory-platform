# BOM และสูตรการผลิต • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** จัดการสินค้า เวอร์ชันสูตร วัตถุดิบและบรรจุภัณฑ์สำหรับ [ใบสั่ง](PRODUCTION-ORDERS.md) โดยยังเปิดประวัติสูตรที่ใช้ไปแล้วได้

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/bom/bom-domain.ts`](../src/features/bom/bom-domain.ts) | masterErrors, formulaErrors, saveFormula และ selectDefault | คงการตรวจรหัส เวอร์ชันซ้ำต่อสินค้าและเงื่อนไขเลือกสูตร |
| [`src/features/bom/bom-provider.tsx`](../src/features/bom/bom-provider.tsx) | BOMProvider และ useBOM ดูแล state และส่งคำสั่ง | แยก enabled และผลคำขอของโรงงาน ห้ามแก้ state เสมือนบันทึกสำเร็จเมื่อ API ล้มเหลว |
| [`src/features/production-flow/production-v1-client.ts`](../src/features/production-flow/production-v1-client.ts) | productionRequest เชื่อม API | รักษา area=bom และ CSRF |
| [`app/api/production-v1/route.ts`](../app/api/production-v1/route.ts) | แยก readProduction กับ saveProduction | ตรวจ area และผู้ใช้ก่อนเรียก service |
| [`src/server/production-v1.ts`](../src/server/production-v1.ts) | productionBOM และ updateBOM ประมวลผล snapshot และ import | ตรวจสิทธิ์เพิ่มเมื่อเขียน ไม่ให้การอ่านของผู้ทำใบสั่งเปิดข้อมูลทั้งหมด |
| [`app/factories/[factoryId]/[...path]/page.tsx`](../app/factories/[factoryId]/[...path]/page.tsx) | เปิด BOMProvider สำหรับหน้าสูตรและใบสั่ง | รักษา key ที่แยกโรงงานและ path |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ useBOM ภายใต้ BOMProvider และกฎจาก bom-domain.ts ใช้ [ข้อมูลกลาง](MASTER-DATA.md) ตามประเภท ห้ามถือว่า master ของสูตรคือ settings_masters ทุกกรณี
- **IMPLEMENTED · Context และฐานข้อมูล** productionRequest ผ่าน dispatcher ไป withProduction ใช้ connection ของ scope และโหลดตัวเลือก Stock จาก schema เดียวกัน
- **IMPLEMENTED · API** GET `/api/production-v1?area=bom` คืน state และตัวเลือกตามสิทธิ์ POST ส่ง action master, formula, default, delete-master, delete-formula หรือ import-batch พร้อม commands
- **REQUIRED · RBAC และ tenant** เขียนต้องมี bom อ่านด้วย product_production_orders_v1 โดยไม่มี bom ได้เฉพาะสูตร ACTIVE และ master ที่เกี่ยวข้อง ไม่มีตัวเลือก Stock เต็ม ห้ามยกระดับการอ่านไปเป็นสิทธิ์แก้
- **REQUIRED · Transaction และข้อมูล** ตรวจคำสั่งนำเข้า 1–100 รายการ สร้างใหม่เท่านั้น ใช้ transaction เดียว ถ้าผิดบางแถวต้องไม่เก็บบางส่วน รักษาสูตรในใบสั่งเดิมเมื่อเลิกใช้รุ่น
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ production_bom และรูปแบบข้อมูลใน [0003 ธุรกิจ](../migrations/0003_factory_production_v1.up.sql) ถ้าเพิ่มแหล่ง Stock ตรวจ grant และ seed แยกจากข้อมูลบริษัทเดิม
- **LEGACY EXCEPTION** ใบสั่งเก่ายังแสดงเวอร์ชันเดิมที่เลิกใช้แล้วใน [workspace](../src/features/product-production-orders-v1/workspace.tsx) ห้ามเปลี่ยนเป็นสูตรเริ่มต้นปัจจุบันโดยอัตโนมัติ

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [bom-provider.tsx](../src/features/bom/bom-provider.tsx) ภายในบริบทของไฟล์นั้น

```ts
saveMaster: (row: Master) => mutate({ action: "master", row }),
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `if (user.modules.includes("product_production_orders_v1")) return state` เพราะไม่กรองสูตรและ master สำหรับผู้ไม่มี bom

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [bom.unit.test.mjs](../scripts/bom.unit.test.mjs) — รหัส เวอร์ชันและสูตร
- [production-flow.unit.test.mjs](../scripts/production-flow.unit.test.mjs) — snapshot สูตรที่นำไปใช้
- [production-v1-order-actions.unit.test.mjs](../scripts/production-v1-order-actions.unit.test.mjs) — เลือก order users without the BOM module และกรณีเปลี่ยนสูตร

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ตรวจผู้มีเฉพาะสิทธิ์ใบสั่งและผู้มีสิทธิ์ BOM แยกกัน
- [ ] ทวนการเปลี่ยนสูตรเริ่มต้นและ import ผิดกลางชุดกับเอกสารเดิม
