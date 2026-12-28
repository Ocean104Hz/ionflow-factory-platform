# บัญชี PostgreSQL สำหรับงานสร้างโรงงาน

วันที่ 28 ธันวาคม 2026 [ตรวจผลกระทบ 0003](0003-remediation.md) บน PostgreSQL 18.7 แบบอ่านอย่างเดียวและซ้อมบน 18.6 ชั่วคราว รายละเอียดการตรวจรอบวันที่ 26 ธันวาคมด้านล่างเป็นประวัติ
**ยังไม่ได้ใช้ 0003 บน Cloud SQL** และยังคงปิดการสร้างโรงงานอัตโนมัติ

เอกสารนี้อธิบายผลรอบ 0003 รุ่น Worker ปัจจุบันต้องใช้ [0004 และสิทธิ์คิวงาน](provisioning-job-recovery.md) ต่อจาก 0003 เพื่อถอนสิทธิ์เขียนโดยตรงและตรวจการเรียกฟังก์ชันแทน

| ตัวแปรใน Job | บัญชีที่ล็อกอิน | บทบาท NOLOGIN ที่ใช้ใน transaction |
|---|---|---|
| `PROVISIONING_DB_USER` | `platform_provisioning_worker_login` | `platform_provisioning_worker` |
| `SCHEMA_PROVISIONER_DB_USER` | `platform_schema_provisioner_login` | `platform_schema_provisioner` |

## ขอบเขตสิทธิ์

- บัญชีล็อกอินทั้งสองเป็น NOINHERIT ไม่มี CREATEROLE และไม่ได้รับ CREATE บนฐานข้อมูล
  สมาชิกแต่ละคู่ใช้ SET TRUE, INHERIT FALSE, ADMIN FALSE การสร้างด้วย PASSWORD NULL
  ทำให้ยังใช้รหัสผ่านไม่ได้ ต้องจัดเตรียม secret แยกกันนอก Git และนอก migration
- `job-identity.ts` ตรวจ session_user, current_user, คุณสมบัติ role, สมาชิกและสิทธิ์ schema ก่อน
  SET LOCAL ROLE แล้วตรวจตัวตนอีกครั้ง Worker ต้องมีสิทธิ์ตารางและคอลัมน์ตรงกับ 0002
  รวมถึงไม่มีสิทธิ์อ่าน platform_admins หรือมอบสิทธิ์เหล่านั้นต่อ
- Gateway สลับจาก provisioner ไปเป็น owner ของโรงงานที่สร้าง แล้วระบุ provisioner อีกครั้ง
  การใช้ RESET ROLE อาจย้อนกลับไปที่บัญชีล็อกอิน ดู [SET ROLE ใน PostgreSQL 18](https://www.postgresql.org/docs/18/sql-set-role.html)
  และ [การเป็นสมาชิก role](https://www.postgresql.org/docs/18/role-membership.html)
- Provisioner มี CREATEROLE และ CREATE บนฐาน production และสลับผ่านสายสมาชิกไปยัง owner
  ของโรงงานที่สร้างได้ จึงยังเป็นบัญชีสิทธิ์สูง การแยก pool ไม่แยก process
  ถ้า Job เดียวรับทั้งสอง secret ผู้ที่ควบคุม process นั้นอาจเข้าถึงทั้งคู่ได้
  เก็บ secret ทั้งสองไว้เฉพาะงานที่เชื่อถือได้ ห้ามส่งให้เว็บหรือเก็บรหัสผ่านลง registry
- `job-pools.ts` ปฏิเสธ Cloud Run service ที่มี K_SERVICE และรับ socket เฉพาะเมื่อมี
  CLOUD_RUN_JOB ตาม [Cloud Run container contract](https://docs.cloud.google.com/run/docs/container-contract)
  ตัวแปรเหล่านี้เป็นการตรวจการตั้งค่า การควบคุมสิทธิ์เข้าถึง secret ต้องทำแยกที่ระบบ deployment
  ในเครื่องรับเฉพาะ proxy 127.0.0.1 พอร์ต 5433 ค่าใน .env.example เป็นตัวอย่างสำหรับ Job
  ห้ามใช้การอนุญาตด้วยตัวแปรสภาพแวดล้อมแทนการตรวจ instance ที่ proxy เชื่อมอยู่

## สถานะปลายทางและแผนใช้งาน

ตรวจข้อมูลด้วยคำสั่งอ่านอย่างเดียว

```powershell
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod --format="value(connectionName,databaseVersion,state,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled)"
gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=2 --format="table(status,type,endTime)"
```

ผลตรงกับ `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` สถานะ RUNNABLE รุ่น POSTGRES_18
เปิด backup และ PITR สำรองอัตโนมัติสำเร็จสองครั้งล่าสุด ณ เวลาตรวจ ครั้งล่าสุดสิ้นสุด
2026-12-25 17:29:44 UTC ยังไม่ได้ทดสอบ restore และข้อมูลนี้ไม่ยืนยันสิทธิ์ภายใน PostgreSQL

1. ก่อนใช้จริง ตรวจ proxy หรือช่องทางที่ได้รับอนุญาต ฐาน `production`, schema `platform_admin`,
   session และ current user `platform_bootstrap_admin` รวมทั้งประวัติ 0001/0002 และการไม่มี 0003
   ตรวจ backup ใหม่ แผนกู้คืน สิทธิ์ ADMIN ของ bootstrap ต่อ worker และสิทธิ์มอบ CONNECT/CREATE
   รอบนี้ไม่พบช่องทาง bootstrap ที่ตรวจยืนยันได้ จึงยังไม่ได้ทำ SQL preflight บน production
2. ตรวจ PUBLIC และสิทธิ์ข้าม schema ก่อน หากมี USAGE หรือ CREATE ที่ไม่ควรได้ ให้หยุดประเมิน
   ผลกระทบกับโรงงานเดิม ห้ามถอนสิทธิ์ส่วนกลางอัตโนมัติ ไม่รัน 0001 หรือ 0002 ซ้ำ
3. เมื่อผ่านเงื่อนไขแล้วใช้ `migrations/platform/0003_factory_provisioning_gateway.up.sql`
   ด้วย bootstrap เท่านั้น ไฟล์มี transaction และตรวจเงื่อนไขก่อนและหลัง ออกแบบให้หยุดหากพบชื่อซ้ำ
   หากล้มก่อน COMMIT ให้ rollback หากขาดการเชื่อมต่อตอน COMMIT ต้องตรวจ role และสมาชิกก่อนตัดสินใจ
   ห้ามสร้างทับหรือลบ role เดิม หากพบปัญหาหลัง commit ให้ปิดงาน ระงับการเข้าถึงบัญชีใหม่ผ่าน
   ผู้ดูแลที่ได้รับอนุญาต ตรวจ dependency และจัดทำ migration แก้ไขเพิ่มเติม
4. หลังใช้จริงตรวจ pg_roles และ pg_auth_members ทั้งสองคู่ จัดเตรียม secret แยกให้ Job
   ยืนยันการล็อกอินและ SET LOCAL ROLE แบบอ่านอย่างเดียว ตรวจหลัง rollback และตรวจการปฏิเสธข้ามบทบาท
   คง FACTORY_PROVISIONING_ENABLED=false และ manifest REVIEW_REQUIRED จนผ่านการทดสอบครบวงจร

## การทดสอบที่รันในเครื่อง

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/factory-template.unit.test.mjs scripts/job-database.unit.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target es2017 --lib esnext,dom --module esnext --moduleResolution bundler --allowImportingTsExtensions --types node src/server/platform-admin/provisioning/database-executor.ts src/server/platform-admin/provisioning/provisioning-repository.ts src/server/platform-admin/provisioning/provisioning-completion.ts
node node_modules/eslint/bin/eslint.js src/server/platform-admin/provisioning/job-identity.ts src/server/platform-admin/provisioning/job-pools.ts src/server/platform-admin/provisioning/provisioner-connection.ts src/server/platform-admin/provisioning/provisioning-database.ts src/server/platform-admin/provisioning/database-gateway.ts scripts/factory-gateway.postgres.test.mjs scripts/fixtures/factory-postgres.mjs scripts/fixtures/job-identities.mjs scripts/job-database.unit.test.mjs
```

PASS 20/20 รวมชุดหลักและกรณีย่อย ไม่มีข้าม TypeScript และ ESLint เฉพาะไฟล์ที่เกี่ยวข้องผ่าน
fixture จำลองตารางและ grant เดิมโดยไม่รัน 0001/0002 ใช้ 0003 จริง ตรวจการปฏิเสธ bootstrap ผิดตัว
สิทธิ์เกิน PUBLIC และการรันซ้ำ จากนั้นใช้ SCRAM บนพอร์ตสุ่มด้วยบัญชีชั่วคราวสองบัญชี
Gateway ใช้ pool ทดสอบกับชุด SQL ที่ตรึง hash ไว้ การเลือก proxy และ socket ทดสอบด้วยข้อมูลจำลอง
ยังไม่ได้ทดสอบการเชื่อมต่อ socket บน Cloud Run หรือการทำงาน Worker ครบวงจร
