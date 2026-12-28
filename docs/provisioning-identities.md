# บัญชี PostgreSQL สำหรับงานสร้างโรงงาน

## เกณฑ์ปัจจุบันของ 0003 บนฐานร่วม

**A — สิ่งจำเป็นต่อการแยกข้อมูล** ใช้ [การตรวจสิทธิ์จริง](https://www.postgresql.org/docs/18/functions-info.html) กับ Worker, Provisioner, login ทั้งสอง, owner, app และ login รายโรงงาน [เงื่อนไขร่วม](../src/server/factory-runtime/public-access.ts) อนุญาตการค้นชื่อผ่าน PUBLIC บน schema public ของ pg_database_owner เท่านั้นสำหรับกรณียกเว้นนี้ ปฏิเสธ CREATE, สิทธิ์ให้ต่อ, grant ตรงถึง role ที่ป้องกันและผู้สร้างวัตถุที่ไม่อยู่ในขอบเขตเจ้าของหรือ cloudsqlsuperuser ตาม ACL เดิม ตรวจตารางและ view, สิทธิ์รายคอลัมน์, sequence และ EXECUTE ของ routine ทุกชนิดรวม SECURITY DEFINER โดยไม่เชื่อชื่อฟังก์ชันหรือพึ่ง search_path อย่างเดียว

คงการห้ามเข้า schema อื่น การตรวจสมาชิกและสิทธิ์ตารางทะเบียนตามแต่ละ migration Worker หลัง 0008 ใช้เฉพาะ API ที่ตรวจไว้และสิทธิ์อ่านที่กำหนด ห้าม routine พิเศษที่ Worker เรียกได้เพิ่มใน platform_admin การตรวจในแอปเป็นการหยุดงานเมื่อพบสิทธิ์เกิน ไม่ป้องกัน DBA จากการให้สิทธิ์ใหม่ภายหลัง จึงต้องคงการควบคุม DDL และ grant ของฐานร่วม โดยเฉพาะ [EXECUTE เริ่มต้นของฟังก์ชันใหม่](https://www.postgresql.org/docs/18/sql-createfunction.html) และตรวจซ้ำเมื่อ ACL หรือวัตถุเปลี่ยน

**B — เงื่อนไขเดิมที่เกินความจำเป็น** ไม่ต้องถอน USAGE จาก PUBLIC ไม่ต้องให้ USAGE ทดแทนแก่ 12 บัญชี และไม่บังคับว่าต้องมีแถว ADMIN โดยตรงถ้าเครื่องยนต์ยืนยันอำนาจที่มีผลจริง รายงาน `required_edges` นับแถวตรงที่ตรงเงื่อนไขเท่านั้น ตรวจ `can_admin=true`, `can_set=false`, `inherited=false` และไม่มีสมาชิกอื่นก่อน 0003 ตรวจ `worker_public_create=false`, `worker_public_objects=0`, `worker_public_execute=0` และ `worker_public_definers=0` ใน [รายงาน](../scripts/release/0003-impact.sql) ค่า `worker_public_usage=true` โดยลำพังไม่ใช่เหตุให้แก้สิทธิ์

ต้องมี [ADMIN สำหรับมอบ Worker](https://www.postgresql.org/docs/18/sql-grant.html) ให้ Worker login ในขั้น GRANT เท่านั้น ห้ามส่ง ADMIN ไปที่ login หรือเว็บ ถ้ามีแถวตรงของ bootstrap ต้องเป็น ADMIN TRUE, INHERIT FALSE, SET FALSE เท่านั้น ถ้าไม่มีแถวตรง ผลตรวจ effective ADMIN เป็นเพียงเงื่อนไขก่อนลองมอบ 0003 ต้องมอบและตรวจคู่ SET TRUE, INHERIT FALSE, ADMIN FALSE จริงก่อน COMMIT ความล้มเหลวต้องยกเลิกธุรกรรม ไม่เพิ่มสิทธิ์และไม่ถอน ADMIN ที่ grant ต่อเนื่องพึ่งพา

ในเครื่อง PostgreSQL 18.6 ใช้เส้นทางมีแถวตรง ผลของ Cloud SQL ที่แสดง ADMIN โดยไม่มีแถวตรงยังไม่ได้พิสูจน์ Sandbox ON HOLD และการใช้ 0003 ใน Production ยัง BLOCKED ดู [ผลทดสอบ](../handoffs/CURRENT.md)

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
