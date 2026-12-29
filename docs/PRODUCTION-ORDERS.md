# ใบสั่งผลิตภายใน V1 • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** สร้างใบสั่งจากสูตร คงเลขและ snapshot เมื่อแก้ คืนผล Stock เมื่อยกเลิก แยกจาก [คำสั่ง Sales Hub](SALES-HUB.md) ซึ่งใช้คนละสิทธิ์

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/product-production-orders-v1/workspace.tsx`](../src/features/product-production-orders-v1/workspace.tsx) | ProductProductionOrdersV1Workspace จัดการฟอร์ม | เก็บ draft เมื่อบันทึกไม่ได้ ส่ง expectedRevision ตอนแก้และลบ ตรวจสิทธิ์เมื่อต่อจาก [หน้าเดิม](../app/%28factory%29/product-production-orders-v1/page.tsx) |
| [`src/features/production-flow/production-v1-client.ts`](../src/features/production-flow/production-v1-client.ts) | productionRequest และ useProductionV1Data | รักษา businessFetch, area, CSRF และการจัดการ error |
| [`app/api/production-v1/route.ts`](../app/api/production-v1/route.ts) | ตรวจผู้ใช้และ area รับ GET/POST | รักษาขนาด request และรูปแบบผลเดิม |
| [`src/server/production-v1.ts`](../src/server/production-v1.ts) | saveProduction เลือก createOrder, manageableOrder และ deleteOrder | ตรวจเลข เอกสารลูก revision และ movement ค้างก่อน soft delete |
| [`src/server/production-rm-stock.ts`](../src/server/production-rm-stock.ts) | moveMaterialStock คืน posting เดิมและคำนวณ RM | คืนตาม lineId และปริมาณจริง ไม่ย้อนจาก BOM ล่าสุด |
| [`src/server/production-pending-packing.ts`](../src/server/production-pending-packing.ts) | รับและยกเลิกยอดจาก source | ใช้ client ของคำสั่งและ source คงที่ ดู [Pending Packing](PENDING-PACKING.md) |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ productionRequest และ useProductionV1Data กับ [BOMProvider](../src/features/bom/bom-provider.tsx) และ [Document Number](DOCUMENT-NUMBER.md)
- **IMPLEMENTED · Context และฐานข้อมูล** dispatcher ส่งต่อ handler เดิม withProduction ใช้ getFactoryDatabasePool().connect() ภายใน scope ที่ตรวจสมาชิกแล้ว
- **IMPLEMENTED · API** GET/POST `/api/production-v1?area=order` คำสั่ง save ส่ง row พร้อม documentNumber และ numberReservationId ส่วน edit ส่ง id, expectedRevision, row และ delete ส่ง id, expectedRevision คืน ok และ data เมื่อสำเร็จ
- **REQUIRED · RBAC และ tenant** ใช้ product_production_orders_v1 จาก productionModules.order ห้ามใช้ production_orders ของ Hub แทน ตรวจ id ในฐานของ session แม้สองโรงงานมีเลข PRD เดียวกัน
- **REQUIRED · Transaction และข้อมูล** คงเลขและ snapshot เดิมเว้นแต่เลือกเปลี่ยนสูตร ตรวจรายงานหรือใบรับที่ผูกอยู่ก่อนเขียน ทำเลข เอกสาร [RM](STOCK.md) และการรับรอบรรจุใน transaction เดียว ต้องไม่ลบถ้ามีรายการรับค้าง
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [production V1](../migrations/0003_factory_production_v1.up.sql), [PRD](../migrations/0012_production_order_doc_no.up.sql), [เลขกลาง](../migrations/0026_prd_inb_production_receipt_document_numbers.up.sql) และตารางรอบรรจุเมื่อเปลี่ยน format หรือ persistence
- **LEGACY EXCEPTION** รองรับ createdAt แทน revision ที่ยังไม่มี และ reservationId รุ่นเก่า กรณีแก้เอกสารเก่าที่ไม่เคยรับรอบรรจุ syncOrderPendingPacking ไม่สร้างยอดย้อนหลัง

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [production-v1.ts](../src/server/production-v1.ts) ภายในบริบทของไฟล์นั้น

```ts
await cancelOrderPendingPacking(client, user, order);
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `await cancelOrderPendingPacking(await pool.connect(), user, order)` เพราะแยกจาก transaction ที่ลบเอกสาร

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [production-v1-order-actions.unit.test.mjs](../scripts/production-v1-order-actions.unit.test.mjs) — สร้าง แก้ ลบ คืน RM และ rollback เมื่อยังมีรายการรับ
- [product-production-orders-v1.ui.test.mjs](../scripts/product-production-orders-v1.ui.test.mjs) — แก้ workspace หรือปุ่มเอกสาร
- [foliar-packing.postgres.test.mjs](../scripts/foliar-packing.postgres.test.mjs) — เลขซ้ำ การรับ การลบ และยอดจริงบนฐานชั่วคราว

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] แก้จากสองแท็บแล้ว revision เก่าถูกปฏิเสธ เลข PRD ไม่เปลี่ยน
- [ ] ลบที่มีเอกสารลูกหรือทำให้รอบรรจุติดลบแล้วเอกสารและ Stock ต้องเหมือนก่อนทำ
