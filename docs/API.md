# API ระบบโรงงาน

ตารางรวบรวม Route Handler ใน [App Router](../app/api/) ลิงก์ในคอลัมน์แรกเปิดโค้ดที่รับคำขอ ดูเงื่อนไขอนุมัติ การแก้ไข และผลต่อข้อมูลใน [กฎธุรกิจ](BUSINESS_RULES.md)

- Query คือค่าที่ส่งใน URL ส่วนคำสั่งเขียนใช้ JSON เว้นแต่ระบุการส่งไฟล์ ชื่อคำสั่งในตารางคือค่าของ `action` เว้นแต่ระบุฟิลด์อื่น
- ใช้ session ของขอบเขตที่เรียก ส่ง Origin และค่า CSRF ใน `x-csrf-token` ตาม [ตัวตรวจคำขอ](../src/server/auth/auth-http.ts) สำหรับเส้นทางภายในใช้ [การยืนยันบริการ](../src/server/sales-hub/auth.ts)
- ตรวจ HTTP status และ `ok` ก่อนอ่าน JSON หลายเส้นทางส่งผลใน `data` แต่บางเส้นทางคืนฟิลด์ตรงหรือส่งไฟล์ ข้อผิดพลาดอาจอยู่ใน `message` หรือ `error` รหัสท้ายเอกสารใช้กับทะเบียนโรงงานเท่านั้น

ดู [API Contract](API-CONTRACT.md) สำหรับการเลือก route และขอบเขตสิทธิ์ในโหมดโรงงานเดิมและราย UUID (รอตรวจทาน)

## การเข้าสู่ระบบ

| โหมด | หน้าเข้าสู่ระบบ | API | หน้าปลายทาง |
| --- | --- | --- | --- |
| factory (ค่าเริ่มต้น) | `/login` | `/api/auth/login` | ไม่มี factoryCode ใช้ `/dashboard` เมื่อเลือกโรงงานให้ใช้ UUID ที่ server ตรวจแล้ว ดู [routing](factory-runtime-routing.md) |
| platform | `/admin/login` | `/api/platform-admin/auth/login` | `/admin/factories` |

## การเข้าถึงรายโรงงาน

สองเส้นทางแรกใช้ Firebase ID token ใน `Authorization: Bearer …` ระบุ UUID ตัวพิมพ์เล็กใน path ส่วนเส้นทาง Hub ใช้ [ตัวตนบริการรายโรงงาน](../src/server/factory-runtime/service-identity.ts)

| เส้นทาง | HTTP | คำขอและผลลัพธ์ |
| --- | --- | --- |
| [`/api/factories/[factoryId]/me`](../app/api/factories/[factoryId]/me/route.ts) | GET | สำเร็จได้ `{ ok: true, member }` เมื่อปฏิเสธได้ `{ ok: false }` กับ 401, 403 หรือ 503 |
| [`/api/factories/[factoryId]/files/[objectId]`](../app/api/factories/[factoryId]/files/[objectId]/route.ts) | GET, PUT | PUT ส่งไบต์โดยตรง 1 ไบต์ถึง 8 MiB ด้วย `application/octet-stream` → 201 ไม่มี body รหัสซ้ำ 409 ขนาดเกิน 413 ชนิดผิด 415 ส่วน GET ได้ไฟล์ดาวน์โหลดหรือ 404 |
| [`/api/internal/hub/v1/factories/[factoryId]/[action]`](../app/api/internal/hub/v1/factories/[factoryId]/[action]/route.ts) | POST | `probe` รับ JSON `jobId, attempt` → ข้อมูลโรงงานและขั้นตอนงาน หรือใช้ `products:upsert`, `factory-orders:upsert`, `outbox:deliver` ตาม [ตัวรับรายโรงงาน](../src/server/factory-runtime/hub-inbound.ts) |

เส้นทางที่ใช้ session ผูกโรงงานมี [dispatcher](../app/api/factories/[factoryId]/modules/[...path]/route.ts) สำหรับ modules ตาม allowlist และ [outbox](../app/api/factories/[factoryId]/outbox/route.ts) สำหรับ GET ตรวจคิว และ POST ขอ retry ดู [Sales Hub](SALES-HUB.md)

## บัญชีและการตั้งค่า

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/auth/csrf`](../app/api/auth/csrf/route.ts) | GET | รับ `csrfToken` สำหรับคำขอที่เปลี่ยนข้อมูล |
| [`/api/auth/login`](../app/api/auth/login/route.ts) | POST | JSON `idToken, remember` → `user` พร้อม session cookie |
| [`/api/auth/logout`](../app/api/auth/logout/route.ts) | POST | ออกจากระบบ → `ok` |
| [`/api/auth/me`](../app/api/auth/me/route.ts) | GET | อ่าน `user` ของ session โรงงาน |
| [`/api/platform-admin/auth/login`](../app/api/platform-admin/auth/login/route.ts) | POST | JSON `idToken` → session ผู้ดูแลแพลตฟอร์มและ `user.role` |
| [`/api/platform-admin/factories`](../app/api/platform-admin/factories/route.ts) | GET, POST | ดูรายละเอียดทะเบียนและรหัสตอบกลับท้ายเอกสาร |
| [`/api/admin/access`](../app/api/admin/access/route.ts) | GET, POST | GET อ่านผู้ใช้และบทบาท · POST `action` เป็น `saveUser` (email, firebaseUid, displayName, active, roleIds), `saveRole` (id, code, name, moduleKeys) หรือ `sendPasswordSetup` (id) |
| [`/api/settings/branding`](../app/api/settings/branding/route.ts) | GET, POST | อ่านและส่งกลับ `branding, version` → ค่าที่บันทึกพร้อมรุ่น |
| [`/api/settings/masters`](../app/api/settings/masters/route.ts) | GET, POST, DELETE | GET อ่าน master และบุคลากร · POST `row, expectedVersion` · DELETE `id, expectedVersion` |
| [`/api/dashboard`](../app/api/dashboard/route.ts) | GET | Query `from, to` เพิ่ม factoryId เฉพาะ scoped session ดู [Dashboard](DASHBOARD.md) |
| [`/api/document-number`](../app/api/document-number/route.ts) | GET, POST | Query `type` ทั้งสองเมธอด · GET ดูเลขด้วย `date, prefix, yearFormat, sequenceDigits, useWarehouseCode, warehouseCode` · POST `action=reserve` พร้อม `date, expected` หรือตั้งรูปแบบด้วย `settings` |

## จัดซื้อและคลังเอกสาร

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/purchasing`](../app/api/purchasing/route.ts) | GET, POST | GET อ่านชุดจัดซื้อ · POST `kind=pr` หรือ `po`, `action` และ `draft` สำหรับบันทึก หรือ `ids, note` สำหรับคำสั่งตามสถานะ ใช้ `submit` และ `reservationId` ตามขั้นตอน ฝั่ง PR ใช้ `create, save, copy` ฝั่ง PO ใช้ `save` คำสั่งสถานะดู [PR](../src/features/purchase-requisitions/pr-domain.ts) และ [PO](../src/features/purchase-orders/po-domain.ts) |
| [`/api/warehouse-documents`](../app/api/warehouse-documents/route.ts) | GET, POST | Query `kind=receiving` หรือ `requisition` · GET รองรับ `approvedPOs=1` และ `date` ในงานรับเข้า · POST รับเข้า `reserve` (date, expected), `save`, `delete` ส่วนใบเบิกใช้ `save`, `delete` ส่ง `document` เมื่อบันทึก |
| [`/api/warehouse-receipt-images`](../app/api/warehouse-receipt-images/route.ts) | GET, POST | GET `documentNo` อ่านรายการ เพิ่ม `imageId` เพื่ออ่านไฟล์ · POST JSON `action=sync, documentNo, selection, files` |
| [`/api/material-issues`](../app/api/material-issues/route.ts) | GET, POST, PUT, DELETE | GET `id` หรือ `limit` (1–100 ค่าตั้งต้น 100) และ `offset` (เริ่ม 0) · เขียนตามรูปแบบเอกสารรายตัวด้านล่าง |

## ผลิตและบรรจุ

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/production-v1`](../app/api/production-v1/route.ts) | GET, POST | Query `area` ทั้ง GET และ POST ดูตารางคำสั่งด้านล่าง |
| [`/api/production-pending-packing`](../app/api/production-pending-packing/route.ts) | GET, POST, PATCH, DELETE | อ่านตามวันที่และจัดการรายการ MANUAL ตาม [Pending Packing](PENDING-PACKING.md) |
| [`/api/finished-goods-orders`](../app/api/finished-goods-orders/route.ts) | GET, POST | GET รายการ · POST `action=save` พร้อม `document, numberReservationId` หรือ `update` พร้อม `id, document` หรือ `delete` พร้อม `id` |
| [`/api/finished-goods-orders/materials`](../app/api/finished-goods-orders/materials/route.ts) | GET | อ่านตัวเลือกวัตถุดิบ ไม่รับ query |
| [`/api/fertilizer-powder-mixing`](../app/api/fertilizer-powder-mixing/route.ts) | GET, POST, PUT, DELETE | GET รายการ หรือ `id` หรือ `catalog=1` · เขียนตามรูปแบบเอกสารรายตัว |
| [`/api/production-quality`](../app/api/production-quality/route.ts) | GET, POST, PUT, DELETE | GET รายการหรือ `id` · เขียนตามรูปแบบเอกสารรายตัว |
| [`/api/organic-documents`](../app/api/organic-documents/route.ts) | GET, POST | Query `kind` ตามตารางชุดเอกสาร · POST `save` ส่ง `document` หรือ `delete` ส่ง `id, updated_at` |
| [`/api/packaging-documents`](../app/api/packaging-documents/route.ts) | GET, POST | Query `kind` ตามตารางชุดเอกสาร · POST `save` ส่ง `document` และเลขจองตามชนิด หรือ `delete` ส่ง `id, updatedAt` |

## ตรวจคุณภาพและตัวอย่าง

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/qc-raw-material`](../app/api/qc-raw-material/route.ts) | GET, POST, PUT, DELETE | GET รายการตรวจวัตถุดิบ · เขียนตามรูปแบบเอกสารรายตัว |
| [`/api/qc-raw-material-paper`](../app/api/qc-raw-material-paper/route.ts) | GET, POST, PUT, DELETE | GET รายการแบบกระดาษ · POST รองรับ `numberReservationId` · PUT และ DELETE ตามรูปแบบเอกสารรายตัว |
| [`/api/qc-documents`](../app/api/qc-documents/route.ts) | GET, POST | Query `kind` ตามตารางชุดเอกสาร · POST `action=save` ส่ง `document, version` และ `numberReservationId` ตามชนิด หรือ `delete` ส่ง `id, version` |
| [`/api/sample-submission-log/attachments`](../app/api/sample-submission-log/attachments/route.ts) | POST, GET | POST JSON `action=save, document, version, files, numberReservationId` · GET `documentId, attachmentId` → ไฟล์ PDF หรือรูปภาพ |

## ทะเบียนสต็อก

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/stock/raw-material-codes`](../app/api/stock/raw-material-codes/route.ts) | GET, POST | GET `action=list` หรือ `action=lookup&code=…` · POST `create`, `update`, `delete` ใช้ `expected_updated_at` เมื่อเปลี่ยนข้อมูลเดิม หรือนำเข้าจากไฟล์ |
| [`/api/stock/customer-materials`](../app/api/stock/customer-materials/route.ts) | GET, POST | GET `sheet_name` และ `report_year_be` ตามรูปแบบชีต หรือ `action=list_years` · POST บันทึกชีตหรือนำเข้า |
| [`/api/stock/remaining-materials-ff`](../app/api/stock/remaining-materials-ff/route.ts) | GET, POST | GET `report_year_be, sheet_name` หรือ `year_be, month` หรือ `action=list_years` · POST บันทึกชีตหรือนำเข้า |
| [`/api/stock/rm-ff`](../app/api/stock/rm-ff/route.ts) | GET, POST | GET `view=YEAR` หรือ `MONTH` พร้อม `year_be` และ `month` ตามมุมมอง หรือ `action=list_years` · POST บันทึกชีตหรือนำเข้า |
| [`/api/stock/wip-ff`](../app/api/stock/wip-ff/route.ts) | GET, POST | GET `view=YEAR, MONTH, REGISTRY` เลือกค่าเดียว ระบุ `year_be` สำหรับปี เพิ่ม `month` สำหรับเดือน ส่วน REGISTRY ใช้ view เพียงตัวเดียว · POST บันทึกชีต นำเข้า หรือ `create_registry_item`, `create_registry_item_with_movements` |
| [`/api/stock/wip-ff/balances`](../app/api/stock/wip-ff/balances/route.ts) | GET | GET `document_date, mode` (create หรือ edit) และ `document_id` สำหรับการแก้ไข → ยอดประกอบเอกสาร WIP |
| [`/api/stock/products`](../app/api/stock/products/route.ts) | POST, GET, PATCH, DELETE | GET `year_be, month` → `period, rows, so_sheets` · POST `create_product`, `save_daily`, `create_so` หรือนำเข้า · PATCH `update_product` และ DELETE `delete_product` ใช้ `item_id, expected` |
| [`/api/stock/products-bio`](../app/api/stock/products-bio/route.ts) | GET, POST | GET `period` → `rows` หรือ `year` → `months` · POST ไฟล์พร้อม `action, period` ขั้นยืนยันใช้ `confirm=true, preview_token, selected_rows` |
| [`/api/stock/products-bio/draft`](../app/api/stock/products-bio/draft/route.ts) | GET, POST | GET `period` → `rows, revision` · POST JSON `period, revision, changes` โดย `changes` มี `upsert, remove` |

## Sales Hub และบริการภายใน

| เส้นทาง | HTTP | พารามิเตอร์หลักและผลลัพธ์ |
| --- | --- | --- |
| [`/api/sales-hub/orders`](../app/api/sales-hub/orders/route.ts) | GET, POST | GET อ่านคำสั่งผลิต · POST `id, expectedVersion, status, reason` → ข้อมูลล่าสุดในโหมดเดิม ส่วน tenant ต้องส่ง factoryId และ POST ต้องมี Idempotency-Key ดู [คำสั่งรายโรงงาน](SALES-HUB.md) |
| [`/api/sales-hub/documents`](../app/api/sales-hub/documents/route.ts) | POST | JSON `kind=PRICE` พร้อม `companyId, productId, price, unit` → `ok` หรือ `kind=DELIVERY_ORDER` / `INVOICE` พร้อม `orderId` → `data` |
| [`/api/sales-hub/delivery/[id]`](../app/api/sales-hub/delivery/[id]/route.ts) | POST | ส่ง multipart `driverName, driverPhone, nationalId, carrier, plate, vehicleType, pickup` และหลักฐาน `DRIVER_ID_DOCUMENT, DRIVER_PHOTO, VEHICLE_PHOTO` หรือใช้ query `action=pickup` เพื่อยืนยันรับสินค้า |
| [`/api/internal/hub/v1/[action]`](../app/api/internal/hub/v1/[action]/route.ts) | POST | แทน `[action]` ด้วย `products:upsert`, `factory-orders:upsert`, `production-orders:upsert` หรือ `outbox:deliver` ดู [สัญญา JSON](../src/server/sales-hub/contract.ts) |
| [`/api/internal/hub/v1/delivery-orders/[id]/attachments/[attachment]/content`](../app/api/internal/hub/v1/delivery-orders/[id]/attachments/[attachment]/content/route.ts) | GET | ระบุรหัสใบส่งของและไฟล์ใน path พร้อม query `hubOrderId, routeId, factoryCode` → เนื้อหาไฟล์ หรือ 404 เมื่อไม่พบ |

## รูปแบบคำขอที่ใช้ร่วมกัน

**เอกสารรายตัว** ใช้กับ material-issues, fertilizer-powder-mixing, production-quality, qc-raw-material และ qc-raw-material-paper ส่ง POST ด้วยข้อมูลแบบฟอร์ม ส่ง PUT พร้อม `?id=…` และ `version` ใน JSON ของแบบฟอร์ม ส่วน DELETE ใช้ query เดียวกันพร้อม JSON ที่มี `version` อ่านชนิดของรุ่นจากผล GET ของแต่ละโมดูล อย่าแปลงเลขรุ่นที่เป็นสตริงเป็น Number

**ชุดเอกสาร** ระบุค่าต่อไปนี้ใน URL ทั้งตอนอ่านและตอนเขียน

| ตัวเลือก | ค่าที่รองรับ | รูปแบบ POST |
| --- | --- | --- |
| production-v1 → area | `bom` | `master`, `formula` พร้อม row, `default`, `delete-master`, `delete-formula` หรือ `import-batch` พร้อม commands |
| production-v1 → area | `order` | `preview_doc_no`, `reserve_doc_no` ใช้ date และ expectedDocNo ตามขั้นตอน หรือ `save`, `edit`, `delete` ดู [ฟิลด์ของคำสั่ง](../src/server/production-v1.ts) |
| production-v1 → area | `report`, `receipt` | `action=save` พร้อม row |
| organic-documents → kind | `organic_raw_material_receiving`, `organic_extraction_temperature`, `organic_extraction_material_ledger`, `effervescent_material_ledger`, `wip_receiving_issuing` | [รูปแบบชีต](../src/server/organic-documents.ts) |
| packaging-documents → kind | `packaging_report`, `packing_summary` | [รายงานและใบสั่งแพ็ค](../src/server/packaging-documents.ts) |
| qc-documents → kind | `qc_organic_fertilizer`, `nc_reports`, `sample_submissions`, `sample_submission_log`, `lab_sample_receiving`, `qc_product_weight_check`, `material_receiving_inspection` | [ข้อมูลแยกตามแบบตรวจ](../src/server/qc-documents.ts) |

**ชีตสต็อก** ใช้ JSON `action=save_sheet` พร้อม `expected_revision, changes` และงวด `period` หรือชื่อชีตและปีของวัสดุลูกค้า การนำเข้าใช้ multipart/form-data แยก `import_preview` และ `import_confirm` ส่ง `file` และเพิ่ม `preview_token` ตอนยืนยัน รหัสวัตถุดิบและ WIP ใช้ฟิลด์พื้นฐานนี้ ส่วนวัสดุลูกค้า วัสดุคงเหลือ และวัตถุดิบมี `import_scope, report_year_be` ตามขอบเขตที่เลือก สินค้าสำเร็จรูปใช้ `import_scope, year_be, month` ดูเงื่อนไขฟิลด์เพิ่มเติมจาก handler แต่ละตัว

**หน้าที่ไม่มี Route Handler แยก** หน้า Audit งานแจ้งซ่อม เครื่องจักร งานช่าง รายงานซ่อม และหน้าสำรวจคลังไม่มี endpoint เฉพาะชื่อหน้า ดูแหล่งข้อมูลและขอบเขตใน [กฎธุรกิจ](BUSINESS_RULES.md) หน้าเพิ่ม แก้ไข และรายละเอียดใช้โมดูลเดียวกับหน้ารายการ

## `/api/platform-admin/factories`

อีเมลในตัวอย่างเป็นข้อมูลสมมติ ดูข้อกำหนดบัญชีจริงใน [กฎการลงทะเบียน](BUSINESS_RULES.md)

ทั้งสองเมธอดตรวจสิทธิ์ผู้ดูแลแพลตฟอร์มและใช้ `Cache-Control: no-store` ดู [Route Handler](../app/api/platform-admin/factories/route.ts)

| คำขอ | ผลสำเร็จ |
| --- | --- |
| GET | 200 พร้อม `{ ok: true, factories }` |
| POST | 201 พร้อม `{ ok: true, factory, jobId }` ยืนยันการลงทะเบียนและรับงานเข้าคิวเท่านั้น |

POST ต้องผ่านการตรวจ Origin และ CSRF ใช้ `Content-Type: application/json` ส่ง object ตาม [กฎข้อมูลโรงงาน](BUSINESS_RULES.md) ตัวอย่างรูปแบบข้อมูลสมมติ

```json
{"code":"EX-01","name":"โรงงานตัวอย่าง","adminEmail":"admin@example.com"}
```

ข้อผิดพลาดของทะเบียนส่ง `ok: false` และ `error` อาจมี `message` และ `field` เพิ่มเติม

| HTTP | ความหมาย |
| --- | --- |
| 400 | ข้อมูลไม่ผ่านการตรวจ |
| 403 | คำขอหรือสิทธิ์ไม่ผ่านการตรวจ |
| 409 | รหัสโรงงานซ้ำ |
| 415 | ชนิดข้อมูลไม่ใช่ JSON |
| 503 | บริการไม่พร้อม ให้ตรวจสถานะก่อนส่งซ้ำ |

ข้อผิดพลาดการยืนยันตัวตนอาจใช้รหัสตาม [ชั้นตรวจสิทธิ์](../src/server/platform-admin/authorization.ts) ดู [ข้อกำหนดความปลอดภัย](SECURITY.md)
