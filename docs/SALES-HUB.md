# คำสั่ง Sales Hub และการส่ง Event • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** รับคำสั่งจาก Hub แยกสิทธิ์อ่านและเปลี่ยนสถานะ เก็บ event ที่ส่งไม่สำเร็จเพื่อ retry อ่าน [Order Status](factory-order-status.md) และ [Outbox Recovery](outbox-recovery.md) ประกอบ

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/features/production-orders/factory-hub-orders.tsx`](../src/features/production-orders/factory-hub-orders.tsx) | FactoryHubOrders แสดงคำสั่งและจุดตรวจ outbox | รักษา factoryId, expectedVersion และ key เดิมเมื่อลองคำสั่งเดิมซ้ำ |
| [`app/api/sales-hub/orders/route.ts`](../app/api/sales-hub/orders/route.ts) | GET อ่าน POST แยกกรณีตาม session | รักษา Origin, CSRF, การตรวจ factoryId และผลลัพธ์ต่างรูปแบบ |
| [`src/server/sales-hub/production.ts`](../src/server/sales-hub/production.ts) | readHubOrders, changeHubProduction และ changeFactoryOrder | ตรวจ transition, expectedVersion และ request hash ก่อนเปลี่ยน |
| [`src/server/sales-hub/repository.ts`](../src/server/sales-hub/repository.ts) | รับคำสั่งและ appendOrderEvent | เก็บ id ลำดับและ event ผ่าน client เดียวกัน |
| [`src/server/sales-hub/outbox.ts`](../src/server/sales-hub/outbox.ts) | flushHubOutbox และ flushFactoryOutbox | แยก gate, factory และการ claim ไม่ให้ worker เก่าปิดงานใหม่ |
| [`app/api/factories/[factoryId]/outbox/route.ts`](../app/api/factories/[factoryId]/outbox/route.ts) | GET ตรวจคิว POST ขอลองใหม่ | ตรวจ session, CSRF และ idempotency-key ก่อนส่งต่อ |
| [`src/server/sales-hub/outbox-recovery.ts`](../src/server/sales-hub/outbox-recovery.ts) | inspectOutbox และ retryOutbox | ตรวจผู้มีสิทธิ์ สถานะ FAILED เวอร์ชันและ audit |
| [`app/api/internal/hub/v1/factories/[factoryId]/[action]/route.ts`](../app/api/internal/hub/v1/factories/[factoryId]/[action]/route.ts) | POST รับ service request ผ่าน receiveHub | ไม่ใช้ session ของผู้ใช้แทน service identity |
| [`src/server/factory-runtime/hub-inbound.ts`](../src/server/factory-runtime/hub-inbound.ts) | ตรวจ caller และ dispatch คำสั่งภายใน | รักษา UUID, audience และสิทธิ์ตามทิศทางของแต่ละ action |
| [`src/server/factory-runtime/hub-client.ts`](../src/server/factory-runtime/hub-client.ts) | callHub ส่ง events | ใช้ event_id เป็น key สำหรับส่งซ้ำไปยังโรงงานเดิม |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ FactoryHubOrders, withFactoryRead และ changeFactoryOrder สำหรับคำสั่ง tenant ส่วนบริการใช้ [signedCaller และ serviceEmail](../src/server/factory-runtime/service-identity.ts) กับ [contract](../src/server/sales-hub/contract.ts)
- **IMPLEMENTED · Context และฐานข้อมูล** GET ผ่าน ReadSource การเปลี่ยนสถานะผ่าน withFactorySession โหมด order-write กับ schema ที่ตรวจแล้ว ส่วน inbound ใช้ withRuntimeTransaction ตาม registry
- **IMPLEMENTED · API** GET/POST `/api/sales-hub/orders?factoryId={UUID}` ฝั่ง tenant ส่ง Idempotency-Key เป็น UUID และ body มี id, expectedVersion, status และ reason ตามเงื่อนไข ผลสำเร็จมี id, eventId, replay ส่วน POST `/api/factories/{UUID}/outbox` ใช้ eventId และ version กับ key ของคำสั่ง retry คืน 202 เมื่อรับเข้าคิว
- **REQUIRED · RBAC และ tenant** อ่านต้องมี production_orders การเขียนและการจัดการ outbox ต้องตรวจ canChangeOrders จาก system role factory_admin ที่มีโมดูลนี้ ตรวจ factoryId ตรง session และห้ามข้ามโรงงานด้วย eventId
- **REQUIRED · Transaction และข้อมูล** บันทึกสถานะ event และ acknowledgement ใน transaction เดียว ส่งหลัง commit ห้ามใช้ key เดิมกับ payload ใหม่ รักษา sequence, backoff, SKIP LOCKED, lease token, รอบและวันหมดอายุก่อนบันทึกผล worker
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [0006 Hub](../migrations/0006_factory_sales_hub.up.sql) และ history ของ event, command, index และสิทธิ์ตาม [Release Gate](release-verification.md) การเปลี่ยน contract ต้องตรวจ consumer ฝั่ง Hub แยก ห้ามบังคับใช้ migration เฉพาะระบบใหม่กับ A
- **LEGACY EXCEPTION** Foliar POST เดิมห้ามมี factoryId หรือ idempotency-key แบบ tenant ใช้ changeHubProduction และคืน data ที่อ่านใหม่ การส่งเดิมตรวจ CENTRAL_HUB_EVENT_DELIVERY_ENABLED ส่วน tenant ตรวจ FACTORY_SERVICES_ENABLED ไม่เปิดแทนกัน

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [production.ts](../src/server/sales-hub/production.ts) ภายในบริบทของไฟล์นั้น

```ts
const keyHash = hubHash(["order-status", factory.id, key]);
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `const keyHash = hubHash([key])` เพราะละทิ้งขอบเขต factory และชนิดคำสั่ง

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [factory-login-boundary.unit.test.mjs](../scripts/factory-login-boundary.unit.test.mjs) — เลือก scoped order POST และ outbox GET and POST
- [legacy-outbox.postgres.test.mjs](../scripts/legacy-outbox.postgres.test.mjs) — เส้นทาง Foliar เดิม การส่งซ้ำและลำดับ
- [factory-hub-contract.postgres.test.mjs](../scripts/factory-hub-contract.postgres.test.mjs) — compatibility เมื่อเปลี่ยน contract มี checkout ฝั่ง Hub และใช้ฐานชั่วคราว
- [provisioning-worker.postgres.test.mjs](../scripts/provisioning-worker.postgres.test.mjs) — กรณีเปลี่ยน tenant outbox ดูเคส default services isolate storage, pause for approval and scope live Hub SQL ซึ่งเรียก [factory-services](../scripts/fixtures/factory-services.mjs) และ [outbox-recovery](../scripts/fixtures/outbox-recovery.mjs) ผ่านชุด worker ที่ใช้ฐานชั่วคราว ตรวจเงื่อนไข setup และขอบเขตที่อนุญาตก่อนรัน

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ตรวจ replay เดิม ไม่ส่ง event ซ้ำ และคำสั่งสถานะเก่าไม่ทับสถานะใหม่
- [ ] ตรวจผู้มีสิทธิ์อ่านอย่างเดียว ผู้จัดการคิว และ retry event ต่างโรงงาน พร้อมระบุว่าใช้ fixture หรือบริการจริง
