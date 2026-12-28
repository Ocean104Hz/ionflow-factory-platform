# Part 4 — การเตรียมสิทธิ์ก่อน 0003

> **ประวัติการวิเคราะห์รุ่นเดิม** ห้ามนำตัวอย่างแก้ PUBLIC หรือ membership ด้านล่างไปใช้เป็นขั้นตอนปัจจุบัน ดู [เกณฑ์ใหม่](provisioning-identities.md) ที่คง ACL เดิม

28 ธันวาคม 2026 • [ผลตรวจฐานจริง](release-verification.md) • [นโยบาย Job](provisioning-identities.md) • [Migration ที่ยังไม่ได้ใช้](../migrations/platform/0003_factory_provisioning_gateway.up.sql)

**BLOCKED** ยังไม่อนุมัติการเปลี่ยนสิทธิ์ การใช้ migration หรือการเปิดระบบ ให้คง flags ทั้งสองเป็น false ไม่มีการแก้ 0003, 0001 หรือ 0002 และไม่จัดเตรียมสิทธิ์ให้เว็บเพิ่ม

ดู [รายการบัญชีทั้ง 12 และผู้มอบที่เสนอ](0003-change-list.md) จากการตรวจเพิ่มเติมเวลา 07:01–07:03 น. รายการเดิมด้านล่างแสดงผลการประเมินครั้งแรก

## ผลอ่านจริงและขอบเขต

ตรวจช่วง 06:21–06:25 น. เวลาไทย ผ่าน proxy ที่ตรวจ process, พอร์ตและ instance แล้ว เป้าหมาย `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน `production` PostgreSQL 18.7 ใช้ pg เดิม ส่งเฉพาะ SELECT/CTE ตาม [รายงาน 0003](../scripts/release/0003-impact.sql) และตรวจ ACL ประกอบใน session แยกของ platform_admin_app, foliar_fertilizer_app และ ionflow_sales_hub_owner ตรวจ database, version, session_user, current_user, schema และ transaction_read_only=on ก่อนอ่าน ใช้ REPEATABLE READ READ ONLY และจบด้วย ROLLBACK ผลเป็นภาพคนละช่วงเวลาสั้น ๆ ไม่ได้อ่านแถวธุรกิจหรือเข้าสู่ระบบด้วย bootstrap

| เงื่อนไข | ผล |
|---|---|
| Worker | NOLOGIN และ NOINHERIT ตามสัญญา ไม่พบสมาชิกเข้าออกใน pg_auth_members ไม่พบบัญชีใหม่สามตัวของ 0003 เว็บไม่เป็นสมาชิก |
| Bootstrap → Worker | pg_has_role แบบ MEMBER, SET, USAGE เป็น false แบบ MEMBER WITH ADMIN OPTION เป็น true แต่พบแถวตรง ADMIN TRUE, INHERIT FALSE, SET FALSE จำนวน 0 จากที่ต้องมี 1 |
| schema public | เจ้าของ pg_database_owner ให้ USAGE แก่ PUBLIC และไม่ให้ CREATE ผ่าน PUBLIC มีสิทธิ์แยกนอกเจ้าของและ PUBLIC สองรายการ ต้องเก็บไว้ ไม่มี schema อื่นนอกระบบที่มอบสิทธิ์ผ่าน PUBLIC ตามเกณฑ์ตรวจ |
| วัตถุและการพึ่งพา | พบ 0 relations, types, routines, operators, extension ใน public และไม่พบ default ACL เฉพาะ schema, dependency ที่อ้าง namespace หรือ search_path ที่ระบุ public ในการตั้งค่า role/database ที่ตรวจ |
| บัญชีที่อาจได้รับผล | 12 LOGIN ที่มี CONNECT และไม่มีเส้นทางรับ USAGE อื่นตาม ACL ได้แก่ app และ owner ของ Foliar และ Hub, platform_admin_app และอีก 7 บัญชีที่รายงานเป็นยอดรวม มีอีก 10 NOLOGIN ที่ไม่ขึ้นต้น pg_ มี USAGE ปัจจุบัน รวม Worker ด้วย จำนวนนั้นไม่ใช่ยอดที่จะเสียสิทธิ์ทั้งหมด |
| ขอบเขตฐาน | การแก้ membership มีผลทั้ง instance พบฐานอื่นที่อนุญาตการเชื่อมต่ออีก 2 ฐาน ไม่นับ template ไม่ได้เชื่อมฐานอื่น การแก้ ACL ของ schema public มีผลในฐาน production เท่านั้น |

ตัวเลขบัญชีเป็นการประเมินจากสิทธิ์ ไม่ใช่จำนวนผู้ใช้พร้อมกันหรือหลักฐานว่าจำเป็นต้องใช้ public ทุกบัญชี ยังต้องตรวจ group role, SET ROLE, SQL แบบ dynamic, default search_path, pool, งานภายนอก, การติดตั้ง extension และบัญชีที่สร้างในอนาคตกับเจ้าของระบบ

## ผลกระทบต่อสองระบบ

| runtime | USAGE schema ตัวเอง | SELECT ที่ตรวจจาก ACL | CREATE ใน schema ตัวเอง | USAGE/CREATE ของอีกระบบ | Worker |
|---|---|---|---|---|---|
| foliar_fertilizer_app | มี | app_modules | ไม่มี | ไม่มี | ไม่เป็นสมาชิก |
| ionflow_sales_hub_app | มี | factory_orders | ไม่มี | ไม่มี | ไม่เป็นสมาชิก |

ทั้งสอง runtime ไม่มี CREATE บน public และได้ USAGE ผ่าน PUBLIC ตรวจ catalog ผูก dependency และค้นการอ้าง public ใน routines ของ foliar_fertilizer, ionflow_sales_hub, platform_admin และ shared ไม่พบจุดที่ตรวจจับได้ ตรวจ [pool ของ Foliar](../src/server/database/database.ts), [สิทธิ์](../src/server/auth/access-repository.ts), [Stock](../app/api/stock/_lib/stock-write-database.ts) และ `src/server/prisma.ts` ใน Hub ซึ่งระบุ schema ของ Hub ค้น app, src และ SQL ที่เกี่ยวข้อง ไม่พบการระบุ public โดยตรงในส่วนที่ตรวจ ไม่มีหลักฐานว่าต้องให้สิทธิ์ใหม่แก่สองแอปเพื่อใช้ตารางเดิม แต่ยังไม่ยืนยันทุกเส้นทางบนฐานจริง

## วิธีเตรียมการเปลี่ยนแปลงสำหรับ DBA

1. ยืนยันผู้อนุมัติและผู้ดำเนินการแยกตามสิทธิ์ บันทึก ACL, owner, grantor, role memberships และสิทธิ์ที่ได้จริงก่อนเริ่ม ตรวจประวัติ 0001–0002, คิว, backup/PITR และทดสอบ restore แยกบน 18.7 เก็บรายการผู้ใช้ที่ต้องคงสิทธิ์และเหตุผลในพื้นที่ควบคุม ห้ามเดาจากจำนวน 12 บัญชี หยุดหากมีผู้ใช้ที่ยังไม่ได้ประเมิน
2. ใช้ session ที่ได้รับอนุญาตตรวจรายงานเดิมซ้ำโดยเฉพาะ pg_auth_members และ grantor ยืนยันว่าผู้มอบสิทธิ์ทำได้โดยไม่สร้างวงจรหรืออาศัยการมอบให้ตัวเอง ถ้าผลต่างจาก session เดิมหรือ Cloud SQL ไม่อนุญาต ให้หยุดให้ DBA ตรวจข้อจำกัด ห้ามเพิ่ม superuser, CREATEROLE, cloudsqlsuperuser หรือให้เว็บรับบทบาท Job
3. ซ้อมสองการเปลี่ยนแปลงบนฐานที่กู้คืนก่อน SQL ด้านล่างเป็นตัวอย่างเพื่อทบทวนเท่านั้น ใช้ผู้มอบที่มีสิทธิ์ตรงกับงาน แยกธุรกรรมถ้าต่างผู้มอบ เปิดโหมดหยุดเมื่อผิดพลาด คง ROLLBACK ในการซ้อม ไม่ใช้ SQL นี้กับ Production ตามสิทธิ์รอบปัจจุบัน

### Worker membership

ถ้ามีแถวที่ถูกต้องเพียงหนึ่งแถวและไม่มีทางรับสิทธิ์อื่น ให้ข้ามการเปลี่ยนแปลง ถ้าไม่มีแถวและตรวจสิทธิ์ผู้มอบแล้วจึงพิจารณารูปแบบนี้ ถ้าพบ grant อื่นหรือมีผู้รับเพิ่มให้หยุดตรวจที่มา ไม่แก้ทับ

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
GRANT platform_provisioning_worker TO platform_bootstrap_admin
  WITH ADMIN TRUE, INHERIT FALSE, SET FALSE;
-- Inspect the role report in this transaction before ending the rehearsal.
ROLLBACK;
```

ตรวจ required_edges=1, all_edges=1, can_admin=true, can_set=false, inherited=false, web_member=false, worker_attributes_ok=true ก่อน 0003 การเป็นสมาชิกโดยตรงในทิศนี้ต่างจากการให้ Worker แก่ *_login ที่ 0003 จะสร้างภายหลัง ลำดับหลังต้องใช้ SET TRUE, ADMIN FALSE, INHERIT FALSE เท่านั้น ตรวจตาม [GRANT](https://www.postgresql.org/docs/18/sql-grant.html), [pg_auth_members](https://www.postgresql.org/docs/18/catalog-pg-auth-members.html) และ [pg_has_role](https://www.postgresql.org/docs/18/functions-info.html)

### สิทธิ์ schema public

สิทธิ์ผ่าน PUBLIC ยังอยู่เมื่อถอนเฉพาะราย ดู [REVOKE](https://www.postgresql.org/docs/18/sql-revoke.html) การเปลี่ยน search_path อย่างเดียวไม่ผ่านเงื่อนไข has_schema_privilege ของ [Job](../src/server/platform-admin/provisioning/job-identity.ts) และ 0003

ให้เจ้าของ schema หรือผู้ได้รับมอบหมายตรวจผู้ใช้ที่จำเป็นต้องรักษา USAGE และให้เป็นรายบทบาทก่อนถอนส่วนกลางในธุรกรรมเดียว ห้ามรวม Worker, Provisioner, *_login หรือบทบาทที่ส่งสิทธิ์ถึงบัญชีเหล่านั้น ไม่ให้ CREATE หรือสิทธิ์ตารางเพิ่ม ตัวอย่างนี้ใช้ชื่อสมมติในฐานชั่วคราวเพียงรายเดียว ห้ามใช้เป็นรายชื่อจริง

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
GRANT USAGE ON SCHEMA public TO fixture_consumer;
REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT;
-- Recheck all affected roles, including inherited access, before ending the rehearsal.
ROLLBACK;
```

รันเฉพาะ SELECT ในรายงานเมื่อตรวจภายใน transaction ที่ยังไม่จบ อย่าซ้อนทั้งไฟล์ที่มี BEGIN/ROLLBACK ต้องได้ public_usage=false, public_create=false, other_public_schemas=0 ตรวจผู้รับทดแทนและผู้ใช้ที่ไม่ได้รับอนุมัติเทียบรายการเดิม ตรวจว่า Worker ไม่มี USAGE/CREATE นอก platform_admin และไม่มี CREATE ใน platform_admin ห้ามใช้ REVOKE ALL หรือ CASCADE

### ยืนยันและกู้คืน

- หลังซ้อมแบบยืนยันผลบนสำเนาที่ทิ้งได้ ให้เปิด connection ใหม่ทั้งสองแอปและทุกงานที่พึ่งพา ไม่ใช้ผลจาก pool เก่า ยืนยัน login, เมนู Foliar, อ่าน stock และคำสั่งผลิต, readiness ของ Hub, event, เอกสาร, ข้อห้ามข้าม schema และผู้ใช้ public ที่ต้องคงไว้ รออนุมัติเฉพาะก่อนทดสอบการเขียนหรือบริการจริง
- ตรวจ [preflight](../scripts/release/platform-preflight.sql) ใน session ของ platform_bootstrap_admin ที่ได้รับอนุญาตหลังแก้สองจุด ต้องผ่านก่อนเสนอใช้ 0003 แล้วจึงตรวจ login แยกและ [ลำดับ 0004–0008](release-verification.md) ชุดตรวจ production รอบนี้ไม่ได้รัน preflight ด้วย bootstrap
- หากเงื่อนไขใดล้มเหลวก่อน commit ให้ ROLLBACK ถ้าสถานะ commit ไม่ชัด ให้หยุดและอ่าน ACL/สมาชิกซ้ำจาก session ใหม่ ห้ามส่งคำสั่งซ้ำโดยเดา
- หากเปลี่ยนสิทธิ์ไปแล้วก่อน 0003 และต้องย้อน ให้ใช้ grantor เดิมทำตามแผนที่อนุมัติ คืนเฉพาะ ACL ที่เปลี่ยนจาก snapshot และถอนเฉพาะ membership ที่สร้างรอบนี้ด้วย RESTRICT ตรวจ dependent grants ก่อนเสมอ หาก 0003 หรือขั้นถัดไปถูกใช้แล้ว ห้ามเปิด PUBLIC กลับหรือถอนสมาชิกแบบเหมารวม ให้หยุด Job คง flags ปิดและเสนอ forward fix ที่ไม่เปิด schema ให้ Job

## หลักฐานการซ้อม

[ชุดทดสอบ](../scripts/0003-impact.postgres.test.mjs) ใช้ [fixture เดิม](../scripts/fixtures/job-identities.mjs) บน PostgreSQL 18.6 ชั่วคราว ไม่รัน 0001/0002 ซ้ำ ทดสอบการปฏิเสธเมื่อไม่มีแถว, SET/INHERIT ผิดหรือมีสมาชิกเพิ่ม, rollback, ผลของการถอนเฉพาะราย, การตรวจ view จำลองที่พึ่งพา public, การสูญเสียสิทธิ์และการคงสิทธิ์เฉพาะผู้ใช้จำลอง แล้วใช้ 0003 เดิมและตรวจ login แยกทั้งคู่ ตรวจสิทธิ์ของสองแอปกับตารางตัวอย่าง ไม่ทดแทนระบบ Cloud SQL จริงหรือการกู้คืนบน 18.7

PASS 20/20 ตาม Node runner รวม parent tests และ gateway ที่ใช้ fixture ร่วมกัน ESLint ผ่านเฉพาะไฟล์ที่แก้

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/0003-impact.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs
node node_modules/eslint/bin/eslint.js scripts/0003-impact.postgres.test.mjs scripts/fixtures/job-identities.mjs
```
