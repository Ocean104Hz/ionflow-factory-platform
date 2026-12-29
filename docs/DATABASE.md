# ฐานข้อมูลแพลตฟอร์ม

## เส้นทางเข้าฐานของโมดูลธุรกิจ • รอตรวจทาน

ดู [Factory Context](MULTI-TENANT.md) ก่อนเลือกทางเข้า ส่วนด้านล่างยังเป็นข้อมูลอ้างอิงเป้าหมายเดิม

| สถานะ | เลือกเมื่อ | ทางเข้าจริงและข้อจำกัด |
| --- | --- | --- |
| IMPLEMENTED | handler ที่ dispatcher เรียก | [getFactoryDatabasePool](../src/server/auth/access-repository.ts) และ [stock writer](../app/api/stock/_lib/stock-write-database.ts) เช็ก businessContext ก่อน legacy pool การเรียก helper นอก dispatcher เพียงอย่างเดียวไม่ยืนยัน tenant |
| IMPLEMENTED | ต้องใช้ session ที่มี client อยู่แล้ว | [withFactorySession](../src/server/factory-runtime/routing.ts) ให้ client และ schema ผ่าน callback ใช้ client เดิมทั้งงาน [withFactoryRead](../src/server/factory-runtime/read.ts) แจก ReadSource สำหรับ Dashboard และ Hub orders |
| IMPLEMENTED | เชื่อมต่อฐานรายโรงงาน | [activeFactory](../src/server/factory-runtime/admin.ts) และ [factory-naming](../src/server/platform-admin/provisioning/factory-naming.ts) ผูก UUID กับ registry, job และชื่อที่คำนวณได้ [secret](../src/server/factory-runtime/secret.ts) และ [connection](../src/server/factory-runtime/connection.ts) ใช้ runtime login ของโรงงาน |
| IMPLEMENTED | ตั้งสิทธิ์ใน transaction | [membership](../src/server/factory-runtime/membership.ts) ตรวจ connection แล้ว SET LOCAL ROLE ให้ app และใช้ SQL ที่ระบุ schema จาก server ส่วน [business](../src/server/factory-runtime/business.ts) ตั้ง search_path มี schema รายโรงงาน ตรวจ active job ก่อนเปิด client จัดคิว query บน client เดียว และปิดเมื่อจบ request |
| LEGACY EXCEPTION | ใช้ repository รุ่นเดิมร่วมกับ Foliar | businessSql แปลง qualifier และ literal รูปแบบที่รองรับใน SQL ที่เชื่อถือได้เท่านั้น ไม่แตะค่าพารามิเตอร์และปฏิเสธชื่อที่เหลืออยู่ กลไกนี้ไม่ใช่ตัวแยกไวยากรณ์ ห้ามขยาย regex เพื่อรองรับ input จาก client |

**REQUIRED** สำหรับ SQL ใหม่ ใช้ identifier ที่ผ่านการตรวจจาก server ตามตัวอย่าง [Dashboard](../src/server/dashboard.ts) และ bind ค่าข้อมูลด้วย `$1` เป็นต้น ใช้ transaction boundary เดิม ส่ง client เดิมไปทุกขั้น รวม audit และการใช้เลข ห้าม pool.query แยกคำสั่งภายในงานที่ต้อง commit พร้อมกัน ห้ามเริ่ม transaction ซ้อนหรือใช้ pool จาก context อื่น หาก COMMIT ไม่แน่นอนให้ตรวจผลด้วย identity เดิมก่อนลองใหม่

**REQUIRED** งาน provisioning ใช้ [FactoryDatabaseExecutor](../src/server/platform-admin/provisioning/database-executor.ts) แยกจาก runtime ตรวจ [contract](../src/server/platform-admin/provisioning/database-contract.ts) และ [Template](FACTORY-TEMPLATE.md) ไม่ให้ web ใช้สิทธิ์สร้าง role/schema ดู [Migration Rules](MIGRATION-RULES.md) ก่อนแก้ฐาน

## สภาพแวดล้อมอ้างอิง

ข้อมูลสำหรับตรวจสอบเป้าหมายก่อนทำงาน การระบุชื่อระบบที่นี่ไม่ได้ให้สิทธิ์เข้าถึงหรือแก้ไข

| รายการ | ค่า |
| --- | --- |
| Central data project | ionflow-data-prod |
| Cloud SQL instance | ionflow-data-prod:asia-southeast3:ionflow-central-postgres |
| Database | production |
| Platform schema | platform_admin |
| Existing factory schema | foliar_fertilizer |
| Platform runtime role | platform_admin_app |
| Platform owner | platform_admin_owner (NOLOGIN) |
| Bootstrap role | platform_bootstrap_admin (privileged, never web runtime) |
| Local proxy | 127.0.0.1:5433 |
| Intended Cloud Run socket | /cloudsql/ionflow-data-prod:asia-southeast3:ionflow-central-postgres, port 5432 |
| Firebase project | ionflow-central-identity |
| Existing factory Cloud project | ionflow-foliar-fertilizer |

Environment keys: PLATFORM_DB_INSTANCE_CONNECTION_NAME, PLATFORM_DB_HOST, PLATFORM_DB_PORT, PLATFORM_DB_NAME, PLATFORM_DB_SCHEMA, PLATFORM_DB_USER, PLATFORM_DB_PASSWORD

ดูชื่อตัวแปรใน `.env.example` ส่วนงาน worker ใช้ `PROVISIONING_DB_` และ `SCHEMA_PROVISIONER_DB_` แยกกัน ดู [บัญชีสำหรับงาน provisioning](provisioning-identities.md)

## ขอบเขตข้อมูล

ทะเบียนกลางเชื่อมโรงงานกับค่าการเชื่อมต่อและงานผ่านรหัสโรงงาน ข้อมูลปฏิบัติการอยู่ใน schema ของแต่ละโรงงาน ดูรายชื่อตารางและผลที่ยืนยันใน [สถานะ](STATUS.md)

## Migration

- [0001](../migrations/platform/0001_platform_registry.up.sql) สร้างทะเบียน และ [0002](../migrations/platform/0002_provisioning_permissions.up.sql) กำหนดสิทธิ์ worker ห้ามรันซ้ำ
- [0003](../migrations/platform/0003_factory_provisioning_gateway.up.sql) กำหนดทางเข้า provisioner และ [0004](../migrations/platform/0004_provisioning_job_recovery.up.sql) จำกัดการเปลี่ยนสถานะงานผ่านฟังก์ชันที่ตรวจรอบงาน
- แยก migration ของแพลตฟอร์มจาก [เทมเพลตโรงงาน](factory-template-review.md) เมื่อพบ checksum หรือโครงสร้างไม่ตรง ให้หยุดและตรวจตาม [คู่มือกู้คืน](factory-database-recovery.md)

ตรวจ [ข้อกำหนดการเปลี่ยนฐานข้อมูล](../AGENTS.md) ก่อนดำเนินการทุกครั้ง
