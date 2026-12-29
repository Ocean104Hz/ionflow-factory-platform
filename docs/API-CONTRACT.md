# เลือก API ให้ตรงขอบเขต • รอตรวจทาน

[API.md](API.md) เป็นรายการ endpoint และคำสั่งรายโมดูล เอกสารนี้กำหนดวิธีเลือกทางเข้าและตรวจ compatibility อ่านคู่กับ [Security](SECURITY.md)

| สถานะ | คำขอ | สัญญาที่ต้องรักษา |
| --- | --- | --- |
| IMPLEMENTED | โมดูลทั่วไป เช่น GET `/api/production-v1?area=bom` | [businessFetch](../src/lib/factory-path.ts) บนหน้า scoped สร้าง `/api/factories/{UUID}/modules/production-v1?area=bom` ใช้ origin เดียว บังคับ credentials same-origin, cache no-store และ redirect error ส่ง path เป็น string พร้อม query ใช้ moduleUrl สำหรับลิงก์ไฟล์ที่เข้าทางเดียวกัน |
| LEGACY EXCEPTION | URL เดิมที่ไม่มี prefix | helper เรียก fetch เดิม รักษา session เดิมของ /login และ /dashboard การเรียก endpoint ตรงต้องผ่าน auth ใน handler เสมอ |
| IMPLEMENTED | GET Dashboard และ GET/POST Sales Hub orders | endpoint เฉพาะต้องส่ง factoryId เพียงหนึ่งค่าตรงกับ scoped session ส่วน legacy ห้ามส่ง ดู [Dashboard](DASHBOARD.md) และ [Sales Hub](SALES-HUB.md) |
| IMPLEMENTED | `/api/auth/` และ `/api/factories/` | moduleUrl ไม่ซ้อน prefix ซ้ำ ตรวจสัญญา cookie หรือ Bearer ตาม route จริง รวม outbox, me และ files |
| REQUIRED | internal Hub | ตรวจ [service auth](../src/server/sales-hub/auth.ts) และ [inbound](../src/server/factory-runtime/hub-inbound.ts) ตามเส้นทาง รักษา audience, caller และการผูก factory ไม่ใช้ cookie ของผู้ใช้ |

## Checklist เมื่อเพิ่ม method หรือส่งฟิลด์ใหม่

1. **REQUIRED** ตรวจ caller, method, query, request type, body limit และ success/error ทั้งสอง URL ระบุฟิลด์จำเป็นและวิธีอ่านข้อมูลรุ่นก่อน ห้ามเปลี่ยนทุก endpoint ให้คืน envelope แบบเดียวโดยไม่ตรวจ client เช่น [QC](../app/api/qc-documents/route.ts) ใช้ data และ message ส่วน [Hub orders](../app/api/sales-hub/orders/route.ts) มี error และรูปแบบ POST แยกตาม session
2. **IMPLEMENTED** [dispatcher](../app/api/factories/[factoryId]/modules/[...path]/route.ts) ตรวจชนิด session, segment และ endpoints ตาม allowlist ปฏิเสธ query ชื่อ factoryId, schema, schemaName, role และ secretReference บนเส้นทางนี้ ตรวจ method และมีกรณี delivery UUID แยก ตรวจคำขอเขียนก่อนส่งเข้า withBusinessSession
3. **REQUIRED** ตรวจ body และ authorization ใน handler ด้วย ปฏิเสธ input ที่ใช้เลือก schema หรือ role อย่าคิดว่า dispatcher ตรวจทุกฟิลด์ของ body ให้แล้ว รักษา Origin, [CSRF](../src/server/auth/auth-http.ts) และ limit ที่แคบกว่าของแต่ละโมดูล ใช้ readFactoryCsrfToken จาก [client helper](../src/components/factory/use-settings-postgres.ts) เมื่อเป็นสัญญาที่ใช้อยู่
4. **IMPLEMENTED** เมื่อปิดบริการใหม่ dispatcher ปฏิเสธกลุ่ม sales-hub/, attachments ตามเงื่อนไขในโค้ดและ warehouse-receipt-images ห้าม retry ไปยัง URL ของโรงงานเดิม รักษาการตอบ private, no-store สำหรับข้อมูล tenant
5. **REQUIRED** ตรวจสถานะ HTTP และฟิลด์ของ route จริง รวม session ไม่ถูกต้อง สิทธิ์ไม่พอ ข้อมูลไม่ถูกต้อง method ที่ไม่เปิด version ค้าง และ dependency ใช้ไม่ได้ ไม่แสดงข้อมูลลับใน error ตรวจทั้ง [boundary tests](../scripts/factory-login-boundary.unit.test.mjs) และ test ของโมดูล
