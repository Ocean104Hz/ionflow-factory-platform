# Part 4 — ผลตรวจและเงื่อนไขก่อนเปิดใช้งาน

## Platform 0009 • แยกการเปิดโรงงานจากการอนุมัติ Hub

- **Production BLOCKED** Cloud SQL Proxy ที่ 127.0.0.1 พอร์ต 5433 ไปยัง ionflow-data-prod / asia-southeast3 / ionflow-central-postgres ฐาน production PostgreSQL 18.7 ตรวจด้วย platform_admin_app ใน REPEATABLE READ READ ONLY แล้ว ROLLBACK พบ cloud_operation ของ 0008 ไม่พบ factory_hub_link หรือ hub_status ไม่มีตาราง migration ใน platform_admin อ้างหลักฐาน 0003–0008 ด้านล่างประกอบ พบ BIO-01 PROVISIONING มีงาน PENDING attempt 0 และ audit อ้างถึง Job ID กับ Admin UID หนึ่งรายการ ไม่พบงานที่กำลังทำหรือจบแล้ว
- **ก่อนใช้จริง** บัญชีเว็บ SET ROLE platform_admin_owner ไม่ได้ ต้องมี session ของ platform_bootstrap_admin และผลกู้คืนที่ครอบคลุม registry, roles, ACL, audit และงานค้าง ณ 0008 สำเนา 0002 เดิมไม่ครอบคลุม ยืนยันช่วงหยุดคิวก่อนล็อกตารางงาน ACCESS EXCLUSIVE ตรวจสิทธิ์ owner ฟังก์ชันและ trigger ประวัติ งานค้างและข้อมูลเทียบกับสำเนาอีกครั้ง ใช้เฉพาะ [0009](../migrations/platform/0009_independent_hub_activation.up.sql) ด้วย psql -X -v ON_ERROR_STOP=1 -f ใน session ที่ตรวจแล้ว ห้ามรัน platform-upgrade.mjs รุ่น 0003–0008 ซ้ำ
- **หลังใช้** ตรวจ session ใหม่เทียบ Job ID, UID, audit, attempt, สถานะ, config และสิทธิ์ Foliar กับ snapshot ก่อนหน้า ตรวจ hub_status เริ่ม DISCONNECTED และ API ใหม่ให้สิทธิ์เฉพาะ Worker ที่ SET ROLE ตรวจว่า API เก่าถูกถอนจาก Worker หากผิดก่อน commit ให้ rollback หากผล commit ไม่ชัดให้ตรวจ catalog จาก session ใหม่ก่อนแก้ต่อ คง Worker ปิดไว้และใช้ forward fix หลัง commit
- **PASS ในเครื่อง** PostgreSQL 18.7 ชั่วคราว ทดสอบ DDL กับคิว PENDING จำลองและ audit ตรวจค่าเดิม ซ้อม rollback แล้ว apply/verify บนฐานชั่วคราว ทดสอบหลาย worker, stale lease, กู้คืน, admin login ก่อนเชื่อม Hub, ปฏิเสธข้ามโรงงาน และเชื่อมซ้ำหลังการอนุมัติ 17/17 อีก 10/10 สำหรับ Job config, Login, Foliar และ API ด้วยบริการจำลอง ยังไม่ทดสอบ Cloud จริง
- คำสั่งทดสอบเมื่อ PG18_BIN ชี้ไปที่ bin ของ 18.7

```powershell
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/provisioning-worker.postgres.test.mjs
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-isolation=none --test-name-pattern="^(activation |provisioning arguments|login |scoped order POST|outbox GET|business module requests)" scripts/cloud-jobs.unit.test.mjs scripts/factory-login-boundary.unit.test.mjs
```

## 30 ธ.ค. 2026 • แก้ export ของ Pending Packing บน fd27c8b

- **PASS** [service](../src/server/production-pending-packing.ts) คืนการบันทึกและยกเลิก movement จาก 93c3b28 พร้อมเว้นบรรทัดใหม่ระหว่างแก้ใบสั่ง ใช้ transaction และ client ของผู้เรียก ตรวจ import ด้วย Node, ตรวจ TypeScript เฉพาะ service และผู้เรียก 6 ไฟล์, focused ESLint และ `git diff --check` ผ่าน ยังไม่ได้รัน Production Build หลังแก้
- **PASS 19/19** [Gateway](../scripts/factory-gateway.postgres.test.mjs) บน PostgreSQL 18.7 ชั่วคราวจาก snapshot ของ Template รวมกรณีแก้ใบสั่งแล้วลบซ้ำโรงงานเดียว ตรวจยอดและ audit แยกสองโรงงาน ตัวตนและการอ่าน Secret ใช้ตัวจำลอง
- **FAIL 1** [Finished Goods](../scripts/finished-goods-pending-packing.postgres.test.mjs#L52) แก้การอ่าน path ที่มีช่องว่างแล้ว แต่ 0041 ของ main สร้างตารางเดียว คำสั่ง REVOKE ใน fixture จึงพบ `42P01` ขาด `production_pending_packing_items` ก่อนเริ่มกรณีย่อย การตรวจ API รายใบสั่งแยกด้วย `node --conditions=react-server --experimental-strip-types --input-type=module` ผ่าน 1/1 บน 0041 ปัจจุบัน ทดสอบบันทึกซ้ำ เบิก ยอด และการลบด้วย app role
- **ผลเปรียบเทียบ 9/9** รันเฉพาะชุด Finished Goods ในสำเนาชั่วคราว ใช้ source หลังแก้กับ `git show 5387fea:migrations/0041_production_pending_packing.up.sql` (blob `9037c4c7b1945fba9b78617e19f69ac32285d78f`) เท่านั้น ผลนี้ใช้แทนผล 0041 ใน main ไม่ได้ ไม่มีการแก้ Migration หรือใช้ฐานจริง ห้ามปล่อยสองแหล่งยอดแยกกัน

กำหนด PG18_BIN ชี้ binary 18.7 ในเครื่อง แล้วรันจาก root

```powershell
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/finished-goods-pending-packing.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs
node node_modules/eslint/bin/eslint.js src/server/production-pending-packing.ts scripts/factory-gateway.postgres.test.mjs scripts/finished-goods-pending-packing.postgres.test.mjs
git diff --check
```

## 29 ธ.ค. 2026 • main 703ced5 • BIO-01 ยัง BLOCKED

- ฐาน production เดิมผ่าน Proxy ที่ตรวจแล้ว ตรวจ registry แบบ READ ONLY จบด้วย ROLLBACK โรงงานยัง PROVISIONING งาน PENDING attempt 0 ไม่เคยเริ่ม ไม่มี lease หรือ config มี audit ตรง Job ID และ UID ไม่ได้รัน Platform 0003–0008 ซ้ำ
- **IAM BLOCKED BY ACCESS** พบ service account factory-provisioner แล้ว ยังไม่พบ Cloud Run Job ในโครงการแอป ตรวจ `gcloud organizations get-iam-policy 674730188706` ถูกปฏิเสธ getIamPolicy และ `gcloud asset analyze-iam-policy --organization=674730188706` สำหรับบัญชีเว็บและ secretmanager.versions.access ถูกปฏิเสธ analyzeIamPolicy ไม่มีผลยืนยัน inherited access คงหยุดก่อนสร้าง Secret ตามคำสั่งผู้ใช้ ตรวจด้วย `gcloud projects get-iam-policy`, `gcloud services list --enabled`, `gcloud iam service-accounts list`, `gcloud run services describe`, `gcloud run jobs list` และ `gcloud storage buckets get-iam-policy` [การตั้งค่าที่ต้องตรวจในโครงการเดิม](cloud-automation.md)
- **Template FAIL** ประวัติ 46/46 ด้านล่างเป็นผลก่อน main เปลี่ยน ต้นทาง [0041](../migrations/0041_production_pending_packing.up.sql) จาก 2eb6ce9 สร้าง production_pending_packing ตารางเดียว แต่ Template เดิมยังเป็น items, movements, history รัน `node <repo>/scripts/prepare-factory-template.mjs` ในสำเนาชั่วคราวแล้ว [บรรทัด 112](../scripts/prepare-factory-template.mjs#L112) หยุดด้วย `Review 0041 pending packing` ตรวจการอ่านตารางเดียวใน [Pending Packing](../src/server/production-pending-packing.ts#L232) และตารางเดิมใน [Finished Goods](../src/server/finished-goods-orders-pending-packing.ts#L25) ก่อนตกลงรูปแบบร่วม ห้ามเปลี่ยนไฟล์ที่ใช้แล้วหรือสร้างสองแหล่งยอดโดยไม่มีการกระทบยอด
- **Gateway FAIL** PostgreSQL 18.7 ชั่วคราว กำหนด PG18_BIN ตาม binary ที่ตรวจแล้ว ตัวกรองชื่อย่อยครั้งแรกไม่เข้าถึงเคสจริง ไม่นับเป็น PASS รันคำสั่งด้านล่างเฉพาะไฟล์ Gateway แบบ strip พบ ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX ที่ [constructor](../src/server/production-pending-packing.ts#L72) 15 ผ่าน 2 ล้มเหลว แบบ transform 15 ผ่าน 3 ล้มเหลวรวม parent สาเหตุจาก [test](../scripts/factory-gateway.postgres.test.mjs#L607) เรียก `packing.savePendingPackingMovement` ที่ไม่มีในโมดูลล่าสุด ไม่รวมยอดทั้งสองรอบ ไม่ลด assertion และยังไม่อนุมัติ Template

```powershell
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/factory-gateway.postgres.test.mjs
node --conditions=react-server --experimental-transform-types --experimental-test-module-mocks --test scripts/factory-gateway.postgres.test.mjs
```

## ประวัติก่อน main 703ced5 • BIO-01 หลัง 0008 • Template ผ่านการตรวจในเครื่อง ยังไม่อนุมัติเปิดใช้

- **PASS เฉพาะการตรวจ Template** สร้างจากสำเนา source SQL ด้วย generator เดิมในโฟลเดอร์ชั่วคราว ตรงทุกไบต์ 46/46 ลำดับ SHA-256 และ LF ตรง manifest เว้น 0042 ที่ซ่อมเฉพาะฐานเดิมตาม [ข้อยกเว้น](FACTORY-TEMPLATE.md) ค่า SHA-256 ตาม [runner](../src/server/platform-admin/provisioning/migration-runner.ts) ของ JSON อาร์เรย์คู่ชื่อไฟล์กับ checksum เรียงตาม manifest คือ `75e65e8a7765af04c46df04a310a0db72c63d9a09fabe9b50ff00e49d1bf7677` ตรงกับ fixture ใช้ตรวจรุ่นเท่านั้น ห้ามใช้อนุมัติอัตโนมัติ
- ตรวจการอ้าง schema, ตัวระบุ Foliar และคำสั่งสิทธิ์ ตรวจ [trigger ของ 0011](../migrations/factory-template/0011_qc_receiving_sheet.up.sql) ที่ใช้ SECURITY DEFINER กำหนด search_path เป็น pg_catalog ตรวจ schema และชื่อตารางต้นทาง ถอน EXECUTE จาก PUBLIC และ app ส่วน 0030 เป็นชื่อเมนู stock_products_bio ของแต่ละ schema ไม่ได้ให้สิทธิ์กับโรงงานรหัส BIO-01 โดยตรง
- **PASS 45/45 ไม่มี skip** Template unit 3, PostgreSQL 18.7 ชั่วคราว 37 รวม parent tests และ Login/Job 5 ตรวจ catalog หกหมวด สร้างสอง schema โรงงานละ 66 ตารางรวม history, rollback, ปฏิเสธ drift, concurrent worker, retry, SET ROLE, Session และการปฏิเสธข้ามโรงงาน ใช้ PostgreSQL จริงในเครื่อง ใช้ตัวจำลอง Firebase, Secret Manager, GCS และ Hub ภายนอก การตรวจเพิ่มใน Node process แยกด้วย UUID และ key ชั่วคราวผ่านกรณีไม่มี key, key ต่างกัน, ไม่มี project number, reference ผิด UUID และ latest ไม่รวมในยอด 45
- **PASS เฉพาะ catalog จริง** ใช้ platform_admin_app READ ONLY แล้ว ROLLBACK บน production ตรวจสิทธิ์ตาม job-identity โดยระบุชื่อ role ใน privilege queries คู่ login ตรง SET TRUE, INHERIT FALSE, ADMIN FALSE เว็บไม่ได้เป็นสมาชิก ไม่พบสิทธิ์ข้าม schema ธุรกิจ ตรวจ BIO-01 ยัง PROVISIONING, PENDING attempt 0 ไม่มี lease มี audit ตรง Job และ UID ไม่มี schema, owner, app หรือ config เฉพาะโรงงาน ไม่ได้ทดสอบ SCRAM และ SET ROLE ด้วย login จริง
- **BLOCKED ด้าน Credentials** ตรวจ metadata ของ ionflow-foliar-fertilizer (290053598029) พบเว็บใช้ factory-platform-runtime ไม่พบการให้สิทธิ์ Secret โดยตรงระดับ project กับบัญชีนี้ ไม่มีบัญชี Job เฉพาะที่ยืนยันแล้ว คำสั่ง `gcloud projects get-ancestors-iam-policy ionflow-foliar-fertilizer` ตอบ `User is not permitted to access IAM policy for one or more of the ancestors` และ `gcloud policy-intelligence troubleshoot-policy iam` ตอบ `SERVICE_DISABLED` จึงยืนยันสิทธิ์ที่สืบทอดไม่ได้ หยุดตามคำสั่งผู้ใช้ ไม่สร้าง Secret เปล่าหรือ version ไม่ตั้งรหัส ไม่สวมสิทธิ์บัญชีเว็บ ไม่เปิด API บัญชี bootstrap ไม่มีสิทธิ์ SELECT คอลัมน์รหัสใน pg_authid และ metadata ว่างไม่ได้พิสูจน์ว่าบัญชีไม่เคยตั้งรหัส
- **BLOCKED ด้าน Runtime และการอนุมัติ** ยังไม่มีโครงการ runtime secret เฉพาะที่ได้รับอนุมัติ คง REVIEW_REQUIRED, executable=false, trusted list ว่าง และ flags ปิดตาม AGENTS.md รอตรวจบริการจริงและ E2E ตามเกณฑ์เดิม [รายการแยก Secret และผู้ใช้](cloud-automation.md) ยังไม่เรียก Job ไม่สร้างโรงงานซ้ำ ไม่ Deploy

คำสั่งตรวจหลักในรอบนี้กำหนด PG18_BIN ไปยัง binary 18.7 ที่ตรวจแล้ว คำสั่ง generator ใช้ working directory ชั่วคราวที่มีเฉพาะสำเนาไฟล์ต้นทาง ห้ามรันเขียนใส่ working tree

```powershell
node <repo>/scripts/prepare-factory-template.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-template.unit.test.mjs
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-template.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-isolation=none --test-name-pattern='^(login still requires|login without a code|login binds the tenant|job socket and separate logins|disabled or web environments)' scripts/factory-login-boundary.unit.test.mjs scripts/cloud-jobs.unit.test.mjs
git diff --check
```

## 29 ธ.ค. 2026 • Production Platform 0003–0008 APPLIED / VERIFIED

**ใช้ผลนี้แทนสถานะก่อน Apply ด้านล่าง เฉพาะ Platform Registry** ผู้ใช้ยืนยันในแชตว่าเป็นผู้รับผิดชอบฐานข้อมูลและการกู้คืน อนุมัติ Logical Restore พร้อมยอมรับข้อจำกัดและอนุญาตเฉพาะสิทธิ์ใน 0003–0008 ผู้ใช้กรอกรหัส bootstrap ในหน้าต่างเครื่องด้วยตนเอง การซ้อมและการตรวจดำเนินการด้วย Codex เวลาด้านล่างเป็น UTC โดยวันที่เดียวกัน

| ขั้น | หลักฐาน |
| --- | --- |
| เป้าหมาย | Proxy 127.0.0.1 พอร์ต 5433 ตรงกับ ionflow-data-prod:asia-southeast3:ionflow-central-postgres / production / platform_admin, PostgreSQL 18.7 primary ฐานเดิม 0002 เทียบกับบันทึก eec63875 ไม่มี ledger ใน schema นี้ ไม่สร้างหรือแก้ history ไม่รัน 0001–0002 |
| Backup | 08:18:11.414 ตามเวลาฐาน ใช้ platform_admin_app, REPEATABLE READ READ ONLY และ pg_export_snapshot() ร่วมกับ pg_dump 18.7 เฉพาะ platform_admin ตรวจ SHA-256 และถอดรหัสสำเร็จ ก่อน Apply ยืนยัน Cloud SQL backup 1798477200000 SUCCESSFUL, PITR 22 ธ.ค. 19:48:27 ถึง 29 ธ.ค. 08:20:41 ครอบคลุม snapshot เวลาตรวจยังไม่ถึง COMMIT |
| กู้แยก | 08:21:19.097–08:21:23.928 ตามเครื่องเดียวกัน **4.831 วินาที** รวมสร้างคลัสเตอร์และเทียบข้อมูล เฉพาะ pg_restore 0.092 วินาที PostgreSQL 18.7 บน 127.0.0.1 พอร์ต 57386 ตรวจ data_directory แยก บังคับ SCRAM ก่อนเปิด listener ไม่ใช้ Cloud SQL เพิ่ม |
| ผลเทียบ | 5 ตาราง 37 คอลัมน์ 45 constraints ตาม pg_constraint ของ 18.7 ตรวจ index, owner และ ACL 73 รายการตรง เทียบ digest ทุกแถวของ factories 2, jobs 1, configs 1, audit 2 และ admins 1 รวม 7 แถว ตรวจผู้ดูแลและเลขงานตรง audit |
| สิทธิ์ Local | บันทึกคุณสมบัติ 4 Platform roles, membership, database privileges และสิทธิ์ใช้งานจริง ไม่เก็บ password verifier กู้ membership เดิมก่อนเทียบ พบข้อแตกต่างเดียวคือ Cloud SQL ให้ effective ADMIN ของ Worker โดยไม่มีแถวตรง จำลองเฉพาะ Local ด้วย ADMIN TRUE, SET FALSE, INHERIT FALSE ให้ bootstrap แล้วตรวจ effective privileges ตรงกัน ไม่เพิ่ม grant นี้ใน Production |
| ซ้อม Migration | สิ้นสุด 08:21:24.076 รวม 4.979 วินาที Preflight, ตัวรัน 0003–0008, postflight คนละ connection, ตรวจว่าข้อมูลเดิมตรงและสิทธิ์ข้าม schema ถูกปฏิเสธ ใช้ตาราง Foliar จำลอง ไม่คัดลอกข้อมูลธุรกิจ รอบเตรียมพบ pg_ctl ค้างและรูปแบบ address มี /32 แก้ที่วิธีเรียกและการตรวจ host สองรอบต่อมาพบ 42501 เพราะยังอยู่ใน session bootstrap จึงทดสอบการปฏิเสธนี้โดยตรงและเปิด session ทดสอบแยก ไม่แก้ Migration หรือเพิ่มสิทธิ์เพื่อให้ผ่าน |
| Apply จริง | 08:24:23.845–08:24:24.340 ตามเครื่องผู้ดำเนินการ (15:24 น. ไทย) รวม 0.495 วินาที ตรวจ digest ข้อมูลและสิทธิ์ตรง snapshot ใต้ lock ใช้ platform_bootstrap_admin ผ่าน [applyPlatformUpgrade](../scripts/release/platform-upgrade.mjs) ตามลำดับ 0003 → 0004 → 0005 → 0006 → 0007 → 0008 ตรวจ 0003 ก่อน 0004 ตรวจ 0008 และข้อมูลก่อน COMMIT เดียว ได้ matched=true, steps=6, commit=true, rolledBack=false |
| ผลหลัง COMMIT | ตรวจ [postflight](../scripts/release/platform-postflight.sql) และข้อมูลใน session ใหม่ผ่าน 08:24:24.508 จากนั้น platform_admin_app ตรวจซ้ำ READ ONLY แล้ว ROLLBACK พบวัตถุทั้งหกขั้นและข้อมูลเดิม 7 แถวตรงทุกฟิลด์เดิม BIO-01 PROVISIONING, Job ID และ UID ตรง audit, PENDING attempt 0 ไม่มี lease FF-001 UUID เดิม ACTIVE |
| Permissions | Role งานทั้งสองคง NOLOGIN คู่ login มี SET TRUE, INHERIT FALSE, ADMIN FALSE เว็บไม่ได้เป็นสมาชิก ไม่มีสิทธิ์ Worker เขียน Job ตรง ไม่พบสิทธิ์เข้า Foliar หรือ schema ธุรกิจอื่นจากทั้งสี่ role ไม่พบ invalid index หรือ constraint ที่ยังไม่ validate ไม่พบ session งาน ไม่ทดสอบ login ของบัญชีใหม่ ไม่มีการตั้งรหัสหรือเปิดบริการ |

**คำสั่งหลักที่ใช้** ตัวแปร snapshot และเส้นทางชั่วคราวมาจากโปรเซสที่รันครั้งนี้ ข้อมูลออกจาก pg_dump และเข้า pg_restore ผ่านหน่วยความจำ ไม่ส่ง binary ผ่าน text pipeline ไม่มีการบันทึกรหัสผ่าน

```text
pg_dump -w -h 127.0.0.1 -p 5433 -U platform_admin_app -d production --schema=platform_admin --strict-names --format=custom --lock-wait-timeout=3s --snapshot=<pg_export_snapshot>
pg_restore --list
pg_restore -h 127.0.0.1 -p 57386 -U cloudsqladmin -d production -w --single-transaction --exit-on-error
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod
gcloud sql backups list --instance=ionflow-central-postgres --limit=2 --project=ionflow-data-prod
gcloud sql instances get-latest-recovery-time ionflow-central-postgres --project=ionflow-data-prod
node.exe <private-directory>\upgrade-once.cjs
git diff --check
```

**การเก็บรักษา** เก็บ platform-0002.dpapi และ result.json ใน LocalAppData ของผู้รับผิดชอบนอก Git โฟลเดอร์ IonFlow-Recovery ที่สร้างเฉพาะครั้งนี้ ACL หนึ่งบัญชี ตรวจ SHA-256 ของไฟล์เข้ารหัส `30f1341a5dc35b06593def0f95188cef68744b7159773936b9de6123b9478419` หลังลบคลัสเตอร์ชั่วคราวทั้งหมดและตัวเรียกครั้งเดียว ห้ามใช้ตัวรันชุดนี้ซ้ำบนฐานที่ถึง 0008 แล้ว

หากต้องอ่านสำเนา ใช้ Windows profile เดิมและ ProtectedData.Unprotect แบบ CurrentUser โดยไม่มี entropy เสริม แปลง UTF-8 JSON เฉพาะในหน่วยความจำ ฟิลด์ meta เก็บ roles, member, database, rights, ACL และ digest สำหรับเทียบข้อมูล แปลง dump จาก Base64 แล้วเทียบ SHA-256 กับ digest ก่อนส่งเข้า pg_restore ทาง stdin สร้าง role ตาม metadata เฉพาะในคลัสเตอร์กู้แยก ห้ามแสดง JSON หรือส่งเข้า Git การสูญเสีย Windows profile อาจทำให้เปิดไฟล์ไม่ได้

**คง BLOCKED สำหรับการเข้า BIO-01** จัดเตรียมและอนุมัติ Template, Runtime Secret, ตัวตนและสิทธิ์ในโรงงาน, Storage และ Sales Hub ผ่าน workflow เดิมก่อนเปิดใช้งาน ยังไม่มีการเปิด flags, Worker, Deploy หรือแก้ IAM/Secrets การตรวจนี้ไม่ใช่การทดสอบ Foliar ครบทุกโมดูล

## เกณฑ์ Logical Restore เฉพาะ Platform 0003–0008

ใช้แทนข้อกำหนดกู้ไป Cloud SQL Instance แยกด้านล่างได้เฉพาะการเปลี่ยน registry จาก 0002 เป็น 0008 ที่ผู้รับผิดชอบฐานข้อมูลอนุมัติและยอมรับข้อจำกัดแล้วเท่านั้น เกณฑ์อื่นยังมีผล ห้ามใช้แทนการซ้อมกู้ทั้ง Instance หรือการอนุมัติเปิด Worker

1. ยืนยันเป้าหมาย สิทธิ์ ประวัติ Backup และช่วง PITR บันทึกผู้รับผิดชอบ เวลาเริ่มจบ และผลจริง สำรองเฉพาะ platform_admin ด้วย snapshot เดียว เก็บข้อมูลบทบาท Membership และสิทธิ์ที่เกี่ยวข้องโดยไม่มีรหัสผ่าน เก็บนอก Git เข้ารหัสและจำกัดผู้เข้าถึง
2. กู้จากสำเนานั้นใน PostgreSQL 18.7 คลัสเตอร์แยกที่รับเฉพาะ loopback ใช้พอร์ตและ data directory คนละชุด ตรวจโครงสร้าง owner, ACL ระดับ schema/table/column, role และ effective privileges เทียบต้นทาง บันทึกการจำลองสิทธิ์ของ Cloud SQL ที่ต่างจาก PostgreSQL ปกติ ตรวจจำนวนและ digest ของทุกแถว รวม Job, UID, audit, BIO-01 และทะเบียน Foliar ห้ามเผยข้อมูลส่วนบุคคลหรือค่า Secret ในรายงาน
3. ตรวจ Preflight, 0003–0008 และ Postflight ในคลัสเตอร์ที่กู้ ตรวจการแยกสิทธิ์และความคงเดิมของข้อมูล หยุดหากกู้ไม่ครบหรือพบ drift ก่อนใช้จริงยืนยันเป้าหมายและจุดกู้ใหม่ ตรวจข้อมูลและสิทธิ์เทียบ snapshot ใต้ lock เดียวกับการ Apply ถ้าไม่ตรงให้หยุดและสำรองใหม่ ตรวจหลัง commit ใน session ใหม่
4. ข้อจำกัดครอบคลุมเฉพาะ registry ณ snapshot ไม่ทดสอบการกู้ Cloud SQL/PITR จริง ข้อมูลธุรกิจ schema อื่น IAM รหัสผ่าน หรือข้อมูลหลัง snapshot หากล้มก่อน commit ให้ rollback หากไม่ทราบผลให้ตรวจสถานะจริงก่อน ห้าม retry อัตโนมัติ หลัง commit ให้หยุดงานและเทียบผลกับสำเนาที่กู้แยกเพื่อเตรียม forward fix ที่อนุมัติ ห้าม restore ทับ production หรือย้อนสิทธิ์โดยอัตโนมัติ ลบคลัสเตอร์ชั่วคราวเมื่อเสร็จ เก็บสำเนาเข้ารหัสกับผู้รับผิดชอบจนปิดช่วงกู้คืน

## ประวัติก่อนอนุมัติ Logical Restore • 29 ธ.ค. 2026 • Bootstrap Preflight PASS

**BIO-01 • Login BLOCKED** เวลา 14:55 น. ไทย อ่านทะเบียน production ในธุรกรรม READ ONLY แล้ว ROLLBACK พบ PROVISIONING, PENDING ยังไม่เริ่ม ไม่มี config, runtime reference, schema, owner หรือ app role ของ UUID นี้ [resolveFactoryLogin](../src/server/factory-runtime/routing.ts#L111) เลือกเฉพาะ ACTIVE จึงตอบ 401 ได้แม้ Firebase ผ่าน [activeFactory](../src/server/factory-runtime/admin.ts#L27) ยังต้องมีงาน COMPLETED, lease ว่างและ config ที่ถูกต้อง การลง 0003–0008 อย่างเดียวไม่เตรียมโรงงาน ผู้ดูแลแจ้งว่ายังไม่มีผลอ่านฐานที่กู้แยก และ `gcloud sql instances describe ionflow-recovery-20261106 --project=ionflow-data-prod` ตอบ HTTP 404 ไม่มี instance นี้แล้ว ห้ามสร้างใหม่โดยไม่มีอนุมัติ

ตรวจ SHA-256 ไฟล์ template ตรง 46/46 แต่ยัง REVIEW_REQUIRED, executable=false และรายการอนุมัติใน runner ว่าง ไม่พบ FACTORY_SESSION_KEY และ FACTORY_RUNTIME_SECRET_PROJECT_NUMBER ใน shell และ .env.local ที่ตรวจ ยังไม่ยืนยัน environment ของ process เว็บที่เปิดอยู่ ต้องจัดเตรียมผ่านช่องทางที่ได้รับอนุญาตก่อนทดสอบ session จริง คงการปิดทั้งสอง flags ไม่เรียก Worker และไม่ใช้รหัสผ่านจากภาพ

**BLOCKED เฉพาะขั้น Apply เพราะ Recovery** ผู้ใช้อนุญาตการเปลี่ยนสิทธิ์เฉพาะคำสั่งที่อยู่ใน 0003–0008 แล้ว ห้ามเปลี่ยนสิทธิ์อื่น ยังไม่ได้เรียก applyPlatformUpgrade และไม่ได้ตรวจ postflight บน Production ต้องยืนยันผลเปิดอ่านฐานที่กู้แยกและผู้รับผิดชอบกู้คืนก่อนเขียน หากผ่านให้ทวนเป้าหมายกับจุด PITR ณ เวลาดำเนินการ ใช้ตัวรันเดิมที่ตรวจ preflight ซ้ำใต้ lock ห้ามเปิด Worker

- ยืนยัน Cloud SQL Proxy ที่ 127.0.0.1 พอร์ต 5433 ตรงกับ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ฐาน production PostgreSQL 18.7 เป็น primary ผู้ใช้กรอกรหัสผ่านเองในหน้าต่าง psql 18 โดยใช้ `psql -X -W -h 127.0.0.1 -p 5433 -d production -U platform_bootstrap_admin -v ON_ERROR_STOP=1 -f scripts/release/platform-preflight.sql` จาก root ด้วยพาธเต็ม จบ exit 0 เป็น READ ONLY และ ROLLBACK
- ประวัติผู้ดูแลใน `git show eec63875:STATUS.md` ระบุ 0001 และ 0002 APPLIED and verified รวมถึงคำสั่ง --apply และ --verify ของ 0002 เทียบ `git diff --exit-code eec63875 -- migrations/platform/0001_platform_registry.up.sql migrations/platform/0002_provisioning_permissions.up.sql` ไม่พบการแก้ไข ฐานจริงไม่มี ledger ใน platform_admin ใช้หลักฐานนี้ประกอบ catalog ไม่อ้างว่าได้ checksum ย้อนหลังจากฐาน
- ก่อน Apply ตรวจด้วย pg ใน READ ONLY แล้ว ROLLBACK พบเจ้าของ คอลัมน์ constraint ของ 5 ตาราง ดัชนีคิว สิทธิ์ Worker และเงื่อนไข PLATFORM_PREREQUISITES ของ 0003 ตรงฐาน 0002 ไม่พบวัตถุของ 0003–0008 ตรวจ SHA-256 ตรงตัวรัน 6/6 ตรวจ config 1 รายการไม่พบรายการขัด 0005 หรือ 0008 คำสั่ง SELECT ประกอบที่เขียนในเครื่องพบ 42804 และ 42601 ก่อนแก้วงเล็บใน SELECT แล้วตรวจผ่าน ไม่เกิดใน Migration หรือ preflight
- BIO-01 ยัง PROVISIONING งาน PENDING ไม่มีเวลาเริ่ม ไม่มี checkpoint มี audit การสร้างหนึ่งรายการ Job ID กับอีเมลตรงและมี UID ถูกแบบ FF-001 ยัง ACTIVE ด้วย UUID เดิม ไม่พบ session ของ Worker ในฐาน ชื่อ Job ตาม [ค่าที่เสนอ](DEPLOYMENT.md) ให้ผล Cannot find job และ Scheduler API ตอบ SERVICE_DISABLED จึงไม่ยืนยัน Scheduler ทุกช่องทาง ไม่ได้เปิด API หรือเรียกงาน
- `gcloud sql backups list`, `gcloud sql instances describe` และ `gcloud sql instances get-latest-recovery-time` ยืนยัน backup 1798477200000 สำเร็จ ช่วง PITR ที่ตรวจ 2026-12-22T19:48:27Z ถึง 2026-12-29T07:40:36Z ตรวจ `gcloud logging read` พบ operation 28bc7656-371c-4bad-a065-d95600000064 กู้ PITR จาก 31 ต.ค. ไป ionflow-recovery-20261106 วันที่ 6 พ.ย. 04:01:03–04:13:10 UTC พบ first/last ไม่พบ error code แต่ `gcloud sql operations describe` ตอบ NOT_FOUND ข้อมูลนี้เก่ากว่า registry ไม่ยืนยันผลอ่านข้อมูลที่กู้ ส่วน restoreBackup วันเดียวกันมีปลายทางเป็น instance หลัก จึงไม่ใช้แทนผลกู้แยก

### หลักฐานรอบก่อนเปิด psql แบบโต้ตอบ • BLOCKED BY ACCESS ในรอบนั้น

**Production 0/6** บน ionflow-data-prod / asia-southeast3 / ionflow-central-postgres / production / platform_admin รุ่น 18.7 ตรวจ SELECT ด้วย platform_admin_app แบบ READ ONLY แล้ว ROLLBACK เวลา 14:22–14:26 น. ไทย ไม่เปลี่ยนสิทธิ์ ข้อมูลหรือสถานะงาน

- **คิวผ่านเฉพาะ predicate** [preflight](../scripts/release/platform-preflight.sql) ยอมรับ PENDING ที่ยังไม่เคยเริ่ม ไม่มี checkpoint, error, config หรือ schema/role ค้าง ตรวจโรงงานกับ audit ตอนสร้างเพียงรายการเดียว ผู้สร้างยัง active และ admin UID กับอีเมลตามเงื่อนไข 0004–0005 คิวจริงมี BIO-01 หนึ่งงาน current_step เป็น NULL, job ID ตรง audit และไม่มีงานกำลังทำ ไม่ได้ตรวจ Firebase จริงซ้ำ ห้ามลบ สร้างซ้ำ กำหนด ACTIVE หรือเติม UID เอง
- **ฐานและสิทธิ์** 5 ตารางของ owner และสิทธิ์เดิมสอดคล้องกับ 0002 ไม่พบวัตถุชี้การติดตั้ง 0003–0008 หรือ ledger ยืนยันการ Apply ของ registry SHA-256 ไฟล์ทั้งหกตรงบันทึกเดิมของ checkout ยังต้องมีหลักฐานประวัติจากผู้ดูแล Bootstrap มี CREATEROLE, SET owner, GRANT OPTION สำหรับ CREATE/CONNECT และ effective ADMIN ของ Worker โดยไม่มี SET/INHERIT เว็บไม่มีสิทธิ์เหล่านี้ FF-001 ยัง ACTIVE Worker ไม่มี USAGE/CREATE ใน Foliar และไม่มีสิทธิ์ตารางหรือ EXECUTE ที่ตรวจใน Foliar และ public
- **Backup/PITR** gcloud sql backups list, instances describe และ instances get-latest-recovery-time ยืนยัน automated backup 1798477200000 SUCCESSFUL และ PITR ถึง 2026-12-29T07:20:31.875631873Z ณ เวลาตรวจ ยังไม่ยืนยัน restore จริง
- **การเข้าถึง** `psql -X -w -h 127.0.0.1 -p 5433 -d production -U platform_bootstrap_admin -v ON_ERROR_STOP=1 -f scripts/release/platform-preflight.sql` ผ่าน proxy ที่ยืนยันแล้วหยุดก่อนเข้า SQL ด้วย `fe_sendauth: no password supplied` ห้ามใช้บัญชีเว็บแทน ยังไม่ได้ทดสอบ GRANT จริงหรือ postflight บน Cloud SQL

**ฐานชั่วคราว 18.7 เท่านั้น** ซ้อมจาก fixture โครงสร้าง 0002 พร้อมข้อมูลสังเคราะห์ Apply และ verify ครบ 0003 → 0008 ตรวจ preflight กับสถานะผิดปกติ ปฏิเสธเมื่อมี writer ค้าง ล็อกขวางการรับงานทุกช่วง ย้อนทั้งชุดเมื่อเกิด error หลัง 0008 ตรวจ postflight ซ้ำด้วย connection ใหม่ ยืนยันเลขงาน ผู้ดูแล audit, ACL และ isolation ด้วย [test](../scripts/platform-upgrade.postgres.test.mjs) ชุดรวมผ่าน 31/31 ไม่มี skip เมื่อ PG18_BIN ชี้ binary 18.7

```powershell
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/0003-impact.postgres.test.mjs scripts/platform-upgrade.postgres.test.mjs
git diff --check
```

**การดำเนินงานเมื่อปลดล็อก** ยืนยันตัวตน bootstrap โดยช่องทางที่ได้รับอนุญาต ยืนยัน history, recovery, target และช่วง lock ก่อนใช้ [applyPlatformUpgrade](../scripts/release/platform-upgrade.mjs) กับ pg.Client เฉพาะที่เชื่อมแล้ว ฟังก์ชันนี้ไม่เชื่อมเอง ไม่รับ pool และไม่รันเมื่อ import ตรวจ hash ของไฟล์ Git ที่เป็น LF ยอมรับ CRLF ทั้งไฟล์ ใช้ transaction เดียว ล็อกตารางทะเบียนกันเขียนและคิวแบบ ACCESS EXCLUSIVE NOWAIT ซึ่งอาจบล็อกหน้าอ่านคิวชั่วคราว ทำ preflight ซ้ำใต้ lock และตรวจ [0003](../scripts/release/0003-postflight.sql) ก่อน 0004 ตรวจ [postflight](../scripts/release/platform-postflight.sql) และเทียบข้อมูลก่อน commit ห้ามแยกรันทีละไฟล์โดยปล่อย lock ระหว่างงาน หลัง commit ใช้ session ใหม่ตรวจ postflight และเทียบ BIO-01 กับ audit เดิมอีกครั้ง หากไม่ทราบผล COMMIT ให้อ่านยืนยันก่อน ห้าม retry อัตโนมัติ คง Worker และ flags ปิด

## 29 ธ.ค. 2026 — Part 4 • Release A BLOCKED • Release B BLOCKED

ผลล่าสุดของ Factory main@5387fea พร้อมการแก้ไขใน working tree ใช้หลักฐานด้านล่างแทนข้อสรุปเก่าเฉพาะเรื่องที่ตรวจเพิ่ม ไม่แก้ Sales Hub ไม่ส่ง event จริง ไม่ Deploy ไม่เปลี่ยน traffic หรือระบบ Cloud

### Release A — Foliar เดิม

| รายการ | ผลและหลักฐาน |
| --- | --- |
| โครงสร้าง Production | **FAIL** อ่านซ้ำผ่าน proxy เดิม 5433 ด้วย pg ใน REPEATABLE READ READ ONLY แล้ว ROLLBACK ตรวจ primary ionflow-data-prod / asia-southeast3 / ionflow-central-postgres / production / foliar_fertilizer บัญชีและ session เป็น foliar_fertilizer_owner รุ่น 180007 ไม่มีการลองเขียน 0037–0040 สอดคล้องด้านโครงสร้างตามบันทึกเดิม แต่ไม่มี ledger ยืนยัน checksum ที่ใช้จริง 0041 มีสามตารางเดิมและ code_new ยัง NOT NULL ขาด 2 CHECK และ unique index แบบมีเงื่อนไข |
| [0042](../migrations/0042_pending_packing_compatibility.up.sql) | **PASS บนฐานชั่วคราวเท่านั้น** PostgreSQL 18.7 ชื่อฐาน production บน loopback แยก สร้างข้อมูลจำลองด้วย [fixture](../scripts/foliar-packing.postgres.test.mjs) ลองจากรูปแบบก่อน 0041 ทดสอบค้าง lock ทั้ง advisory และตาราง ข้อมูลผิด ACL เกิน membership และ column ACL แปลกปลอม ต้องย้อน transaction ได้ จากนั้นแก้เฉพาะ fixture แล้วเดินหน้า ตรวจ catalog ตรง 0041 รักษาแถวเดิม รับ code_new=NULL เฉพาะมี code_old รูปแบบถูกต้องและไม่ซ้ำเมื่อไม่มีรหัสใหม่ ไม่รับสองช่องว่าง ไม่ยอม apply ซ้ำ |
| สิทธิ์จริง | **FAIL** ทั้งสามตารางมี SELECT INSERT UPDATE DELETE โดยตรงและมีผลจริงตาม default grants ของ owner ไม่พบ membership, SET owner, superuser, CREATEROLE, BYPASSRLS หรือ column ACL ของสามตาราง แอปมี INHERIT ไม่แตะ PUBLIC, default privileges หรือบัญชีอื่น |
| สิทธิ์หลัง 0042 บนฐานซ้อม | **PASS** เชื่อมเป็น foliar_fertilizer_app ในฐานซ้อมทั้งสามตาราง SELECT INSERT ได้ ห้าม DELETE ทั้งหมด history เพิ่มได้อย่างเดียว items ให้ UPDATE เฉพาะ updated_at เพื่อใช้ SELECT FOR UPDATE ส่วน movements เฉพาะ item_id, movement_date, quantity, source_document_no, status, remark, updated_at แก้ source key ไม่ได้ ตรวจทั้งตาราง คอลัมน์ และ grant option ระบบเดิมที่ใช้ default ACL เดิมอาจให้สิทธิ์กว้างแก่ตารางใหม่ ต้องตรวจแยกรายตารางเมื่อเพิ่มในอนาคต |
| Stock จริง | **BLOCKED** ณ 09:45 น. ไทย มีสินค้า 1 รายการ movement 2 รายการ ประวัติ 3 แถว ยกเลิกแล้ว 1 รายการ อีก 1 เป็น RECEIVED ที่ CONFIRMED จาก PRODUCTION_ORDER ซึ่งมี deletedAt ถูกต้อง ไม่มี CANCEL ไม่มีเบิกยืนยัน ยอดรวม 100,000 ซอง มาจากรายการนี้ทั้งหมด SELECT จำลองหักแล้วเหลือ 0 และไม่พบวันติดลบ ข้อมูลนี้ยืนยันความเสี่ยง ไม่ใช่หลักฐานว่ายอดกายภาพเป็นศูนย์ เวลา 09:55 ตรวจรหัสใน sheet.lines[0] ตรง code_new ส่วน code_old เป็น NULL และ source_line_id ตรง id ต้นทาง |
| ใบสั่งผลิตและ Stock | **PASS เฉพาะการทดสอบ** [order](../src/server/production-v1.ts) ตรวจ id และ revision ย้อนทั้ง transaction เมื่อยังมีรายการรับยืนยันหลังยกเลิก [service](../src/server/production-pending-packing.ts) และ [API](../app/api/production-pending-packing/route.ts) ล็อก 35 แล้ว 41 จับคู่รหัสจากใบสั่งผลิตได้ทั้งสองคอลัมน์ ปฏิเสธการจับคู่กำกวม ห้ามคืนชีพรายการยกเลิก retry ปริมาณเท่ากันไม่เพิ่มประวัติ บนฐานซ้อมสร้างได้ 10 แก้เป็น 15 เบิก 3 เหลือ 12 ลบแล้วจะติดลบจึง rollback คืนรายการเบิกแล้วลบได้ ยอดยืนยันหมด มี CREATE สอง UPDATE หนึ่ง CANCEL สอง ทดสอบคืนวัตถุดิบแยกด้วยตัวจำลอง |
| เอกสาร | **PASS 13/13** ใช้พฤติกรรม history ก่อนตาม workspace ปัจจุบันและปุ่มกลาง ทดสอบ [ตัวควบคุมจริงผ่าน JSX และ hook จำลอง](../scripts/fixtures/document-controls.mjs) ทั้งออกโดยมี draft, filter วันที่, reset, paging และเมนู ตรวจ 6 คอลัมน์ NC และ Sample ตาม key จริง ตรวจ save, reservation ผิดวัน ผิดเลข หมดอายุ การเก็บ draft และไม่จองใหม่ตอนแก้ ใช้ LAB 1, NC 5, QC Weight 2 และ Sample 5 ไม่แก้ UX ไม่ใช่การตรวจภาพใน browser |
| Auth / tenant / Dashboard / Hub | **PASS เฉพาะขอบเขตที่ทดสอบ** login เดิมไม่มี code, Firebase/RBAC จำลอง, CSRF, session ผิดโรงงาน, URL และ permission ตรวจ Dashboard และ stock แยกสอง schema จริงบนฐานชั่วคราว Legacy Outbox กับสัญญา Hub บนฐานซ้อมผ่าน ยังไม่ได้ตรวจด้วยผู้ใช้จริงหรือส่ง event จริง |
| Build | **PASS** npm run build ด้วย Next 16.4.6 ในสำเนา TEMP ที่แยก profile และ dependencies จากเครื่อง ไม่มี .env ไม่มีค่าเชื่อม Production ปิดสอง flags, PGHOST loopback พอร์ต 1 เปิด read-only ไฟล์ src/app/public และ config หลักตรงกัน 709 ไฟล์ TypeScript ผ่าน สร้าง 110/110 มี QC_RAW_MATERIAL_CODES_REQUEST_FAILED ระหว่าง prerender จาก [catch กว้าง](../app/api/qc-raw-material-paper/materials/route.ts#L37) ซึ่งครอบ [connection()](../src/server/auth/server-auth.ts#L25) ด้วย ไม่ยืนยันสาเหตุจาก log เดียว route เป็น dynamic ทดสอบ standalone บน 127.0.0.1 แบบไม่มี session ที่ /api/qc-raw-material-paper/materials, /api/production-pending-packing และ /api/dashboard ทั้งสามตอบ 401, ok=false, no-store ตรวจซ้ำด้วยบัญชีที่มีสิทธิ์ใน revision ที่ไม่รับ traffic ก่อนปล่อย |

**การกระทบยอดที่ต้องให้คลังยืนยัน** เทียบใบสั่งผลิตที่ลบกับหลักฐานรับจริงและยอดตรวจนับ ณ วันรับ ตรวจการเบิกต่อเนื่องอีกครั้ง ถ้าไม่เคยรับจริง ให้ทำรายการยกเลิกอ้าง source เดิมโดยตรวจ id สถานะและจำนวนซ้ำภายใต้ lock เดียว เพิ่ม CANCEL พร้อม before/after และผู้ดำเนินการ ตรวจยอดรายวันและจำนวนแถวก่อน commit หากรับจริง ให้ยืนยันเอกสารอ้างอิงที่ถูกต้องก่อนทำรายการแก้แบบมีหลักฐาน ป้องกันรับซ้ำ ห้ามลบประวัติหรือซ่อนยอดด้วยตัวกรอง ยังไม่อนุมัติให้ปรับยอด ไม่ทราบสาเหตุทางประวัติแน่ชัด

### หลักฐานและลำดับก่อนปล่อย A

1. **BLOCKED สำหรับ Apply** ต้องมีหลักฐาน history/ไฟล์ที่เคยใช้จริง หลักฐานกู้คืนตามเป้าหมายของ Foliar และช่วงหยุดการเขียนที่ยอมรับได้ รวมทั้งข้อสรุปจากคลัง ใช้ gcloud sql backups list ยืนยัน automated backup 1798477200000 SUCCESSFUL เมื่อ 2026-12-28T19:29:04.987Z และ gcloud sql instances get-latest-recovery-time ให้ช่วง 2026-12-22T19:48:27.310Z ถึง 2026-12-29T02:44:48.613358825Z เป็นหลักฐาน ณ เวลาตรวจ ไม่ยืนยันผล restore หรือจุดกู้ขณะเปลี่ยนจริง
2. ตรวจ gcloud run services describe, revisions describe, builds describe และอ่านซอร์สจาก archive generation 1798441427858667 ตรง build 2b87544c-4819-47fa-91c3-1b9a6e4411c1 ของ ionflow-factory-platform-00027-xcx ที่รับ 100% ใน ionflow-foliar-fertilizer พบว่ายังไม่มี service/API หรือการอ้างสามตารางในโค้ดแอป จึงไม่พบ dependency ต่อสิทธิ์ที่ถอน รุ่นนี้ลบใบสั่งโดยไม่ยกเลิก movement ห้ามให้เขียนสลับรุ่น ข้อสรุปจากซอร์ส ยังไม่ได้ทดสอบเขียนด้วย binary เก่า
3. เมื่อครบเงื่อนไขเท่านั้น หยุดและรอ writer เก่าจบ ตรวจเป้าหมาย/owner, history, backup/PITR ล่าสุด, จำนวนแถว, ยอดรายวัน, ACL และ locks ซ้ำ ใช้เฉพาะ 0042 ตรวจ SHA-256 ไบต์ LF `54c27fd436dc5fd6b681bdf85a39458be41c37bb3145cc88734c4df0d685c84a` ตรึงเฉพาะไฟล์ใหม่ใน .gitattributes ห้ามรัน 0037–0041 ซ้ำ คำสั่งที่เตรียมไว้ **ยังไม่ได้รันบน Production** ผ่าน proxy ที่ยืนยันแล้วและการยืนยันตัวตนเดิม
   `psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5433 -U foliar_fertilizer_owner -d production -f migrations/0042_pending_packing_compatibility.up.sql`
4. ใช้ transaction เดียว ACCESS EXCLUSIVE บน items และ SHARE ROW EXCLUSIVE บนอีกสองตาราง NOWAIT, lock_timeout 2s, statement_timeout 15s ต่อคำสั่ง ยังอาจบล็อกผู้อ่านและผู้เขียนขณะถือ lock หากขัดแย้งให้หยุดและ rollback ห้ามบังคับตัด session เมื่อสำเร็จตรวจ column, CHECK validated, index ready/valid, effective grants รายคอลัมน์ จำนวนแถว ยอดและประวัติเทียบก่อนเปลี่ยน บันทึก checksum และผลจริง หากไม่ทราบผล COMMIT ให้อ่านยืนยันก่อน ห้ามยิงซ้ำ
5. ผู้ใช้เตรียม revision ใหม่โดยไม่ส่ง traffic ตั้งทั้งสอง flags เป็น false รักษา config Hub เดิม ตรวจ login, RBAC, session, QC, เลขเอกสาร, Dashboard, Stock และ Hub อ่านอย่างเดียว เมื่อตรวจผ่านค่อยสลับ traffic โดยไม่มี writer สองรุ่น ตรวจยอดและ audit ก่อนเปิดเขียน หากผิดปกติหยุดเขียนทันที ย้อน traffic ไป revision เดิมเฉพาะเมื่อคุมการเขียนและกระทบยอดได้ หากมีรายการรุ่นใหม่แล้วให้ forward-fix ก่อนเปิดเขียน คง 0042 ไว้ ห้ามใช้ down ของ 0041 หรือบังคับ NOT NULL คืน ห้าม restore ทับฐานร่วม

### Release B — แยกจากการใช้งานเดิม

**BLOCKED** ไม่ต้อง Apply platform 0003–0008 หรือ Hub สามไฟล์สำหรับ flow เดิม การตรวจ revision เดิมไม่พบการตั้ง FACTORY_PROVISIONING_ENABLED, FACTORY_SERVICES_ENABLED หรือ CENTRAL_HUB_EVENT_DELIVERY_ENABLED โดยตรง โค้ดที่ตรวจทำงานเมื่อค่าเท่ากับ true เท่านั้น ห้ามอนุมานว่า Hub ส่งจริง [outbox เดิม](../src/server/sales-hub/outbox.ts#L41) ใช้ gate และ pool แยกจาก UUID และ [worker](../src/server/platform-admin/provisioning/provisioning-worker.ts#L103) ต้องเปิดทั้งสองค่า การทดสอบ login เดิมและ legacy delivery ครอบคลุมกรณีปิดการสร้างโรงงาน ประวัติ Hub 72/75 และรายการค้าง 3 ชุดตามหลักฐาน 28 ธ.ค. ด้านล่าง คงทั้งสอง flags false และ Sandbox ON HOLD รอ bootstrap, recovery, Cloud Jobs, activation, OIDC และ E2E เฉพาะ B

Template 46/46 ผ่าน SHA-256, LF, catalog และ isolation บน PostgreSQL 18.7 [ตัวสร้าง](../scripts/prepare-factory-template.mjs) เว้น 0042 เฉพาะชื่อไฟล์เพราะ 0041 ให้โครงสร้างที่ถูกต้องอยู่แล้ว สร้างเทียบในหน่วยความจำตรงทุก SQL ต่างเฉพาะ LF ท้าย JSON เดิม ไม่แก้ manifest, checksum หรือ ACL ของโรงงานใหม่ คง REVIEW_REQUIRED, executable=false และ trusted releases ว่าง

### คำสั่งตรวจที่รันในเครื่อง

ใช้ Node test runner เดิมและ PostgreSQL 18.7 จาก EDB ตรวจ checksum แล้ว กำหนด PG18_BIN ก่อนคำสั่งฐานชั่วคราว สองคำสั่งถัดจากชุดแรกเป็นการทดสอบซ้ำหลังปรับ ACL และตรวจรหัสสินค้า นับผลสุดท้ายไม่บวกเคสซ้ำ **108 ผ่าน 0 ล้มเหลว 0 ข้าม** รวม parent tests ตาม Node ได้แก่ template DB 2, gateway 18, 0042 5, Hub 2, checksum 3, order/เลขเอกสาร 39, pending packing 1, regression 13, auth 11, dashboard 14 ตรวจ ESLint เฉพาะไฟล์ผ่าน ไม่รันชุดรวม ไม่เรียก Cloud Build

```powershell
$env:PG18_BIN=Join-Path $env:TEMP 'foliar-pg187-d7d24390b4a7489081c99ebdf9e1a0b4\pgsql\bin'
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-template.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/foliar-packing.postgres.test.mjs
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/foliar-packing.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/foliar-packing.postgres.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path '../ionflow-sales-hub').Path; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/legacy-outbox.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-template.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-reporter=tap scripts/production-v1-order-actions.unit.test.mjs scripts/production-reports-document-number.unit.test.mjs scripts/nan-number-compatibility.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern='^pending packing' scripts/finished-goods-movements.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-reporter=tap --test-name-pattern='^(i-Lab reuses|NC history opens|reference NC layout|iCon-style history keeps NC|NC signer order|NC successful create|shared Thai date and time|opt-in theme, history|sample log switches|iCon history card|sample log management|all sample log dates|new sample log dates)' scripts/lab-sample-receiving.form.test.mjs scripts/nc-reports.unit.test.mjs scripts/qc-product-weight-check.form.test.mjs scripts/sample-submission-log.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern="^login|^business|^Cloud Run standalone|^production|^CSRF|^Logout|^scoped order" scripts/factory-login-boundary.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none scripts/dashboard-analytics.unit.test.mjs
node node_modules/eslint/bin/eslint.js app/api/production-pending-packing/route.ts src/server/production-pending-packing.ts src/server/production-v1.ts scripts/factory-gateway.postgres.test.mjs scripts/foliar-packing.postgres.test.mjs scripts/production-v1-order-actions.unit.test.mjs scripts/prepare-factory-template.mjs scripts/fixtures/document-controls.mjs scripts/lab-sample-receiving.form.test.mjs scripts/nc-reports.unit.test.mjs scripts/qc-product-weight-check.form.test.mjs scripts/sample-submission-log.unit.test.mjs
git diff --check
# ในสำเนาแยกและ environment ปลอดการเชื่อม Production เท่านั้น
npm run build
```

ตรวจเพิ่มด้วย Node pg แบบ read-only และตัวตรวจเทียบ SQL ในหน่วยความจำตามวิธีเดิมด้านล่าง ใช้ Node เปิด standalone บนพอร์ตสุ่มเฉพาะ loopback ส่ง GET ไม่มี cookie แล้วปิด process ผล 3/3 แยกจาก Node test ข้างต้น

## Production Preflight วันที่ 28 ธ.ค. 2026 เวลา 23:51–23:56 น. ไทย

**FAIL สำหรับ Deploy • BLOCKED สำหรับ Apply** ใช้ Factory `main@5387fea` และ Sales Hub `main@c4a48a1` พร้อม working tree ที่ยังไม่ commit แยกผลจาก release ใน Git ทั้งสองฝั่ง ไม่ได้แก้ Hub หรือ Production ข้อมูลนี้แทนข้อเสนอเดิมให้ไล่รัน 0037–0041

### หลักฐานจากฐานจริง

- ตรวจ process และ listener ด้วย `Get-CimInstance Win32_Process` และ `Get-NetTCPConnection -State Listen -LocalPort 5433` พบ PID 42552 ชี้ไป `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ผ่าน loopback เท่านั้น พอร์ต 5434 เป็นระบบอื่น ไม่ใช้
- ใช้ `node -e` กับ pg จากการเชื่อมต่อที่ตั้งค่าไว้แล้ว ตั้ง default_transaction_read_only=on, search_path=pg_catalog,pg_temp, statement_timeout 12s, lock_timeout 1.5s ใช้หลาย snapshot ด้วย `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` และ `ROLLBACK` ตรวจ current_user ตรง session_user ทุกครั้ง ฐาน production, primary, 180007, transaction_read_only=on ใช้ foliar_fertilizer_owner, platform_admin_app, ionflow_sales_hub_app และ ionflow_sales_hub_owner ไม่มี SET ROLE หรือการลองเขียน
- ตรวจ pg_class, pg_attribute, pg_attrdef, pg_constraint, pg_index, pg_trigger, pg_default_acl, aclexplode และ has_table_privilege พร้อม SELECT จำนวนรวม ไม่มี index ไม่พร้อมหรือ invalid ใน Foliar และไม่พบ constraint ที่ยังไม่ validate ในกลุ่มตารางที่ตรวจ ไม่เห็นตารางประวัติ migration ของ Foliar หรือ registry ใน schema ที่ตรวจ จึงยืนยันได้เฉพาะสภาพวัตถุและข้อมูล ไม่ยืนยันว่าใคร Apply ไฟล์ใดหรือ checksum ที่เคยใช้
- ไฟล์ต้นทางแต่ละเลข 0037–0041 มี up หนึ่งไฟล์ ไม่ชน 0035_finished_goods_movement_reports เปรียบเทียบ `git diff 485efd3:migrations/0035_production_pending_packing.up.sql HEAD:migrations/0041_production_pending_packing.up.sql` แล้ว โครงสร้างจริงคล้ายรุ่นเดิมของ #42 แต่ไม่ใช่หลักฐานประวัติการ Apply

| Migration ใน migrations/ | ผลเทียบ Production | การตัดสินใจ |
| --- | --- | --- |
| 0037_material_issue_item_flags.up.sql บรรทัด 17–25 | PASS เฉพาะโครงสร้างและข้อมูล r_material_issue_items มี is_damaged และ is_additional เป็น boolean NOT NULL DEFAULT false และ material_issue_items_one_flag_check ตรง ตรวจ 9 แถว มีธง 1 แถว ไม่พบทั้งสองธงพร้อมกันหรือจำนวนบวกตกหล่น | ไม่รันซ้ำ ไม่ลบคอลัมน์จำนวนเดิม |
| 0038_finished_goods_movement_group_code.up.sql บรรทัด 17–18 | PASS เฉพาะโครงสร้างและข้อมูล group_code เป็น text NOT NULL DEFAULT '' จำกัดความยาว 100 ครบ 5 แถว ไม่มีค่าว่างหรือผิดเกณฑ์ | ไม่รันซ้ำ |
| 0039_warehouse_ledger_document_numbers.up.sql บรรทัด 24–51 | PASS เฉพาะสภาพปัจจุบัน MRI-, EXM-, EFM- ใน document_number_settings ตรง YY, 3 หลัก ไม่ใช้คลัง มีเอกสารที่ไม่ถูกลบชนิดละ 1 ใบ | ไม่เติมเลขซ้ำ ตรวจ MRI จาก document_no ไม่ใช้ doc_no ของ PR/PO |
| 0040_lab_sample_receiving_document_numbers.up.sql บรรทัด 19–36 | PASS เฉพาะสภาพปัจจุบัน LAB- ตั้งค่าตรง มี 1 ใบ ทั้งสี่ชนิดของ 0039–0040 ไม่มีเลขหาย ซ้ำ ผิดรูปแบบหรือ counter ตามหลังเลขเอกสารที่ใช้งาน | ไม่เติมเลขซ้ำ ผลอ่านปัจจุบันไม่พิสูจน์ลำดับย้อนหลัง |
| 0041_production_pending_packing.up.sql บรรทัด 28–40, 50–57, 197–199, 235–245 | FAIL มีตาราง items, movements, history และข้อมูล 1, 2, 3 แถวตามลำดับ มี PK, FK, pending_packing_source_unique, index ยอดเปิดและ index ค้นหา แต่ code_new ยัง NOT NULL ขาด CHECK รูปแบบ code_old, pending_packing_item_has_code และ unique index pending_packing_items_old_only_idx | ห้ามรัน up ทับหรือใช้ down ที่ DROP ทั้งสามตาราง ต้องแก้เฉพาะความต่าง |

**ผลกระทบที่ต้องแก้ก่อนปล่อย Foliar**

1. [production-v1.ts](../src/server/production-v1.ts#L1017) ส่ง codeNew เป็น null และ codeOld เป็นรหัสจากใบสั่งผลิต [production-pending-packing.ts](../src/server/production-pending-packing.ts#L205) ค้นหาเฉพาะแถวที่ code_new IS NULL แล้ว INSERT ที่บรรทัด 234–244 สภาพปัจจุบันไม่มีแถวดังกล่าวและไม่อนุญาตให้เพิ่ม เมื่อเข้าสู่เส้นทางนี้ transaction ของใบสั่งผลิตจะล้มเหลว แม้ปิด flags เป็นข้อสรุปจากสัญญา SQL ไม่ได้ทดลองเขียน สินค้าเดิม 1 แถวไม่มี code_old จึงต้องตรวจการจับคู่สินค้าก่อนสร้างรายการใหม่ ห้ามเดาว่ารหัสเก่าเท่ากับรหัสใหม่
2. พบ 1 RECEIVED ที่ปริมาณบวกและ CONFIRMED จาก PRODUCTION_ORDER ตรงกับ id ใบสั่งผลิตที่มี deletedAt เป็นเวลาถูกต้อง ไม่พบ CANCEL ในประวัติรายการนั้น ไม่มีรายการเบิกที่ยืนยันสำหรับสินค้านี้ ยอดรายวันไม่ติดลบทั้งปัจจุบันและเมื่อจำลองตัดยอดนี้ด้วย SELECT แต่ยังเสี่ยงนับยอดเกิน ตรวจการลบที่ [production-v1.ts](../src/server/production-v1.ts#L1131) และการยกเลิกที่ [production-pending-packing.ts](../src/server/production-pending-packing.ts#L553) ไม่สรุปว่าเกิดจากรุ่นใด ให้คลังยืนยันเอกสารกับของจริงก่อนเสนอรายการปรับปรุงแบบตรวจซ้ำได้และเก็บ audit ห้ามลบประวัติ
3. ทั้งสามตารางเป็นของ foliar_fertilizer_owner แอปมี SELECT, INSERT, UPDATE, DELETE โดยตรง พบ default privileges ของ owner ใน schema นี้ให้ชุดเดียวกัน ไม่พบ RLS หรือ trigger ที่ผู้ใช้สร้างและเปิดอยู่บนสามตาราง สิทธิ์เกิน 0041 ที่ให้ items และ movements เฉพาะ SELECT, INSERT, UPDATE และ history เฉพาะ SELECT, INSERT การ GRANT เพิ่มไม่ลบสิทธิ์เดิม ตรวจผู้ใช้สิทธิ์จริงและเสนอแก้เฉพาะตารางที่เกินแยกขออนุมัติ ไม่แตะ PUBLIC หรือ default ACL ร่วม
4. ตรวจเวอร์ชันที่ใช้งานจริงก่อนสลับ revision โค้ดเดิมของ #42 ใช้ advisory lock (20261203,35) ส่วน [service](../src/server/production-pending-packing.ts#L168) และ [API](../app/api/production-pending-packing/route.ts#L537) ที่รวมแล้วใช้ (20261203,41) ห้ามปล่อยสองรุ่นเขียนพร้อมกันหากใช้ lock คนละตัว

### Checksum และ Factory Template

SHA-256 ตามลำดับชื่อไฟล์, checkout CRLF, Git HEAD LF เปรียบเทียบ Git blob กับเนื้อหา LF แล้ว ห้ามนำค่านี้ไปกรอกเป็น history จริง

```text
0037_material_issue_item_flags.up.sql 341bc9070efd1d3ce2fa75b1ce7551fbe1102f34b1d1430fcd6a45f419a80586 f8c7868a30bb26680df7e603f41f2d1a43a5463fe6115b4b1ea2d39101b4ad99
0038_finished_goods_movement_group_code.up.sql e856cd1f9a30a509734d383d526fe3c737b9f9702b8292c580e0b3e74b888b94 25dd8fe14854b2af204315656c24f4f142305a9cb1116fe2260ca3d4266fed3d
0039_warehouse_ledger_document_numbers.up.sql 9a333b302b8dfb5b02bb5818fac8f141a1138811cd15dbdfba9fd21e178dc953 4f7b45e3eff8ebb7991873e5bd2e6f229726a359b8df2dbea5579d519a7affe6
0040_lab_sample_receiving_document_numbers.up.sql 0a49d723ecdc9dd3b595a73a381fc676f476e9902ea1a2a03dd1e75aab1b8b73 24ffdbc876133baaeb81aad55047611b8055ba8eaf533944ae2dab6abaee6ae8
0041_production_pending_packing.up.sql c44c909f6b0a4cec92b773fe474f334aa041aa7c15429b2d8fbb88c7e5479891 06a852e1b6c577c359924a30c7f5f6da5a787b4a7095f43b2a45e85369059608
```

PASS เฉพาะไฟล์ ตรวจ `git ls-tree -r HEAD -- migrations/factory-template` เทียบ blob ทั้ง SQL 46 และ manifest ใช้ Node จำลอง [ตัวสร้าง](../scripts/prepare-factory-template.mjs) ในหน่วยความจำแทนการเขียนไฟล์ เทียบ SQL ทุกไบต์ ลำดับ LF และ SHA-256 ตรง 46/46 JSON ตรงกัน ต่างจากผลตัวสร้างเฉพาะ LF ปิดท้าย manifest Digest `75e65e8a7765af04c46df04a310a0db72c63d9a09fabe9b50ff00e49d1bf7677` รหัสเก่าที่ใช้เลขนำหน้าร่วมกัน 0002, 0006–0009 แยกด้วย [filename เป็น primary key](../src/server/platform-admin/provisioning/migration-history.ts#L26) โรงงานใหม่ใช้โครงสร้าง 0041 แบบใหม่ ไม่ได้แก้ Foliar ที่มีอยู่แล้ว

BLOCKED สำหรับอนุมัติ Template ไม่พบ schema ขึ้นต้น factory_ ในเป้าหมาย ไม่มีการสร้างเพื่อทดสอบ ผลซ้อม 65 ตารางบน 18.6 เป็นผลเดิม ยังไม่มีหลักฐาน catalog รุ่น 18.7 ในฐานแยก คง REVIEW_REQUIRED, executable=false และ [approvedReleaseDigests ว่าง](../src/server/platform-admin/provisioning/migration-runner.ts#L32)

### Gate ของ platform_admin และ Sales Hub

- **BLOCKED** SHA-256 ของ Factory 0003–0008 ตรงบันทึกเดิมใน checkout รวมค่า 0007–0008 ที่ปรับ line endings แล้ว สภาพ registry 5 ตารางยังสอดคล้องถึง 0002 ไม่พบ login ทั้งสอง, provisioner, attempt, factory_runtime_secret_reference, factory_hub_approval, factory_suspensions หรือ factory_cloud_operations Worker ยัง NOLOGIN ไม่มี CREATEROLE หรือสมาชิกโดยตรง bootstrap มี effective ADMIN แต่ SET ไม่ได้ เว็บไม่มี ADMIN ของ Worker ตรวจ Worker ไม่มี CREATE หรือ EXECUTE ใน public และไม่มี USAGE ใน Foliar/Hub ไม่มี session ของ platform_bootstrap_admin จึงไม่รัน [preflight](../scripts/release/platform-preflight.sql#L9) และไม่ยืนยันการ GRANT ยังต้องมีหลักฐานจากผู้ดูแลของ history และ recovery ผล backup/PITR เก่าไม่ยืนยันการ restore หรือจุดกู้ ณ เวลาปล่อย ไม่ตรวจ IAM หรือ backup ซ้ำ
- **PASS เฉพาะความเข้ากันได้ฐาน Hub** ตรวจ _prisma_migrations ด้วย owner เพราะ app อ่านไม่ได้ สำเร็จ 72/75 ล่าสุด 20261215120000_sales_stock_check_guard ตรง byte 46 ต่างเฉพาะ EOL 26 ตรง fingerprint ประวัติ ไม่พบ failed, rolled back, ไม่รู้จักหรือซ้ำ CHECK เดิม 4 ตรง fingerprint ที่ [ทดสอบไว้](../scripts/hub-migrations.postgres.test.mjs#L108) ตัว guard ของ factory order ตรงเงื่อนไข 190000 และ trigger เปิด ตรวจ SELECT EXISTS ของ CHECK ใหม่ 5 ข้อไม่พบแถวขัดกัน
- **BLOCKED สำหรับ Hub รุ่นใหม่** SHA-256 สามไฟล์ตรงหลักฐานเดิม แต่ยัง untracked ทั้งสามรวมถึง handler ใหม่ ยังไม่อยู่ใน release จาก HEAD ตรวจ [ผู้ส่ง](../src/server/factory-runtime/hub-client.ts#L28), [outbox](../src/server/sales-hub/outbox.ts#L41), [invoice](../src/server/sales-hub/documents.ts#L116) เทียบ Hub src/server/platform-factories/handler.ts บรรทัด 70–102 และ src/server/invoices/validation.ts บรรทัด 553–554 เส้นทาง UUID, Idempotency-Key, platformInvoiceId และ platformFactoryOrderId ตรงใน working tree เท่านั้น Foliar ยังใช้ /api/internal/v1/factory-events กับ CENTRAL_HUB_EVENT_DELIVERY_ENABLED แยกจากสอง flags ใหม่ ไม่ส่ง event ทดสอบ ไม่ยืนยัน OIDC หรือ revision ที่ให้บริการจริง
- **NOT RUN** ไม่ Build ใหม่ ไม่ทดสอบ Cloud จริงนอกการอ่านฐาน ไม่ยืนยันค่าของ revision จริง ตรวจ .env.example และ deploy/jobs/provisioning.job.json มีสอง flags เป็น false ไม่แก้ไขค่าเดิม

### วิเคราะห์ 13 เคสที่ไม่ผ่าน

รันซ้ำเฉพาะ 13 ชื่อที่เคยล้มเหลว ผล FAIL 13/13 ตรงกับรายงานเดิมของ 69afe21 ไม่แก้เทสต์หรือ source การล้มเหลวที่ assertion แรกไม่ได้พิสูจน์ว่าขั้นถัดไปผ่านหรือว่า Production เสียทั้ง 13 จุด

```powershell
node --experimental-strip-types --test --test-isolation=none --test-reporter=tap --test-name-pattern='^(i-Lab reuses opt-in iTech theme, shared|workspace opens form first, switches via|reference NC layout preserves date values,|iCon-style history keeps NC filters, all|NC signer order, payload compatibility and|NC successful create and edit reset|shared Thai date and time components|opt-in theme, form-first tabs and live|iCon sample log form uses capsule|iCon history card retains search, date|sample log management menu matches the|all sample log dates use the|new sample log dates use Bangkok)' scripts/lab-sample-receiving.form.test.mjs scripts/nc-reports.unit.test.mjs scripts/qc-product-weight-check.form.test.mjs scripts/sample-submission-log.unit.test.mjs
```

| ไฟล์ใน scripts และบรรทัดที่ล้มเหลว | หลักฐานและผลกระทบ | แนวทางแก้ก่อนยืนยันผล |
| --- | --- | --- |
| lab-sample-receiving.form.test.mjs 549 | คาด selector รวม แต่ app/globals.css 851 และ 968 แยก theme กับ action menu เสี่ยงด้านสีหรือหน้าตา ไม่มีหลักฐานว่าเขียนฐานผิด | ตรวจ computed style และการเปิดเมนูทั้งสอง theme |
| nc-reports.unit.test.mjs 319, 378 | src/features/nc-reports/nc-report-workspace.tsx 64,149 เปิด history และใช้ PageHeader ต่างจากเกณฑ์ form-first และห้าม header | ยืนยัน UX กับทีม ตรวจเปิดแบบฟอร์ม กลับประวัติและการเตือนข้อมูลค้าง |
| nc-reports.unit.test.mjs 398 | nc-report-history.tsx 230–284 มี 6 คอลัมน์ผ่าน FactoryDataTable การนับ TableHead ตรงในไฟล์ได้ 0 | ทดสอบจำนวนและเนื้อหาคอลัมน์ที่ render จริง รวมการตัดสินใจและการกรอง |
| nc-reports.unit.test.mjs 445 | src/server/qc-documents.ts 295–299 ยังคง withNCSignerFields แต่เพิ่มสาขา QC weight ก่อนคืน payload จึงไม่ตรงรูป ternary เดิม | ตรวจ fixture เก่าและใหม่ผ่าน mapper จริงให้ผู้ลงนามครบ |
| nc-reports.unit.test.mjs 454–474 | ตัวทดสอบตัด save ไปสร้างด้วย new Function โดยไม่มี numberReservation ที่ workspace ประกาศบรรทัด 58 รวมถึง newNCToday และ setNumberReservation ที่ใช้หลังบันทึก ไม่ใช่หลักฐานว่า runtime ขาดตัวแปร แต่ยังพิสูจน์การบันทึกไม่ได้ | ทดสอบด้วย reservation ถูกต้อง หมดอายุ แก้ไข และ DB ล้มเหลว ตรวจว่าร่างไม่หายและไม่ใช้เลขซ้ำ |
| qc-product-weight-check.form.test.mjs 88,109 | src/features/qc_product_weight_check/qc_product_weight_check_history.tsx 149–163 ส่ง filters เข้า HistoryFilterBar แทน draftFilters ส่วน qc_product_weight_check_workspace.tsx 68,246 ใช้ history และ PageHeader แทน tabs | ตรวจวันไทย ช่วงวันที่ การกรองทันทีหรือหลังยืนยัน และการสลับหน้าจอ |
| sample-submission-log.unit.test.mjs 492,563 | src/features/sample_submission_log/submission_log_workspace.tsx 68,130–145 เริ่ม history และรีเซ็ตหลัง persist สำเร็จ ส่วน submission_log_history.tsx 42,60 ใช้ HistoryFilterBar กับ FactoryDataTable แทน CardTitle | ตรวจเปิดสร้าง บันทึกไม่สำเร็จ รักษาร่าง ค้นหาและแบ่งหน้า |
| sample-submission-log.unit.test.mjs 599,685 | submission_log_history.tsx 47–48,72,87 ส่ง callback ให้ DocumentHistoryActions ใน src/components/factory/row-action-menu.tsx 187–191 และวันที่ไป patterns.tsx 1059,1068 จึงหาป้ายเมนูและ picker ไม่พบในไฟล์เดิม | ทดสอบเมนูตามสิทธิ์ รวม export ที่ต้อง disabled เมื่อไม่มี handler, ยืนยันลบและตัวกรองสองวันที่แสดงจริง |
| sample-submission-log.unit.test.mjs 728 | submission_log_workspace.tsx 62–68 ยังคำนวณ baseline แต่จัดบรรทัดและมี comma ก่อนปิดวงเล็บ บรรทัด 82–83 และ 104–113 แยกเปิดรายการเดิมจากสร้างใหม่ | ตรวจวันที่กรุงเทพฯ สำหรับเอกสารใหม่และคงวันเดิมเมื่อแก้ไข ไม่อิงช่องว่างใน source |

12 เคสหยุดที่การตรวจ source และ 1 เคสหยุดใน harness กรณี NC ไม่มีหลักฐานจากผลนี้ว่าเกิดการรั่วข้อมูล แต่ยังไม่ผ่านการยืนยันพฤติกรรมจริง โดยเฉพาะการบันทึกและวันที่เอกสาร ไม่ควรแก้ test ให้เข้ากับหน้าจอโดยไม่มีข้อกำหนดที่ยืนยัน

### ลำดับดำเนินการหลังได้รับอนุมัติเท่านั้น

1. หยุดการปล่อยรุ่นนี้ เก็บหลักฐาน migration ที่เคยใช้จริง revision ที่รับ traffic, digest ของ artifact และจุดกู้คืนที่ตรวจสอบได้บนฐานร่วม ยืนยันประวัติ Foliar และ registry กับผู้ดูแล พร้อมตรวจว่าไม่มี commit หรือ DDL แทรกหลัง snapshot และซ้อมแก้ไขบนข้อมูลจำลอง 18.7 ที่ได้รับอนุมัติ ไม่สร้าง Sandbox อัตโนมัติ
2. แยกการแก้ฐานเดิมจากการสร้างโรงงานใหม่ ไม่รัน Foliar 0037–0041 ซ้ำ เตรียม migration เปลี่ยนเฉพาะความต่างฉบับถัดไปสำหรับฐานที่ผ่านการตรวจสภาพเท่านั้น ต้องตรวจการจับคู่รหัสและแถวซ้ำก่อน คง PK/FK/unique เดิม เพิ่ม CHECK และ partial unique index ตาม 0041 ก่อนผ่อน NOT NULL ใน transaction เดียว หยุดหากพบสภาพไม่ตรง มี lock เกินเวลา หรือข้อมูลไม่ผ่าน ตรวจ migration generator ว่าไม่สร้างวัตถุซ้ำใน template ใหม่ ตรวจสิทธิ์แยกตามผู้ใช้จริง และให้คลังอนุมัติรายการปรับยอดแยกจาก DDL
3. ก่อนทำจริงให้หยุดผู้เขียนที่เกี่ยวข้อง ตรวจผลหลังแต่ละ transaction เทียบจำนวนแถว FK, CHECK, index, grants, ยอดรายวัน, ประวัติและเลขเอกสาร ทดสอบรายงานและการสร้าง แก้ไข ยกเลิกใบสั่งผลิตด้วยรหัสเก่าบนฐานซ้อม ห้ามสร้างเอกสารทดสอบใน Production ใช้การตรวจอ่านจริงหลังเปลี่ยนเท่านั้น
4. สำหรับการเปิดหลายโรงงาน ต้องยืนยัน artifact ของ Hub มีไฟล์ครบและประวัติยังตรง ก่อนใช้เฉพาะ pending 20261226170000 → 20261226180000 → 20261226190000 ตรวจ constraint, trigger และประวัติหลังแต่ละรายการ ฝั่ง registry เมื่อยืนยันถึง 0002 และ bootstrap preflight ผ่าน จึงเรียง 0003 → 0004 → 0005 → 0006 → 0007 → 0008 ตรวจ postflight และ login แยก ไม่รัน 0001–0002 ซ้ำ ห้ามใช้ประวัติต่อโรงงานแทน registry ทั้งสองชุดยังไม่ได้รับอนุมัติ และไม่ได้แก้ข้อขัดข้องของ Foliar 0041
5. ยืนยัน 13 เคสและ Build ผลรวมเมื่ออนุมัติ ทดสอบบริการจริงในขอบเขตที่อนุญาต ผู้ใช้เตรียม revision แบบไม่มี traffic เก็บรุ่นเก่า ปล่อยตัวรับ Hub ก่อน Factory ตรวจ health, login, Foliar routes, Stock, QC, เอกสาร และการกันข้อมูลข้ามโรงงาน หยุด Job/trigger ใหม่และคง flags false รออนุมัติก่อนสลับ traffic ติดตาม error, lock, การบันทึกใบสั่งผลิต, ยอดคงเหลือและ outbox
6. หากล้มเหลวก่อน commit ให้ rollback เฉพาะ transaction นั้น หลัง commit ให้หยุดผู้เขียนและการส่งใหม่ ไม่ย้อนข้อมูลอัตโนมัติ ตรวจว่ารุ่นเก่าอ่านแถว code_new เป็น null ได้ก่อนคืน traffic หากไม่ได้ให้คงการหยุดเขียนและใช้ forward fix ที่อนุมัติ รักษา Event ID และ idempotency key ไม่ใช้ down ของ 0041 ไม่แก้ history และไม่ restore ทับฐานร่วมเพื่อย้อนโรงงานเดียว

## รวม PR #43 และ #42 วันที่ 28 ธันวาคม 2026

ใช้ `main@69afe21` ที่รวม #44 แล้วเป็นฐาน รวม #43 จาก `ff55705` ก่อน #42 จาก `485efd3` เก็บประวัติทั้งสองสาขา ข้อมูลด้านล่างที่กล่าวถึง 41 ไฟล์เป็นผลรอบก่อน

- แก้จุดชน 6 ไฟล์ใน `.env.example`, `scripts/dashboard-analytics.unit.test.mjs`, `src/features/dashboard/{dashboard,work-queue-cards}.tsx`, `src/server/dashboard.ts` และ `src/features/finished-goods-movements/movement-report-workspace.tsx` รักษา ReadSource จาก session, ลิงก์ตามโรงงาน, การอ่านใน transaction เดียว และชื่อจากทะเบียน
- เพิ่มเส้นทาง material-issues/stock และ production-pending-packing ใน `app/api/factories/[factoryId]/modules/[...path]/route.ts` ใช้ businessFetch, session, การตรวจสิทธิ์ของ handler และ pool รายโรงงานเดิม การบันทึกใบสั่งผลิตใน `src/server/production-v1.ts` เชื่อมยอดและประวัติใน transaction เดียวกับเอกสาร
- คง 0035_finished_goods_movement_reports เดิม ย้ายคู่ up/down ของ pending packing ที่เข้ามาเป็น 0041 รวม lock ใน API และ service รองรับสินค้าใบสั่งผลิตที่มีเพียง code_old โดยต้องมีอย่างน้อยหนึ่งรหัสและห้ามซ้ำในกลุ่มนี้
- สร้าง Template ด้วย `node scripts/prepare-factory-template.mjs` ในโฟลเดอร์ชั่วคราว ตรวจ SHA-256 และ LF ทั้ง 46 ไฟล์ก่อนคัดลอกเฉพาะ 5 ไฟล์ใหม่และ manifest เดิม 41 ไฟล์ตรงทุกไบต์ ใช้เฉพาะ DDL, grants และค่าเริ่มต้นเลขเอกสารสำหรับโรงงานใหม่ ตัด backfill และ lock ของฐานเดิมออก ปรับ snapshot และ catalog ของ 65 ตารางธุรกิจบน PostgreSQL 18.6 โดยไม่เปลี่ยนรายการอนุมัติ Digest ชุดทดสอบ `75e65e8a7765af04c46df04a310a0db72c63d9a09fabe9b50ff00e49d1bf7677` คง REVIEW_REQUIRED และ executable=false
- ก่อนเผยแพร่ Foliar ต้องยืนยัน history, ตารางและสิทธิ์จริง โดยเฉพาะว่ามีการนำ SQL ของ #42 ไปใช้ในชื่อเก่าหรือยัง หากพบให้หยุดตรวจความต่าง ห้าม Apply ซ้ำ ตรวจข้อมูลที่มีทั้ง damaged_quantity และ additional_quantity เป็นบวกก่อน 0037 และผลการเติมเลขย้อนหลัง 0039–0040 เรียงชุดที่ขาด 0037 → 0038 → 0039 → 0040 → 0041 ก่อน Deploy โค้ดที่อ้างโครงสร้างใหม่ การปิด flags ไม่ได้ปิดการเขียนยอดจากใบสั่งผลิต Foliar
- ผลตรวจเฉพาะส่วนบนเครื่อง Gateway 18/18, Template 2/2 รวมซ้อม SQL Foliar 0034–0041 บน fixture, สอง schema, สิทธิ์สต็อก Dashboard, รายการซ้ำและยอดติดลบ ฐานจริงไม่ได้เปลี่ยน ระบบทะเบียนและ secret เป็น fixture การตรวจไฟล์ Template 3/3, login/dashboard/URL 3/3, job gate 1/1, order/number 38/38 ผ่าน ESLint และ Git whitespace ผ่าน ตรวจ syntax และ semantic ด้วย TypeScript API เฉพาะ 18 ไฟล์ที่เกี่ยวข้อง ไม่ได้ Build
- ชุด #43 ผ่าน 128/141 พบ 13 ข้อผิดพลาดใน 4 ไฟล์ i-Lab, NC, QC product weight และ sample submission log เปรียบเทียบไฟล์เดียวกันบนสำเนาจาก `git archive 69afe21` พบ 13 เคสชื่อเดียวกัน (35/48 ผ่าน) รวมการตรวจรูปแบบ UI และตัวแปร numberReservation ในตัวทดสอบ NC จึงไม่ยืนยันว่าชุดนี้ผ่านครบ ไม่แก้ UI หรือปิด assertions เพื่อให้ผ่าน

### คำสั่งตรวจเฉพาะส่วน

```powershell
node --experimental-strip-types --test --test-isolation=none --test-reporter=tap scripts/dashboard-analytics.unit.test.mjs scripts/document-number.unit.test.mjs scripts/finished-goods-movements.unit.test.mjs scripts/lab-sample-receiving.form.test.mjs scripts/lab-sample-receiving.unit.test.mjs scripts/material-issue-print.unit.test.mjs scripts/material-issue-stock.unit.test.mjs scripts/material-issue-validation.unit.test.mjs scripts/nc-reports.unit.test.mjs scripts/qc-product-weight-check.form.test.mjs scripts/remaining-production-document-numbers.unit.test.mjs scripts/sample-submission-log.unit.test.mjs scripts/thai-address.unit.test.mjs scripts/warehouse-ledger-document-numbers.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-reporter=tap scripts/production-v1-order-actions.unit.test.mjs scripts/production-reports-document-number.unit.test.mjs scripts/nan-number-compatibility.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern="^business URLs bind|^login without a code|^login binds the tenant" scripts/factory-login-boundary.unit.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-template.unit.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none --test-name-pattern="^job socket and separate logins" scripts/cloud-jobs.unit.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-template.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-gateway.postgres.test.mjs
node node_modules/eslint/bin/eslint.js scripts/dashboard-analytics.unit.test.mjs src/features/dashboard/dashboard.tsx src/features/dashboard/work-queue-cards.tsx src/features/finished-goods-movements/movement-report-workspace.tsx src/server/dashboard.ts src/server/dashboard-stock.ts src/features/material-issues/use-material-issue-stock.ts app/api/material-issues/stock/route.ts 'app/api/factories/[factoryId]/modules/[...path]/route.ts'
node node_modules/eslint/bin/eslint.js 'app/api/factories/[factoryId]/modules/[...path]/route.ts' 'app/api/production-pending-packing/route.ts' 'scripts/cloud-jobs.unit.test.mjs' 'scripts/factory-gateway.postgres.test.mjs' 'scripts/factory-login-boundary.unit.test.mjs' 'scripts/factory-template.postgres.test.mjs' 'scripts/factory-template.unit.test.mjs' 'scripts/fixtures/factory-postgres.mjs' 'scripts/prepare-factory-template.mjs' 'scripts/production-reports-document-number.unit.test.mjs' 'scripts/production-v1-order-actions.unit.test.mjs' 'src/features/production_pending_packing/production_pending_packing_domain.ts' 'src/features/production_pending_packing/production_pending_packing_report.ts' 'src/features/production_pending_packing/production_pending_packing_summary.tsx' 'src/features/production_pending_packing/production_pending_packing_table.tsx' 'src/features/production_pending_packing/production_pending_packing_workspace.tsx' 'src/server/platform-admin/provisioning/database-contract.ts' 'src/server/platform-admin/provisioning/migration-runner.ts' 'src/server/production-pending-packing.ts' 'src/server/production-v1.ts'
git diff --check main
```

เทียบกับสำเนา main ด้วย `node --experimental-strip-types --test --test-isolation=none --test-reporter=tap scripts/lab-sample-receiving.form.test.mjs scripts/nc-reports.unit.test.mjs scripts/qc-product-weight-check.form.test.mjs scripts/sample-submission-log.unit.test.mjs` จากโฟลเดอร์สำเนาเท่านั้น การทดสอบครั้งแรกที่ถูก sandbox บล็อกและการใช้ react-server กับเทสต์ browser ไม่นำมานับซ้ำ

28 ธันวาคม 2026 • [Roadmap](ROADMAP.md) • [สถานะ](STATUS.md) • [งานส่งต่อ](../handoffs/CURRENT.md)

## ผลรวม Factory main วันที่ 28 ธ.ค. 2026

**ผ่านเฉพาะการตรวจในเครื่อง • Production BLOCKED • Sandbox ON HOLD** ใช้ merge base `901224b` เทียบ `main@30e425b` กับ Part 4 ที่เริ่มจาก `da11c0e` ก่อนมี commit ภายนอก `229e510` และ `514d9e3` รวมงานต่อจาก MERGE_HEAD ที่เปิดไว้บน `integration/factory-platform-main` ตรวจ origin ด้วย `git ls-remote --heads origin main refactor/factory-clone-readiness integration/factory-platform-main` พบสองหัวแรกตรงกับ main และ refactor ในเครื่องตามลำดับ ไม่เขียน remote

### ขอบเขตที่รวมและตรวจ

- [หน้าโรงงาน](../app/factories/[factoryId]/[...path]/page.tsx) และ [ตัวส่งคำขอ](../app/api/factories/[factoryId]/modules/[...path]/route.ts) ใช้ session เดิม ตรวจ module และ role ผ่าน handler เดิม ใน src/features รวม finished-goods-movements, production_pending_packing, material-receiving-inspection และ raw-material-inspections ใช้ businessFetch และทะเบียนชื่อโรงงานสำหรับหัวกระดาษ แยกแบบฟอร์ม Foliar เดิม ตัวเลือก PR/PO อ่านตามสิทธิ์ สินค้ารอบรรจุเก็บเฉพาะหน้านั้นตามขอบเขต main
- [สิทธิ์ใน Gateway](../src/server/platform-admin/provisioning/database-gateway.ts) เพิ่ม production_pending_packing ให้ factory_admin ตอนสร้างใหม่ ส่วนรายงานรับจ่ายมาจาก 0035 และตรวจรับวัสดุมาจาก 0015 ไม่แก้ ACL เดิม ตรวจเมนู Foliar 36 ปลายทางรวมซ่อมบำรุงที่ซ่อนไว้ 4 รายการ กลุ่ม QC และ คลัง ตามเดิม
- รวมงานส่วนอื่นจาก main ตามคำสั่งเพิ่มเติม รักษา schema ที่มาจาก server ใน src/server/dashboard.ts และตัวกรองรหัสโรงงานใน src/server/sales-hub/production.ts แก้ packing-summary-stock-product-modal.tsx ให้ผ่าน businessFetch รักษาการอ่านเอกสาร QC เดิมและเส้นกรอบพิมพ์ ใช้ deleted_at ที่ src/server/organic-documents.ts และ CANCELLED ที่ src/server/stock/wip-stock-service.ts เพื่อเก็บประวัติขณะคำนวณยอดใหม่ สิทธิ์ของ Template 0004 ไม่อนุญาตให้ลบ organic_documents
- SQL Foliar ต้นฉบับทั้ง up/down 0034–0036 ตรง Git blob ของ main เมื่อตรวจด้วย git ls-tree และ git hash-object เตรียมสำเนาด้วย scripts/prepare-factory-template.mjs ในไดเรกทอรีชั่วคราว 38 ไฟล์แรกตรงกับชุดเก่าทุกไบต์ เพิ่มคอลัมน์ QC, สองตารางรายงานและเลขเอกสารตามลำดับ โรงงานใหม่ไม่มีข้อมูลให้ backfill จึงไม่ใช้ตารางชั่วคราวและ lock จองเลขของ Foliar ใน 0036
- [Manifest](../migrations/factory-template/manifest.json) 41/41 ไฟล์ LF ตรวจ SHA-256 จาก bytes จริงตามลำดับ digest ทดสอบ `41f1e41f998fde5ffdfe8c9e6380ed57ddeba643fc55fe57a2eb0c2b01821552` บน 18.6 ปรับ migration-runner.ts, database-contract.ts และจำนวนไฟล์ใน tests ที่อ้างชุดเดิม คง REVIEW_REQUIRED, executable=false และรายการอนุมัติว่าง

### คำสั่งที่ใช้จาก Factory root

```powershell
git merge-base HEAD main
git diff --name-status 901224b main
git status --porcelain -uall
git -C ../ionflow-sales-hub status --porcelain -uall
node --experimental-strip-types --test --test-isolation=none scripts/finished-goods-movements.unit.test.mjs scripts/material-receiving-inspection.unit.test.mjs scripts/qc-raw-material-paper.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern="^(Foliar navigation|sidebar has canonical|Foliar has 32|hidden legacy pages|sidebar keeps shared|PR and PO use distinct)" scripts/identity-access.unit.test.mjs scripts/sidebar-menu.contract.test.mjs scripts/document-number.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern="^business URLs bind" scripts/factory-login-boundary.unit.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-template.postgres.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-gateway.postgres.test.mjs
node node_modules/eslint/bin/eslint.js 'app/api/factories/[factoryId]/modules/[...path]/route.ts' 'app/factories/[factoryId]/[...path]/page.tsx' 'scripts/cloud-jobs.unit.test.mjs' 'scripts/document-number.unit.test.mjs' 'scripts/factory-gateway.postgres.test.mjs' 'scripts/factory-template.postgres.test.mjs' 'scripts/factory-template.unit.test.mjs' 'scripts/fixtures/factory-postgres.mjs' 'scripts/identity-access.unit.test.mjs' 'scripts/prepare-factory-template.mjs' 'scripts/provisioning-worker.postgres.test.mjs' 'scripts/qc-raw-material-paper.unit.test.mjs' 'scripts/sidebar-menu.contract.test.mjs' 'src/components/factory/branding-provider.tsx' 'src/components/factory/confirm-dialog.tsx' 'src/components/factory/patterns.tsx' 'src/features/material-receiving-inspection/material-receiving-inspection-workspace.tsx' 'src/features/raw-material-inspections/paper-domain.ts' 'src/features/raw-material-inspections/paper-print-preview.tsx' 'src/features/raw-material-inspections/paper-print-sheet.tsx' 'src/features/raw-material-inspections/paper-print.ts' 'src/features/raw-material-inspections/raw-material-inspections.tsx' 'src/features/raw-material-inspections/raw-material-paper-workspace.tsx' 'src/lib/branding.ts' 'src/lib/business-modules.ts' 'src/lib/constants/navigation.ts' 'src/lib/document-number/contract.ts' 'src/server/document-number/service.ts' 'src/server/platform-admin/provisioning/database-contract.ts' 'src/server/platform-admin/provisioning/database-gateway.ts' 'src/server/platform-admin/provisioning/migration-runner.ts' 'src/server/raw-material-inspections/paper-repository.ts' 'app/(factory)/finished-goods-movements/page.tsx' 'app/(factory)/production_pending_packing/page.tsx' 'app/api/finished-goods-movements/route.ts' 'app/api/qc-raw-material-paper/materials/route.ts' 'scripts/finished-goods-movements.unit.test.mjs' 'src/features/finished-goods-movements/**/*.{ts,tsx}' 'src/features/production_pending_packing/**/*.{ts,tsx}' 'src/features/raw-material-inspections/use-paper-raw-materials.ts' 'src/features/raw-material-inspections/use-supplier-master.ts' 'src/server/finished-goods-movements.ts'
node node_modules/eslint/bin/eslint.js src/components/factory/patterns.tsx src/features/packing-summary/packing-summary-stock-product-modal.tsx src/features/packing-summary/packing-summary-workspace.tsx src/features/wip_receiving_issuing/wip_receiving_issuing_workspace.tsx src/features/raw-material-inspections/paper-print-sheet.tsx src/features/raw-material-inspections/raw-material-paper-workspace.tsx src/server/organic-documents.ts src/server/stock/wip-stock-service.ts src/server/dashboard.ts src/server/sales-hub/production.ts scripts/factory-login-boundary.unit.test.mjs
git diff --check
git diff --cached --check
```

- PASS 24/24 ฟังก์ชันและ API รวมการจำลอง session, 6/6 เมนูและเลขที่, 1/1 เส้นทางในแท็บ ผ่าน focused ESLint และตรวจ diff ของผลรวม ทดสอบ 24 ข้อซ้ำหลังแก้ conflict ตัวพิมพ์และหน้า QC
- PASS Template 2/2 และ Gateway 16/16 รวม parent บน PostgreSQL 18.6 ที่สร้างใหม่บน loopback ทดสอบข้อมูลเดิมจำลองกับ SQL Foliar ต้นฉบับแยกจากการใช้ 41 Template สอง schema มี 62 ตารางธุรกิจต่อโรงงานและ history อีกหนึ่ง ตรวจ ownership, constraint, index, สิทธิ์, checksum, replay, rollback และ concurrent provisioning สอง SCRAM login ใช้ SQL จริงผ่าน business session จอง FGM2612001 ได้แยกกัน ชื่อวัตถุดิบต่างกันแม้ใช้รหัสเดียวกัน ปฏิเสธการลบของอีกโรงงาน ใช้ fixture สำหรับ registry, session และ secret ไม่มี Cloud จริง
- รอบแรกตรวจพบ catalog และ runtime ACL digest เก่าคลาดเคลื่อนหลังเพิ่มสองตาราง จึงคำนวณค่าจาก schema ว่างและตรวจซ้ำ พบหน้า QC ใน main ไม่เปิดเอกสารเดิมและเส้นพิมพ์ต่างจากข้อกำหนด จึงคงพฤติกรรมเดิมร่วมกับชื่อวัตถุดิบและปรับ regression ตรวจชื่อกับการ escape
- NOT RUN การทดสอบทุกโมดูลที่เข้ามาจาก main รวม WIP ครบกระบวนการ, Worker suite, Full Build, Full Suite, Cloud และ E2E การทดสอบก่อนรวมไม่ได้รับรองการเปลี่ยน login จากภายนอก

### Release Gate ที่ยังค้าง

ตรวจ SHA-256 ของไฟล์ Factory 0003–0008 และ Hub สามรายการตรงกับหลักฐานด้านล่าง ฐานจริงอ้างอิงผลอ่านเวลา 14:12–14:20 น. ไม่มีการต่อ Production รอบรวมสาขา ไม่มี session DB ของ platform_bootstrap_admin สำหรับ preflight และไม่มีหลักฐานใหม่ของ registry history หรือการกู้คืนครบตามเกณฑ์ การอ่าน effective ADMIN ไม่พิสูจน์ว่า GRANT สำเร็จ ยังไม่มี PostgreSQL 18.7 ชั่วคราวสำหรับตรวจ catalog ใหม่ ไม่สร้าง Sandbox และไม่ซ้อมบน Production

เมื่อผ่านเกณฑ์และได้รับอนุมัติให้ใช้จริง ให้ตรวจเป้าหมายซ้ำตามหัวข้อการใช้ migration ด้านล่าง รวม artifact ของ Hub ที่ยัง untracked ให้ครบ 170000 → 180000 → 190000 ตรวจผู้รับก่อนเปิดผู้ส่ง จากนั้น Factory preflight ที่ 0002 → 0003 ถึง 0008 ตามลำดับ → postflight ห้ามรัน Foliar 0034–0036 ซ้ำตามหลักฐานโครงสร้างเดิม และไม่ใช้ชุด Template กับฐาน Foliar คง FACTORY_PROVISIONING_ENABLED=false และ FACTORY_SERVICES_ENABLED=false

## ผลตรวจ Production Read-only หลังเปลี่ยน HEAD • 28 ธ.ค. 2026 เวลา 14:12–14:20 น. ไทย

**BLOCKED สำหรับ Apply และ release** ตรวจ Factory `refactor/factory-clone-readiness@da11c0e` หลังสลับจาก `main@30e425b` ตามที่อนุมัติเมื่อ working tree สะอาด ตรวจ Hub `main@c4a48a1` พร้อมไฟล์ใน working tree ที่ยังไม่ commit ไม่มีการใช้สิทธิ์เขียนหรือทดลอง GRANT บน Production

ยืนยัน process ของ Cloud SQL Auth Proxy มีเป้าหมายเดียว `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` บน `127.0.0.1:5433` ตรวจจากแต่ละ session ว่าฐาน `production`, PostgreSQL 18.7 (180007), primary, current_user ตรง session_user และ transaction_read_only=on ใช้ pg ผ่าน `node -` กับการตั้งค่าที่มีอยู่ บังคับ default_transaction_read_only และ `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`, search_path เฉพาะ pg_catalog และ pg_temp จบด้วย ROLLBACK ทุกครั้ง ผลมาจากหลาย snapshot

### Factory — ผ่านเฉพาะเงื่อนไขที่ตรวจจาก catalog

- ใช้ platform_admin_app รัน SELECT/CTE ของ [0003-impact.sql](../scripts/release/0003-impact.sql) และอ่านเงื่อนไข registry, Worker, public ของ [0003](../migrations/platform/0003_factory_provisioning_gateway.up.sql) โดยแทนตัวผู้มอบในเงื่อนไขด้วยชื่อ platform_bootstrap_admin ไม่ได้สวม role หรือรันไฟล์ migration ไม่ได้รัน [preflight](../scripts/release/platform-preflight.sql) ทั้งไฟล์เพราะไม่มีการเชื่อมต่อ bootstrap ที่กำหนดไว้
- Bootstrap มี LOGIN/CONNECT, CREATEROLE, SET ไป platform_admin_owner, สิทธิ์ให้ต่อ CONNECT และ CREATE ของฐาน ไม่ใช่ superuser มี effective ADMIN ต่อ Worker แต่ MEMBER, SET, inherited เป็น false จำนวนแถวตรงและแถวเข้าออก Worker เป็น 0 ทั้งคู่ เว็บไม่มี membership หรือ ADMIN ของ Worker และไม่สามารถ SET bootstrap ผลนี้สอดคล้องกับเงื่อนไขก่อน GRANT รุ่นแก้ไข แต่ยังพิสูจน์การมอบ SET ให้ login ไม่ได้
- Worker เป็น NOLOGIN ไม่มี CREATEROLE, database CREATE, ทาง SET ไป bootstrap หรือ membership/ADMIN ไป owner ทั้งห้าที่ตรวจ พบ 12 บัญชีเดิมยังอาศัย PUBLIC USAGE ไม่มี CREATE ผ่าน PUBLIC ไม่พบผู้ใช้เพิ่มตามเกณฑ์รายงาน ยังไม่มี Provisioner และ login ทั้งสอง จึงยังตรวจสิทธิ์หลังสร้างของทั้งสามบน Production ไม่ได้

| Schema | Worker USAGE / CREATE | Relation หรือ sequence ที่มีสิทธิ์ รวมสิทธิ์รายคอลัมน์ | EXECUTE ระดับวัตถุ | SECURITY DEFINER ที่มี EXECUTE |
|---|---|---:|---:|---:|
| public | มี / ไม่มี | 0 | 0 | 0 |
| platform_admin | มี / ไม่มี | 4 ตรงเงื่อนไข 0002 | 0 | 0 |
| foliar_fertilizer | ไม่มี / ไม่มี | 0 | 0 | 0 |
| ionflow_sales_hub | ไม่มี / ไม่มี | 0 | 37 | 0 |
| ifoam | ไม่มี / ไม่มี | 0 | 27 | 0 |
| iflow_asset_fleet | ไม่มี / ไม่มี | 0 | 1 | 0 |
| shared | ไม่มี / ไม่มี | 0 | 0 | 0 |

ทั้ง 65 routine ที่มี EXECUTE ผ่าน PUBLIC ไม่มี USAGE ของ schema สำหรับ Worker ไม่มี grant option และไม่มี SECURITY DEFINER ในชุดนั้น ไม่ได้เรียก function หรือทดลองเข้าถึงข้อมูลธุรกิจด้วย Worker ไม่พบ schema นอก public และ platform_admin ที่ Worker มี USAGE หรือ CREATE ตามเกณฑ์ที่ไม่รวม schema ระบบ

- Catalog สอดคล้องถึง 0002 ทั้ง 5 ตารางและเงื่อนไข owner/ACL ถูกต้อง ไม่พบตารางประวัติใน platform_admin, ฟังก์ชัน, คอลัมน์ attempt หรือวัตถุของ 0003–0008 ที่ตรวจ ไม่พบ PENDING/RUNNING หรือ UUID reference ผิดตามเกณฑ์ 0008, pending index ถูกต้อง เว็บไม่มี UPDATE status ขณะตรวจไม่พบ lock จาก session อื่นในตารางเป้าหมายที่ตรวจ เป็นผลเฉพาะขณะอ่าน ไม่ยืนยันประวัติจากผู้ดำเนินการหรือรับประกัน lock ตอน apply
- 0004 ต้องใช้ login จาก 0003 และล็อกคิว 0005 เพิ่ม factory_runtime_secret_reference และ lock_factory_access ให้ 0006 ตามด้วย 0007 และ 0008 ซึ่งแทนและ validate constraint ของ 0005 ไม่พบ constraint นั้นที่สถานะ 0002 เป็นไปตามลำดับ

### Hub — ผ่านการตรวจความเข้ากันได้ของฐานเดิม

ใช้ ionflow_sales_hub_owner ผ่าน DIRECT_URL เดิม ตรวจ `_prisma_migrations` สำเร็จ 72/75 ผลตรง SHA-256 แบบ byte 46 และต่างเฉพาะ LF/CRLF 26 ลำดับและเนื้อหาตรง fingerprint ของ [ชุดทดสอบเดิม](../scripts/hub-migrations.postgres.test.mjs) ไม่มี failed, rolled back, ซ้ำหรือไม่รู้จัก ล่าสุด `20261215120000_sales_stock_check_guard` ยังขาดทั้ง 3 รายการ `20261226170000_platform_factory_events` → `20261226180000_platform_order_status_events` → `20261226190000_platform_documents` ไฟล์ในเครื่องตรง checksum เดิมทั้งสาม แต่ยังเป็น untracked ใน Hub จึงยังไม่อยู่ใน release จาก HEAD

เจ้าของตรงทั้ง 5 ตารางเป้าหมายและฟังก์ชันป้องกันการเปลี่ยนคำสั่งผลิต เดิมเปิด trigger อยู่และเนื้อหาตรง guard ใน 190000 แอปอ่าน history ไม่ได้ เงื่อนไขเก่า 4 รายการ validated และตรง fingerprint ตรวจเฉพาะ boolean `SELECT EXISTS (... WHERE (เงื่อนไข) IS FALSE)` จาก CHECK ที่ตรวจ checksum แล้ว ไม่พบแถวขัดกับ platform_receipt_scope, platform_event_scope, platform_order_event_scope, invoice_projections_source_system_check และ delivery_orders_source_identity_check ผลนี้ไม่ใช่การส่ง event หรือทดสอบ API จริง

### ความต่างที่พบระหว่างรุ่นและการกู้คืน

- ฐาน Foliar มีหลักฐานโครงสร้างของ `0034–0036` ที่มีใน main เพิ่มจาก Part 4 ได้แก่ material_name ของรายการ QC, ตารางรายงานรับจ่ายสองตาราง, document_no และการตั้งเลข FGM ใช้ foliar_fertilizer_app ตรวจทะเบียนเฉพาะสาม URL ที่ต่างกัน ทั้งสาม active และ factory_admin มีสิทธิ์ สาขา Part 4 ขาดหน้า `/finished-goods-movements` และ `/production_pending_packing` รวมทั้ง API `/api/finished-goods-movements` และ `/api/qc-raw-material-paper/materials` ส่วน `/material-receiving-inspection` มีหน้าแต่ถูกซ่อนจาก navigation สาขานี้ การปล่อยแอปจาก da11c0e โดยตรงเสี่ยงทำให้การใช้งานเดิมหายไป ต้องรวมและตรวจความเข้ากันได้ก่อนปล่อยแอป ไม่รัน SQL Foliar ซ้ำ ไม่เปลี่ยนเกณฑ์เมนูหรือเพิ่ม template อัตโนมัติ
- [Template](../migrations/factory-template/manifest.json) ตรง 38/38 ทั้ง Git blob และไฟล์ checkout ลำดับตรง digest `05c18042938f67600cc649eaf64093f4ebef20a0b4ece2ac848542115e256fdd` ทดสอบ catalog ผ่าน Gateway กับ PostgreSQL 18.6 เท่านั้น ยังไม่พิสูจน์ catalog ของโรงงานใหม่บน 18.7 ไม่มี schema UUID โรงงานจริงให้เทียบ ไม่สร้างโรงงานทดสอบบน Production คง REVIEW_REQUIRED, executable=false และ approvedReleaseDigests ว่าง
- 0003–0006 ตรงชุดที่บันทึกก่อนหน้า 0007–0008 เปลี่ยนจาก LF ที่ลงท้ายไฟล์ด้วย CRLF เป็น CRLF ทุกบรรทัด พิสูจน์โดยแปลงในหน่วยความจำแล้วได้ SHA-256 เดิมทั้งสอง ไม่มีการเขียนทับไฟล์ SQL ค่า SHA-256 ของ checkout ที่ทดสอบรอบนี้สำหรับ 0007 คือ `48bf0dd7164317df62c6bd2615a8d4ae8d50fd7f540b9481024ed34cef623bd0` และ 0008 คือ `6921f399f505c549fc65ef9f2c9f5a66e6a185dd51cf0b28ccdc4b9761adffa4` ตารางท้ายเอกสารเก็บค่ารอบก่อนหน้า ต้องเทียบ bytes ของ artifact จริงอีกครั้ง
- Backup อัตโนมัติล่าสุด `1798390800000` สำเร็จ 2026-12-27T18:55:51.527Z ช่วง PITR ที่รายงาน ณ 14:19:22 น. ไทย เริ่ม 2026-12-21T17:19:15.778Z ถึง 2026-12-28T07:17:18.959282579Z ใช้ร่วมกันทั้งฐาน ไม่ยืนยันว่ากู้สำเร็จหรือครอบคลุมการเขียนหลังเวลานี้ ยังต้องยืนยันจุดกู้ก่อนเปลี่ยนและหลักฐาน recovery ตามเกณฑ์เดิม ไม่ได้ restore หรือแก้ IAM

คำสั่งหลักที่รันรอบนี้จาก Factory root เฉพาะ Gateway มีหลักฐานใหม่เรื่อง bytes หลัง checkout ผ่าน 15/15 รวม parent โดยใช้ฐานชั่วคราว 18.6 และ fixture แทน 0001–0002 ใช้ 0003–0008 ตรวจ postflight และ Template 38 ไฟล์ ไม่รัน Build, Full Suite หรือทดสอบ Hub ซ้ำ

```powershell
git status -sb
git -C ../ionflow-sales-hub status -sb
git diff --stat c8af968 da11c0e
git ls-files --eol migrations/platform
git diff --stat HEAD...main -- migrations app/api src/server src/lib/constants/navigation.ts
gcloud sql instances get-latest-recovery-time ionflow-central-postgres --project=ionflow-data-prod --quiet --format="json(earliestRecoveryTime,latestRecoveryTime)"
gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --quiet --limit=1 --format="json(id,status,type,endTime)"
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-gateway.postgres.test.mjs
```

## ขอบเขตปัจจุบันของ 0003

ตรวจประวัติจากหลักฐานเดิมด้านล่างและไฟล์ใน working tree พบผลถึง 0002 ไม่มีตารางประวัติ registry และไม่พบผลของ 0003–0008 จึงปรับเฉพาะ 0003 ที่ยังไม่ใช้ตามหลักฐานนี้และตรวจบนฐานชั่วคราว ห้ามนำไปเขียนทับ 0003 ที่เคยใช้แล้วบนเป้าหมายใด ต้องทวนประวัติเป้าหมายจริงก่อน release คง PUBLIC และ 12 บัญชีตาม [เกณฑ์ใหม่](provisioning-identities.md) Sandbox ON HOLD

## ประวัติการตรวจ Production แบบอ่านอย่างเดียว 28 ธันวาคม 2026 ก่อนแก้ 0003

**BLOCKED สำหรับ Part 5** ตรวจเวลา 06:11–06:14 น. เวลาไทยบน Cloud SQL `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน `production` PostgreSQL 18.7 ผ่าน Cloud SQL Auth Proxy บน loopback ตรวจชื่อ instance, พอร์ตและ process ก่อนเชื่อมต่อ ใช้ `pg` กับบัญชีเดิมของแต่ละ schema โดยบังคับ `default_transaction_read_only=on`, `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY` ยืนยัน current_user, session_user, transaction_read_only และปลายทางก่อน SELECT แล้ว ROLLBACK ทุกครั้ง ไม่มีการเปลี่ยนข้อมูลหรือสิทธิ์ ไม่ได้เข้าระบบด้วยบัญชี bootstrap

### Foliar

- PASS ผู้ใช้ยืนยันเกณฑ์ 29 เมนู ชื่อกลุ่ม QC และ คลัง ตรวจด้วย foliar_fertilizer_app ตาม SELECT ใน [รายงานเมนู](../scripts/release/foliar-menu.sql) พบทะเบียน 50 รายการ เปิด 48 และ factory_admin ได้ครบ 48 ปิด V2 สองตัว ทุกเส้นทาง 33 รายการใน navigation ที่มี href ตรงกับ module_key และ href ที่เปิดอยู่ ในจำนวนนี้ซ่อนซ่อมบำรุง 4 รายการ จึงแสดงสูงสุด 29 รายการตามสิทธิ์ ผู้ใช้แต่ละคนอาจเห็นน้อยกว่า 29
- `stock_raw_material_codes` และ `stock_customer_materials` เปิดอยู่ทั้งสองตัว มี role ที่ active รายการละหนึ่งคือ factory_admin ไม่เพิ่ม seed หรือขยายสิทธิ์ เอกสารนี้ไม่ยืนยันว่า 0001 จะสร้างสิทธิ์ทั้งสองในฐานเปล่า ไม่พบตาราง history ชื่อ migration หรือ schema_version ใน schema Foliar
- [identity-access](../scripts/identity-access.unit.test.mjs) ตรวจ seed เดิม 43 รายการแยกจาก migration ที่ตามมาและ pin ข้อยกเว้นสองรายการที่ยืนยันแล้ว [sidebar-menu](../scripts/sidebar-menu.contract.test.mjs) ตรวจชื่อกลุ่ม ลำดับ ชื่อและ URL จาก export จริง ตรวจหน้าซ่อนและ V1/V2 แยกจากเมนู ตัวเลข 46 เดิมรวม comment 13 เส้นทาง ไม่ได้เปลี่ยนหน้าจอหรือสิทธิ์
- การตรวจเดิมเลือก 2 กรณีและล้มเหลวทั้งสอง รอบนี้ขยายเฉพาะสองไฟล์ ก่อนแก้ PASS 4 FAIL 6 หลังแก้ PASS 10/10

### Factory registry

ตรวจเพิ่มเติมวันที่ 28 ธันวาคม 2026 ดู [วิธีแก้ membership และ PUBLIC พร้อมเงื่อนไขหยุด](0003-remediation.md) ประเมินผลกระทบจาก catalog แล้ว สองเงื่อนไขยังไม่ผ่านในระบบจริง ไม่ได้เปลี่ยนสิทธิ์

- ฐานจริงสอดคล้องกับผลของ 0001–0002 ตามหลักฐานเดิม ตรวจด้วย platform_admin_app พบตารางเจ้าของถูกต้อง 5 ตาราง ไม่มีฟังก์ชันใน platform_admin, ไม่มี attempt, suspension, cloud operations หรือ login ของงาน ไม่พบตาราง migration history ใน schema นี้ จึงยืนยันจาก catalog และรายงานเดิมเท่านั้น 0003–0008 ยังไม่พบผลการใช้ ห้ามรัน 0001–0002 ซ้ำ
- คิวไม่มี PENDING/RUNNING ขณะตรวจ index ถูกต้อง ไม่พบ reference UUID ผิดตามเกณฑ์ 0008 เว็บไม่มีสิทธิ์เขียน status และไม่ได้เป็นสมาชิก Worker ส่วน Worker เป็น NOLOGIN, NOINHERIT และสิทธิ์เดิมผ่าน predicate PLATFORM_PREREQUISITES_INVALID ของ [0003](../migrations/platform/0003_factory_provisioning_gateway.up.sql) ตรวจด้วย SELECT แยก ไม่ได้รัน migration หรือ preflight ในฐานะ bootstrap
- **BLOCKED 0003** ไม่พบแถวใน pg_auth_members เชื่อม bootstrap กับ Worker โดยตรงแบบ ADMIN TRUE, SET FALSE, INHERIT FALSE ตามเงื่อนไข INVALID_WORKER_MEMBERSHIP แม้ pg_has_role แบบ MEMBER WITH ADMIN OPTION ให้ true การตรวจ MEMBER, SET และ USAGE เป็น false ห้ามอนุมานว่า bootstrap ไม่มีความสามารถดูแล role หรือแก้เงื่อนไขเพื่อให้ผ่าน ให้ DBA ตรวจยืนยันใน session ที่อนุญาตและทบทวนทางแก้ก่อนเสนอเปลี่ยน grant
- **BLOCKED 0003** schema public ให้ USAGE ผ่าน PUBLIC ผู้ใช้ Worker ใช้ schema นี้ได้จริง แม้ไม่มี CREATE ขัดกับ UNSAFE_PROVISIONING_GRANTS ห้ามถอน PUBLIC อัตโนมัติ ให้ DBA สำรวจผลกระทบต่อ Foliar, Hub, extension และผู้ใช้ร่วม วางแผนสิทธิ์ทดแทนและ rollback ก่อนขออนุมัติแยก แล้วทวน [preflight](../scripts/release/platform-preflight.sql) ใน session ที่ได้รับอนุญาต

### Sales Hub

- PASS อ่าน `ionflow_sales_hub._prisma_migrations` ด้วย ionflow_sales_hub_owner สำเร็จ 72 จาก 75 รายการใน repo ไม่มี failed, rolled back, ชื่อแปลกหรือประวัติซ้ำ ล่าสุด `20261215120000_sales_stock_check_guard` ยังค้าง 20261226170000, 20261226180000 และ 20261226190000 ตามลำดับด้านล่าง app เข้าไม่ถึงตารางประวัติและไม่มี CREATE บน schema
- SHA-256 ตรงแบบ byte ต่อ byte 46/72 ใน working tree และ 39/72 กับ Git HEAD c4a48a1 ของ Hub ทุกไฟล์ตรงเมื่อตรวจเฉพาะความต่าง LF/CRLF ครบ 72/72 ห้ามเปลี่ยน history ให้เทียบกับ artifact ที่จะใช้จริงอีกครั้ง ยืนยัน constraint เดิม 4 รายการ validated และ trigger เปิดอยู่ เนื้อหาฟังก์ชันตรงกับ preflight ของ 190000
- พบลำดับต่างจากชื่อไฟล์ 3 ช่วง ได้แก่ executive_reports ก่อน ifoam_production_completion, invoice_sales_pricing ก่อน accounting_role และ invoice_independent_approvals ก่อน sales_stock_rework_approval [ทดสอบ Prisma](../scripts/hub-migrations.postgres.test.mjs) แบ่ง stage ตามลำดับจริง ตรวจ digest ของ SQL เรียงตามเวลาจริงและนิยาม constraint ทั้งสี่ แล้วใช้ 3 รายการที่ค้างและ replay บนฐานชั่วคราว 18.6 ทั้งลำดับชื่อและลำดับจริง PASS 2/2 ไม่ได้คัดลอกข้อมูล Production ยังต้องตรวจบนสำเนาที่ได้รับอนุญาตก่อน apply

### ความพร้อมและคำสั่งที่ตรวจรอบนี้

- Backup อัตโนมัติสำเร็จ 3 รอบล่าสุด ณ เวลาตรวจ รอบล่าสุดสิ้นสุด 28 ธันวาคม 2026 เวลา 01:55:51 น. ไทย เปิด PITR และตั้ง transaction log retention 7 วัน ยังไม่ยืนยันช่วงที่กู้ได้จริงหรือผล restore ต้องทดสอบ restore แยกและทวน catalog บนรุ่น 18.7 ก่อนอนุมัติ ส่วน Firebase, Secret Manager, GCS, OIDC และ E2E ไม่อยู่ในสิทธิ์อ่านฐานข้อมูลรอบนี้ ไม่รัน Build ซ้ำเพราะเปลี่ยนเฉพาะ test และเอกสาร
- ตรวจผ่าน CLI เดิมและ SQL อ่านอย่างเดียว ไม่ใช้ Prisma migrate deploy กับฐานจริง คำสั่ง Node ด้านล่างรันจาก Factory root สำหรับกรณี Prisma ใช้เฉพาะ cluster ชั่วคราวและ configuration ที่สร้างแยก สองไฟล์เมนูผ่าน 10/10, Hub 2/2 และ ESLint ผ่าน

```powershell
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod --quiet --format="json(connectionName,state,databaseVersion,databaseInstalledVersion,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled,settings.backupConfiguration.transactionLogRetentionDays)"
gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=3 --quiet --format="table(status,type,startTime,endTime)"
node --experimental-strip-types --test --test-isolation=none scripts/identity-access.unit.test.mjs scripts/sidebar-menu.contract.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/hub-migrations.postgres.test.mjs
node node_modules/eslint/bin/eslint.js scripts/identity-access.unit.test.mjs scripts/sidebar-menu.contract.test.mjs scripts/hub-migrations.postgres.test.mjs
```

คำสั่งอ่านย้ำเงื่อนไข 0003 หลังยืนยันเป้าหมายแล้ว ไม่ใช้แทนการตรวจสิทธิ์ bootstrap

```sql
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SELECT current_database(), current_user, session_user, current_setting('transaction_read_only');
SELECT EXISTS (
  SELECT FROM pg_auth_members
  WHERE member='platform_bootstrap_admin'::regrole
    AND roleid='platform_provisioning_worker'::regrole
    AND admin_option AND NOT set_option AND NOT inherit_option
) AS direct_admin_only,
pg_has_role('platform_bootstrap_admin','platform_provisioning_worker','MEMBER WITH ADMIN OPTION') AS can_admin,
has_schema_privilege('platform_provisioning_worker','public','USAGE') AS public_usage,
has_schema_privilege('platform_provisioning_worker','public','CREATE') AS public_create;
ROLLBACK;
```

## ประวัติการตรวจในเครื่องก่อนอ่าน Production

คง `FACTORY_PROVISIONING_ENABLED=false`, `FACTORY_SERVICES_ENABLED=false` และปิด Job

- PASS 22/22 ด้วย Node 24.21.0 และ PostgreSQL 18.6 ใน [ชุดตรวจ template](../scripts/factory-template.postgres.test.mjs), [gateway](../scripts/factory-gateway.postgres.test.mjs), Hub, Foliar และการตรวจสิทธิ์ นับตาม runner รวม parent และไม่นับการรันซ้ำ
- Factory ใช้ [fixture](../scripts/fixtures/job-identities.mjs) แทนโครงสร้างเดิมของ registry ไม่รัน 0001 หรือ 0002 ซ้ำ การตรวจรอบแรกพบว่า bootstrap ไม่มี USAGE บน platform_admin จึงย้ายส่วนอ่าน catalog ของตารางไปหลัง SET LOCAL ROLE platform_admin_owner โดยไม่เพิ่มสิทธิ์ ตรวจ preflight ก่อน 0003 และ postflight หลัง 0008 มีกรณี PUBLIC กว้างเกิน, login ผิดสิทธิ์, drift, transaction rollback, COMMIT ขาดคำตอบและงานพร้อมกัน ฐานชั่วคราวแยกจาก Cloud SQL ไม่ยืนยัน grants ของ instance จริง
- [Manifest](../migrations/factory-template/manifest.json) ตรงกับ 38 ไฟล์ตามลำดับและ SHA-256 ทุกไฟล์ digest ของคู่ชื่อและ checksum คือ `05c18042938f67600cc649eaf64093f4ebef20a0b4ece2ac848542115e256fdd` ทดสอบสอง schema แยกกัน มี 61 ตารางรวม history ต่อ schema ตรวจ [catalog](../src/server/platform-admin/provisioning/database-contract.ts) รวม constraints, indexes, owner, privileges, ข้ามรายการที่ใช้แล้ว 38 รายการและปฏิเสธ checksum ผิด ค่า REVIEW_REQUIRED, executable=false และรายการ trusted release ว่างตามเดิม ผู้ใช้เคยรายงานรุ่น 18.7 ต้องยืนยันและผ่านการตรวจบนรุ่นเป้าหมายและ E2E ที่อนุมัติก่อนอนุมัติ template
- [ทดสอบ Hub](../scripts/hub-migrations.postgres.test.mjs) ด้วย Prisma CLI 7.10.0 บน cluster เปล่า สร้าง role จำลอง owner และ app, schema Hub กับ shared เปล่า ใช้ SQL เดิม 72 รายการแล้วเพิ่ม 3 รายการ ตรวจ checksum, finished_at, rolled_back_at, ID ของประวัติเดิมและทดสอบรันซ้ำ ตรวจ constraint, trigger, สิทธิ์เขียน event และการป้องกันตารางประวัติ ไม่พบการเขียน relation ใน shared และทดสอบ [สัญญา event กับข้อมูลตัวอย่าง](../scripts/factory-hub-contract.postgres.test.mjs) แยกต่างหาก ยังไม่ครอบคลุมข้อมูลที่สะสมใน Production
- PASS 5/5 สำหรับ Job, socket, สิทธิ์แยกและการปิด flags กับ 11/11 สำหรับ Origin, CSRF, session, RBAC และเส้นทางธุรกิจ CLI ฝั่ง Factory รายงาน DISABLED และ Hub visited=0 การทดสอบใช้บริการจำลอง
- PASS Production Build ในเครื่องที่ได้รับอนุมัติ รัน `npm.cmd run build` ในสำเนาทั้งสอง repo แยกจาก .env และ .next เดิม ใช้ node_modules ที่มีอยู่ ปิด flags ฝั่ง Hub ใช้ APP_ENV=staging และค่าทดสอบแทนบริการจริง Factory Next.js 16.4.6 สร้าง 104/104 และ Hub 16.3.0 สร้าง 22/22 ตรวจ .next/standalone/server.js ผ่านทั้งคู่ Build Factory ครั้งแรก FAIL จากลำดับ import ใน [ใบเบิกวัสดุ](../src/features/material-issues/material-issue-workspace.tsx) ย้าย use client ไว้ก่อน import รอบสองพบ WIP_STOCK_SETUP_READ_FAILED ตอน prerender จึงให้ [WIP balances](../app/api/stock/wip-ff/balances/route.ts) รอ connection ก่อน try ตรวจสิทธิ์ รอบสุดท้ายไม่พบข้อความดังกล่าวและ route เป็น dynamic เพิ่ม regression ใน [factory-login-boundary](../scripts/factory-login-boundary.unit.test.mjs) ตรวจ ESLint เฉพาะไฟล์ผ่าน
- NOT RUN สำหรับ Cloud จริง, container image, traffic และ E2E ของผู้ใช้ ไม่มีการสร้าง resource หรือเปลี่ยน IAM

## การใช้ migration บนเป้าหมายที่ได้รับอนุมัติ

1. ยืนยัน project, instance `ionflow-data-prod:asia-southeast3:ionflow-central-postgres`, database `production`, เวอร์ชัน, session_user และ current_user จากการเชื่อมต่อที่ตรวจสอบแล้ว ตรวจ schema ทั้งสองกับเจ้าของจริง ตรวจเวลาของ backup ล่าสุด ช่วง PITR และผล restore ไป instance แยก พร้อมผู้รับผิดชอบและเวลาที่ใช้กู้คืน ต้องผ่านทุกข้อก่อนเขียน ระงับ Scheduler และงานใหม่ ทบทวนคิวค้างและ lock โดยเฉพาะ ACCESS EXCLUSIVE ของ 0004 และการตรวจ constraint บนตารางใหญ่ หยุดถ้ามี drift, lock timeout หรือประวัติไม่ชัด
2. ตรวจประวัติของ Hub ด้วย ionflow_sales_hub_owner แบบ read-only เปรียบเทียบทุกรายการกับ artifact ที่จะใช้และตรวจ pending จริง ไม่มี migration อื่นแทรก ห้ามใช้ migrate deploy โดยไม่ตรวจรายการ ตรวจ constraint เดิมและ body จาก 20261125120000 รวมถึงข้อมูลจริงบนสำเนาที่อนุญาตก่อนใช้จริง ใช้เฉพาะรายการที่ยังขาดตามลำดับ 170000 → 180000 → 190000 ในตารางด้านล่าง ตรวจหลังแต่ละรายการและประวัติอีกครั้ง ต้องยังรองรับ source เดิมรวม FOLIAR และแยก event ของ platform ตรวจ receipt, status, delivery, invoice, guard และสิทธิ์ app ด้วย [ขั้นตอน Hub](../scripts/hub-migrations.postgres.test.mjs) บนสำเนาเท่านั้น
3. Factory ใช้ platform_bootstrap_admin เฉพาะช่วงที่ได้รับอนุมัติ ตรวจประวัติของ platform_admin กับหลักฐานจากผู้ดูแล อย่าใช้ _platform_migrations รายโรงงานแทนประวัติ registry ห้ามรัน 0001–0002 ซ้ำ [preflight](../scripts/release/platform-preflight.sql) ใช้เฉพาะเมื่อยืนยันว่าอยู่ที่ 0002 เท่านั้น หากผ่านบางส่วนแล้วให้เทียบ catalog, grants และ history ทีละขั้น ห้ามย้อนรันไฟล์ที่ใช้แล้ว ใช้ SQL ใน session แยกที่หยุดทันทีเมื่อ error ทั้ง preflight และ postflight เป็นธุรกรรมอ่านอย่างเดียว ไม่เปลี่ยน PUBLIC
4. ตรวจ 0003 แยก NOLOGIN และ *_login โดยยังไม่มี password ตรวจ [แผน identity](provisioning-identities.md) ก่อนจัดการ secret แยก ตรวจ 0004 ถอนสิทธิ์เขียนตรงและคิวไม่มีงานค้าง 0005 ตรวจ UID และ reference 0006 ตรวจ Hub approval 0007 ตรวจ suspension และ 0008 ตรวจ version, guard, heartbeat แล้วใช้ [postflight](../scripts/release/platform-postflight.sql) ตรวจ ACL และ function ต่อด้วยทดสอบ login ที่ได้รับอนุญาตแยก ตาม [คู่มือ Cloud](cloud-automation.md) ห้ามให้สิทธิ์ Worker กับเว็บ
5. ตรวจ Hub ก่อนเปิดผู้ส่ง Factory เพราะผู้รับต้องยอมรับ event ใหม่ก่อน ไม่มีขั้นตอนนี้เปิด flag อัตโนมัติ ตรวจฐานและ API เดิม, เก็บ revision เก่า และยืนยัน legacy routes ก่อนส่ง traffic ตาม [คู่มือ Deployment](DEPLOYMENT.md) ถ้าขั้นใดผิดพลาดให้หยุด เก็บหลักฐาน rollback เฉพาะ transaction ที่ยังไม่ commit หลัง commit คง flag ปิดและใช้ forward fix ที่ได้รับอนุมัติ ห้ามลบข้อมูล แก้ history หรือย้อน constraint ที่ไม่รองรับข้อมูลใหม่ หากต้องกู้คืนให้ restore แยก ตรวจทั้งสอง schema และผลกระทบ Foliar ก่อนตกลงสลับปลายทาง

```sql
BEGIN READ ONLY;
SELECT current_database(), current_user, session_user, current_setting('server_version');
SELECT migration_name, checksum, finished_at, rolled_back_at
FROM ionflow_sales_hub._prisma_migrations ORDER BY started_at, id;
ROLLBACK;
```

## SHA-256 ของไฟล์ใน working tree รอบก่อนสลับสาขา (ดูค่า 0007–0008 ล่าสุดด้านบน)

เทียบ bytes จริงก่อน apply รวม line endings หยุดตรวจถ้าต่างกัน ไม่เปลี่ยน checksum ในฐานเพื่อให้ตรงกัน

```text
0003_factory_provisioning_gateway.up.sql aaddbd1af81ea0fa14e6fb5f73ab8b73223669d69bc9717cfdf3a9c47db0320e
0004_provisioning_job_recovery.up.sql 63b3a1ac52f43fb06dcf2afec3b5a52aee4a129dad69b4424234fc334f1fc570
0005_factory_runtime_access.up.sql e96976819cdd287d215a9207f75315d1e0f0906cbcc08c3ef75a4d1d83d33d1a
0006_factory_hub_approval.up.sql 66bcec379e1d8918add038a8df5fdb574c3f6d208c346f3f021bfb60118c0111
0007_factory_suspension.up.sql 2eb66e2956348d49e6fe01f18edf6c182cd3e98bcb0d94bdb27931fc58266a63
0008_factory_cloud_operations.up.sql fa1952860df3c56143ff5d2dc48c665b7c9e0303337d6e73327ae153cbb55613
20261226170000_platform_factory_events 5c923aac31ff11dd4d080ece982ff97714f162115c567d3c60b8e258b45ad1e8
20261226180000_platform_order_status_events 6a84af5c7258647aa564c6dd7734f5c50255a36fd6a1808e98470e293869e710
20261226190000_platform_documents fcbb7d828e3fdc87e61f86cd9d4cdcc7751c820520f76fbf603123bb581d76d5
```

## ประวัติคำสั่งตรวจครั้งแรกก่อนแก้ test เมนู

เริ่มแต่ละบรรทัดจาก Factory root แยกกันใน PowerShell ตัวทดสอบ Prisma อ่าน checkout ของ Hub แล้วย้ายเฉพาะสำเนา schema และ migration เข้า directory ชั่วคราว ไม่โหลด .env ของ Hub

```powershell
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/factory-template.unit.test.mjs scripts/factory-template.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs scripts/legacy-outbox.postgres.test.mjs scripts/hub-migrations.postgres.test.mjs scripts/foliar-menu.postgres.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/cloud-jobs.unit.test.mjs scripts/job-database.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern="^Cloud Run standalone|^production |^CSRF |^login |^business |^material issues|^WIP balances" scripts/factory-login-boundary.unit.test.mjs
node --test --test-isolation=none --test-name-pattern="every implemented sidebar route has a seeded module|sidebar has canonical items" scripts/identity-access.unit.test.mjs scripts/sidebar-menu.contract.test.mjs
$env:FACTORY_SERVICES_ENABLED='false'; $env:FACTORY_PROVISIONING_ENABLED='false'; node --conditions=react-server --experimental-strip-types scripts/run-provisioning.mjs
Set-Location ../ionflow-sales-hub; $env:FACTORY_SERVICES_ENABLED='false'; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/recover-platform-outbox.ts
node node_modules/eslint/bin/eslint.js scripts/fixtures/job-identities.mjs scripts/hub-migrations.postgres.test.mjs scripts/foliar-menu.postgres.test.mjs scripts/factory-login-boundary.unit.test.mjs app/api/stock/wip-ff/balances/route.ts src/features/material-issues/material-issue-workspace.tsx
node -e 'const fs=require("node:fs"),sha=f=>require("node:crypto").createHash("sha256").update(fs.readFileSync(f)).digest("hex");for(const d of ["migrations/platform","../ionflow-sales-hub/prisma/migrations"]){for(const f of fs.readdirSync(d).filter(f=>/^000[3-8]_|^20261226/.test(f)).sort()){console.log(f,sha(d+"/"+f+(f.endsWith(".sql")?"":"/migration.sql")))}}'
node -e 'const fs=require("node:fs"),ts=require("typescript"),source=fs.readFileSync("src/lib/constants/navigation.ts","utf8"),ast=ts.createSourceFile("navigation.ts",source,ts.ScriptTarget.Latest),nav=ast.statements.filter(ts.isVariableStatement).flatMap(n=>n.declarationList.declarations).find(d=>d.name.getText(ast)==="navigation").initializer.elements,links=nav.map(n=>n.properties.find(p=>p.name.getText(ast)==="href")?.initializer.text).filter(Boolean);console.log(new Set(links).size,links.filter(h=>!fs.existsSync("app/(factory)"+h+"/page.tsx")),links.join(" "))'
```
