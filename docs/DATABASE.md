# ฐานข้อมูลแพลตฟอร์ม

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
