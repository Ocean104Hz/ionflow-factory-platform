# Part 4 — แผนซ้อม 0003 บน Cloud SQL PostgreSQL 18.7 แยกจาก Production

28 ธันวาคม 2026 • **Sandbox ON HOLD** เก็บผลและแผนรุ่นก่อนเป็นประวัติ ห้ามใช้ขั้นตอน ACL, จำนวน membership และ checksum ด้านล่างกับ 0003 รุ่นปัจจุบัน ไม่บังคับสร้าง Cloud เพิ่ม ดู [เกณฑ์ปัจจุบัน](provisioning-identities.md) และ [checksum](release-verification.md)

## ผลตรวจความพร้อมก่อน A เวลา 11:25–11:28 น. ไทย

ผู้ใช้ยืนยันว่ายังไม่มี Sandbox ที่อนุมัติ จึงหยุดก่อนเปิด session ฐานข้อมูล ไม่เลือก instance จากชื่อหรือเวอร์ชันที่ตรงกัน ผลด้านล่างได้จาก Cloud API แบบอ่านอย่างเดียวด้วยบัญชีผู้ใช้ gcloud เดิมในเครื่อง หลังตัวเชื่อมต่อ Ionflow Gcloud ตอบ 403 ไม่ได้สลับบัญชี เปิด API หรือแก้ IAM

| รายการ | ผลตรวจและข้อจำกัด |
|---|---|
| ต้นทาง PASS | `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` สถานะ RUNNABLE, databaseInstalledVersion=POSTGRES_18_7, Enterprise พบ instance เดียวในโครงการต้นทาง ใช้เป็นแหล่ง backup เท่านั้น |
| Sandbox BLOCKED | ตรวจรายชื่อโครงการที่มองเห็นและ Cloud SQL ของโครงการ IonFlow ที่มี SQL Admin API พบ 18.7 ในอีกโครงการหนึ่ง แต่ไม่มีการอนุมัติให้ใช้ ไม่เชื่อมต่อหรือถือว่าเป็น Sandbox ยังไม่มีปลายทางให้ยืนยัน isolation, เส้นทาง proxy หรือ 180007 จาก SQL |
| Backup PASS เฉพาะ metadata | STANDARD สำรองอัตโนมัติใน asia เก็บ 7 ชุด รายการที่คืนมา 7/7 เป็น SNAPSHOT และ SUCCESSFUL ตรวจ describe ของ ID `1798390800000` สำเร็จ เริ่ม 2026-12-27 18:54:20 UTC เสร็จ 18:55:51 UTC ตรงกับ 28 ธ.ค. 01:55:51 น. ไทย เป็นหลักฐาน ณ เวลาตรวจ ไม่ตรึง ID สำหรับรอบถัดไป |
| PITR PASS เฉพาะช่วงที่รายงาน | เปิด PITR, เก็บ transaction logs ใน Cloud Storage 7 วัน [ช่วงที่ Cloud SQL รายงาน](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/pitr) จาก 2026-12-21T17:19:15.778Z ถึง 2026-12-28T04:26:52.645234807Z ณ 11:27:47 น. ไทย ต้องอ่านช่วงใหม่และเลือกจุดก่อนเปลี่ยนสิทธิ์ทุกครั้ง |
| IAM ต้นทาง PASS เฉพาะผู้ตรวจ | [projects.testIamPermissions](https://docs.cloud.google.com/resource-manager/reference/rest/v1/projects/testIamPermissions) คืนครบ 6 สิทธิ์ในโครงการต้นทางตามรายการด้านล่าง ยืนยันการอ่าน backup จริงด้วย describe ไม่ได้พิสูจน์การ login PostgreSQL หรือการมอบ Worker ให้ bootstrap |
| IAM ปลายทาง BLOCKED | ไม่มี project และผู้ซ้อมที่ยืนยันให้ตรวจสิทธิ์ปลายทาง ห้ามนำผลของต้นทางไปแทน ก่อนขออนุมัติสร้างและกู้ลง instance ใหม่ ให้ตรวจ `cloudsql.instances.create` และ `cloudsql.instances.restoreBackup` ที่ปลายทาง และ `cloudsql.backupRuns.get` ที่ต้นทางภายใต้ตัวตนผู้กู้จริง ตรวจข้อจำกัด VPC Service Controls, CMEK หากใช้ และการตั้งค่าเครือข่ายปลายทางตาม [การกู้ข้ามโครงการ](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restoring) และ [สิทธิ์ Cloud SQL](https://docs.cloud.google.com/sql/docs/postgres/iam-permissions) |
| Restore NOT RUN | ตรวจ 100 operations ล่าสุดของต้นทาง ไม่พบรายการที่สถานะต่างจาก DONE พบ RESTORE_VOLUME วันที่ 6 พ.ย. 2026 หนึ่งครั้ง ไม่มีหลักฐานเชื่อมโยงกับการกู้ backup ที่ตรวจไป Sandbox 18.7 จึงยังไม่ผ่านการทดสอบ restore, RPO/RTO หรือ F |
| ฐานข้อมูลและการซ้อม NOT RUN | ยังไม่ตรวจผู้มอบ postgres, platform_bootstrap_admin, Worker, PUBLIC และผู้รับผลกระทบ 12 บัญชีบนสำเนา ผล catalog เดิมอยู่ใน [รายการเปลี่ยนสิทธิ์](0003-change-list.md) ไม่มีการใช้ SQL กับฐานจริงในรอบนี้ |

คำสั่งอ่านที่ใช้ตรวจต้นทาง สรุปเฉพาะฟิลด์ที่ใช้ตัดสินใจ โดยไม่แสดงข้อมูลล็อกอินหรือที่อยู่เครือข่าย

```powershell
gcloud projects list --quiet --filter="lifecycleState=ACTIVE" --format="value(projectId)"
gcloud sql instances list --project=ionflow-data-prod --quiet --format="table(name,state,databaseInstalledVersion,region)"
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod --quiet --format="json(connectionName,state,databaseVersion,databaseInstalledVersion,instanceType,region,settings.backupConfiguration,settings.edition,settings.locationPreference.zone,settings.ipConfiguration.ipv4Enabled,earliestRecoveryTime,latestRecoveryTime,diskEncryptionConfiguration.kind,maintenanceVersion)"
gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=8 --quiet --format="table(id,status,type,backupKind,startTime,endTime,location,databaseVersion)"
gcloud sql backups describe 1798390800000 --instance=ionflow-central-postgres --project=ionflow-data-prod --quiet --format="json(id,instance,status,type,backupKind,location,windowStartTime,endTime,databaseVersion,diskEncryptionConfiguration.kind,diskEncryptionStatus.kind,backupTier)"
gcloud sql instances get-latest-recovery-time ionflow-central-postgres --project=ionflow-data-prod --quiet --format="json(earliestRecoveryTime,latestRecoveryTime)"
gcloud sql operations list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=100 --format="json(operationType,status,startTime,endTime,error.errors.code,backupContext.backupId)" --quiet
```

ตรวจสิทธิ์ด้วย Google Cloud SDK `projects_api.TestIamPermissions` (Resource Manager v1) บน `ionflow-data-prod` ได้ `cloudsql.instances.get`, `cloudsql.instances.list`, `cloudsql.backupRuns.list`, `cloudsql.backupRuns.get`, `cloudsql.instances.connect` และ `cloudsql.instances.login` ไม่ได้เรียกคำสั่งเขียนเพื่อทดสอบสิทธิ์

## ขอบเขตแผนซ้อม

เป้าหมายคือพิสูจน์ว่าผู้มอบสร้าง membership ที่ถูกต้องได้ แอปและบริการเดิมยังทำงานหลังจำกัด public และสามารถกู้คืนจากแต่ละจุดที่หยุดได้ ขอบเขตจบหลัง [0003 ฉบับเดิม](../migrations/platform/0003_factory_provisioning_gateway.up.sql) ก่อน 0004 ไม่มีการตั้งรหัสผ่าน เริ่ม Job สร้างโรงงาน ใช้ migration ของ Hub หรือเปลี่ยน traffic

คง `FACTORY_PROVISIONING_ENABLED=false`, `FACTORY_SERVICES_ENABLED=false`, `REVIEW_REQUIRED`, `executable=false` และรายการอนุมัติ template ว่างตลอดการซ้อม แผนนี้ยังไม่อนุมัติการสร้างทรัพยากร การกู้ข้อมูล การแก้ IAM, ACL หรือการรัน migration

## 1. ยืนยันสภาพแวดล้อมก่อนเปิด session

- ผู้อนุมัติข้อมูลและ DBA ระบุเลขงาน ผู้ดูแล sandbox ผู้ทวนเป้าหมายคนที่สอง เขตข้อมูล งบประมาณ ช่วงเวลา RTO/RPO ที่ตกลง อายุสำเนาและผู้รับผิดชอบปิดสิทธิ์และล้างสำเนาหลังอนุมัติ เก็บหลักฐานในพื้นที่ควบคุม บันทึกเฉพาะ metadata ผลตรวจและเวลา ไม่ส่งแถวธุรกิจ connection string ค่าจาก secret หรือข้อมูลล็อกอินเข้า Git หรือ log
- ต้องมี **instance คนละตัวในโครงการทดสอบแยก** ที่อนุมัติและไม่มี workload อื่นร่วม ห้ามใช้ฐานอื่นใน instance จริงเพราะ [roles มีผลทั้ง cluster](https://www.postgresql.org/docs/18/database-roles.html) ห้ามใช้ `ionflow-data-prod`, `ionflow-data-prod:asia-southeast3:ionflow-central-postgres`, proxy เดิม `127.0.0.1:5433`, ค่าเริ่มต้นจากแอปหรือ `.env.local` รวมถึง endpoint ที่สลับปลายทางเองได้
- ก่อนนำข้อมูลเข้า ต้องแยกเครือข่ายและตัวตน จำกัดการเข้าถึงเฉพาะผู้ซ้อม ปิดเส้นทางไป Production และการส่งออกผ่าน scheduler, Worker, outbox, webhook, replication ไปภายนอก, Firebase, GCS, Secrets และ Hub จริง ห้ามนำ credential จริงมาใช้ หากการกู้คืนอาจทำให้ข้อมูลหรือบัญชีเดิมเข้าถึงได้โดยไม่ได้รับอนุญาต ให้หยุดก่อนกู้ ไม่ทดสอบด้วยระบบปลายทางจริง
- DBA ทบทวน [ข้อจำกัดการ restore](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore) และนโยบายข้อมูล ตรวจ backup ID, เวลา UTC, PITR window, การเข้าถึงกุญแจที่จำเป็น และสิทธิ์กู้ข้ามโครงการก่อนขออนุมัติ ใช้สำเนาที่อนุมัติให้กู้ไป **เป้าหมายใหม่ที่แยกเท่านั้น** ห้ามเขียนทับ instance ที่มีอยู่ ตรวจการปกปิดข้อมูลและความเทียบเท่าของ catalog, roles, grantors, ACL, extensions และ flags หลัง restore หากได้เพียง fixture ให้รายงานผลจำลองและคงการทดสอบ restore เป็น BLOCKED
- ลงทะเบียน project ID, instance ID, region, connectionName, proxy process และพอร์ตใหม่แบบเจาะจง ตรวจจากหน้ารายละเอียด [Cloud SQL instance](https://docs.cloud.google.com/sql/docs/postgres/admin-api/rest/v1/instances) รวม `databaseInstalledVersion` เทียบกับเอกสารอนุมัติและเส้นทาง proxy จริงทุกครั้งที่เปิด session ใช้เครื่องซ้อมที่ไม่มีสิทธิ์เชื่อม Production อย่าใช้ชื่อฐานเป็นหลักฐานยืนยัน instance หากยืนยันไม่ได้ให้หยุด
- หลังตรวจเส้นทางแล้ว ใช้ session ใหม่ที่ไม่ผ่าน pool ตรวจด้านล่างทุกครั้ง ชื่อฐานต้องเป็น `production` **ภายใน sandbox เท่านั้น** เพราะ 0003 บังคับชื่อและตรวจแค่ major 18 ต้องได้ `180007`, `replica=false`, `ro=on` และ session_user ตรงผู้ปฏิบัติงานและ current_user มิฉะนั้นหยุด [Cloud SQL เป็นผู้กำหนด minor version](https://docs.cloud.google.com/sql/docs/postgres/db-versions) ห้ามอนุมานจาก POSTGRES_18 หรือใช้รุ่นอื่นแทน

```sql
BEGIN READ ONLY;
SELECT current_database(), session_user, current_user, current_setting('server_version'),
       current_setting('server_version_num')::int AS version_num,
       current_setting('transaction_read_only') AS ro, pg_is_in_recovery() AS replica;
ROLLBACK;
```

## 2. หลักฐานและลำดับซ้อมสำหรับ DBA หลังได้รับอนุมัติ

ใช้ client ที่หยุดเมื่อผิดพลาด เช่น psql เปิด `-X -v ON_ERROR_STOP=1` ไม่ใช้ `--single-transaction` กับไฟล์ที่จัดการ transaction เอง แยก session ตามผู้ปฏิบัติงาน ไม่สวมบทบาท bootstrap แทนการ login บน Cloud เก็บผล [0003-impact.sql](../scripts/release/0003-impact.sql) ทั้ง 9 ชุดใน session ใหม่ทุกจุด พร้อม ACL เต็มที่แยก owner, grantor, grantee, grant option และ membership ทั้งสองทิศทาง เก็บผลเฉพาะที่ต้องใช้ในพื้นที่จำกัดสิทธิ์

| จุดตรวจ | ผู้รับผิดชอบและสิ่งที่ต้องทำ | ผลที่ต้องเห็นจาก required_edges / all_edges / new_roles และ public_usage |
|---|---|---|
| A ก่อนแก้ | DBA เทียบ [รายงานฐานเดิม](0003-change-list.md) และ [หลักฐาน migration](release-verification.md) กับสำเนา ตรวจ checksum, catalog ถึง 0002, owner และตารางทะเบียน 5 ตัว, สิทธิ์ Worker, คิวว่าง, ไม่มีผลของ 0003 ขึ้นไป และ Hub history เท่าเดิม ห้ามสรุปจากตาราง history ที่ไม่มีใน registry | 0 / 0 / 0 และ true ตาม snapshot เดิม หากต่างหยุดทบทวน ไม่รัน 0001–0002 ซ้ำ |
| B ซ้อมแล้วทิ้ง | DBA ใช้ postgres ที่ได้รับอนุญาตลอง [membership](0003-remediation.md#worker-membership) ในธุรกรรมแล้ว ROLLBACK แยกจากเจ้าของ public ที่ลอง [จำกัด USAGE](0003-remediation.md#สิทธิ์-schema-public) แล้ว ROLLBACK ไม่ใช้ชื่อ fixture หรือ grant เพิ่มโดยพลการ | ภายในครั้งแรก 1 / 1 / 0 และ true ครั้งสอง 0 / 0 / 0 และ false หลังจบแต่ละครั้งต้องกลับ A พร้อมผลทั้ง 12 บัญชี |
| C ยืนยัน membership บนสำเนา | หลังทวนผล B และอนุมัติการบันทึกบน sandbox ให้ DBA บันทึกเฉพาะ Worker → platform_bootstrap_admin ตรวจ grantor ที่ระบบบันทึกจริงและสิทธิ์ที่มีผลจาก session ใหม่ | 1 / 1 / 0 และ true ต้องได้ ADMIN TRUE, INHERIT FALSE, SET FALSE เท่านั้น Worker คง NOLOGIN, NOINHERIT เว็บไม่เป็นสมาชิก |
| D ยืนยัน ACL บนสำเนา | หลังเจ้าของงานรับรองรายชื่อ ให้ผู้มีอำนาจใน schema จำกัดเฉพาะ USAGE จาก PUBLIC ด้วย RESTRICT ในฐานนี้ คงสิทธิ์อื่นทั้งหมด ทวนตารางด้านล่างจาก connection ใหม่ จากนั้น login เป็น platform_bootstrap_admin รัน [platform-preflight.sql](../scripts/release/platform-preflight.sql) ต้องผ่าน | 1 / 1 / 0 และ false ไม่มี CREATE จาก PUBLIC ไม่มีสิทธิ์ USAGE/CREATE บน public ของ Worker คู่ bootstrap มี can_admin=true, can_set=false, inherited=false |
| E ใช้ 0003 เพียงครั้งเดียว | เมื่อ A–D ผ่านและได้รับอนุมัติซ้อม migration แยก ให้ platform_bootstrap_admin ตรวจเป้าหมายซ้ำ ใช้ไฟล์ต้นฉบับจน COMMIT เปิด session ใหม่รัน [0003-postflight.sql](../scripts/release/0003-postflight.sql) และรายงานผลกระทบ ตรวจแอปและบริการอีกครั้ง | 1 / 2 / 3 และ false แถวที่สองคือ Worker → Worker login ต้องตรงคู่ รายงาน grantor ต้องอธิบายได้ หยุดก่อน 0004 |
| F ซ้อมกู้คืน | DBA และเจ้าของงานตรวจสำเนากู้ใหม่ที่แยกจากเป้าหมาย E ตามหัวข้อ 4 | ต้องกลับ A ทั้งสิทธิ์และการใช้งาน บันทึกเวลากู้และจุดข้อมูลเทียบเป้า |

สำหรับ B ใช้เฉพาะ SELECT/CTE จากรายงานภายใน transaction เดิม เช่นส่วนระหว่าง `-- BEGIN reviewed accounts` และ `-- END reviewed accounts` ห้ามซ้อนไฟล์เต็มซึ่งมี BEGIN และ ROLLBACK ของตัวเอง ตรวจซ้ำจาก session ใหม่หลังจบเสมอ หยุดเมื่อมี warning เรื่อง grant, ไม่ได้จำนวนแถวตามเกณฑ์ หรือ lock/statement timeout ห้ามขยายสิทธิ์เพื่อฝืนให้ผ่าน

- postgres เป็นผู้มอบที่เสนอเท่านั้น ผลเดิมของ postgres และ bootstrap แสดง effective ADMIN แต่ไม่มีแถวตรง ห้ามให้ bootstrap มอบให้ตัวเอง ใช้บัญชีระบบ หรือใช้ postgres รัน 0003 ถ้า Cloud SQL ปฏิเสธ ให้เก็บ SQLSTATE และให้ DBA ทบทวนกับผู้ให้บริการ
- SHA-256 ของไฟล์ 0003 ที่ตรวจรอบนี้ `92c6173e99a70d4f46ee89fd315d0722ecec80112f64240ed7fc51417b2092bc` เทียบ bytes กับชุดที่อนุมัติจริงก่อนรัน ถ้าต่างให้หยุดทวน รวมถึง line endings
- หลัง E ต้องได้สองคู่ Job → login ของตัวเองแบบ SET TRUE, INHERIT FALSE, ADMIN FALSE เฉพาะ Provisioner มี CREATEROLE และ CREATE ฐานในกลุ่มนี้ ทั้ง Job เป็น NOLOGIN ทั้ง login มี CONNECT ไม่มี CREATE และต้นฉบับใช้ PASSWORD NULL ตรวจแถว ADMIN ที่เกิดจากการสร้าง role แยก ไม่ให้ SET/INHERIT แก่ bootstrap ห้ามเว็บเห็นสิทธิ์ Job ตรวจว่า Worker มีเพียง USAGE ของ platform_admin ในกลุ่ม schema แอปและคงสิทธิ์ตาราง/คอลัมน์ตาม 0002 จนถึง 0004 ตรวจสิทธิ์ทั้งสี่ role ในฐานอื่นด้วยก่อนยอมรับความเสี่ยงของ CONNECT ผ่าน PUBLIC
- จุดตรวจใหม่นี้ตรวจ catalog ของบทบาทและสิทธิ์ ไม่พิสูจน์ authentication, รหัสผ่าน, การทำงานของบริการ หรือ target Cloud ด้วยตัวเอง ไม่ใช้ `platform-postflight.sql` ของปลายชุด 0008 ที่จุด E

### ตรวจผู้มอบก่อนและหลังการซ้อม

ใช้สอง SELECT นี้ใน session ที่ตรวจเป้าหมายแล้ว ภายใน transaction ที่กำลังซ้อม B ก่อน ROLLBACK และใน transaction อ่านอย่างเดียวเมื่อเก็บผลแต่ละจุด เทียบเป็นชุดแถวกับ A รวมผู้มอบและสิทธิ์ให้ต่อ เก็บเฉพาะในพื้นที่ควบคุม ผู้ปฏิบัติที่ login กับ grantor ที่ PostgreSQL บันทึกอาจต่างกัน ต้องให้ DBA ยืนยันที่มาได้

```sql
SELECT m.roleid::regrole AS granted_role, m.member::regrole AS recipient,
       m.grantor::regrole AS grantor, m.admin_option, m.inherit_option, m.set_option
FROM pg_catalog.pg_auth_members m
WHERE 'platform_provisioning_worker'::regrole IN (m.roleid, m.member)
ORDER BY 1, 2, 3;

SELECT n.nspname, n.nspowner::regrole AS owner_role, a.grantor::regrole AS grantor,
       CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS recipient,
       a.privilege_type, a.is_grantable
FROM pg_catalog.pg_namespace n
CROSS JOIN LATERAL pg_catalog.aclexplode(
  coalesce(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
WHERE n.nspname IN ('public', 'shared')
ORDER BY 1, 2, 3, 4, 5;
```

## 3. ตารางตรวจผลกระทบ 12 บัญชี

อ้างอิงการอ่านจริงรอบก่อนวันที่ 28 ธันวาคม 2026 เวลา 07:01–07:03 น. ไทย ทุกแถวด้านล่างยัง **NOT RUN บน Cloud แยก** เก็บผลรายชื่อที่ A, B ก่อนและหลัง ROLLBACK, C, D, E และ F พร้อมชื่อผู้รับรอง ค่าที่คาดเมื่อยังไม่มีข้อยกเว้นคือ `roles=logins=1`, `creators=0`, `worker_admin=false` ทุกจุด `public_only=1` และ `effective_public_usage=true` ที่ A, C, F เปลี่ยนเป็น 0 และ false ที่ D, E บัญชีที่มีข้อยกเว้นซึ่งอนุมัติภายหลังต้องได้ 0 และ true พร้อมหลักฐาน grant แยก

| บัญชี | สิทธิ์ที่ต้องคงบน schema หลัก / USAGE ของ shared | หลักฐานจากผู้รับผิดชอบบน sandbox |
|---|---|---|
| foliar_fertilizer_app | USAGE / ไม่มี | อ่าน app_modules และ stock ตามสิทธิ์ ตรวจเกณฑ์เมนู 29 รายการ ปฏิเสธ schema Hub |
| foliar_fertilizer_owner | เป็นเจ้าของและ CREATE / ไม่มี | ตรวจ owner, search_path และ DDL ที่ระบุ schema ในธุรกรรมซ้อมแล้วทิ้ง |
| ionflow_sales_hub_app | USAGE / มี | อ่าน factory_orders, receipt และเอกสารผ่าน Prisma ปฏิเสธ schema Foliar ไม่มีส่ง Event |
| ionflow_sales_hub_owner | เป็นเจ้าของและ CREATE / มี | ตรวจสิทธิ์และประวัติ Prisma เดิม ไม่มี migration เพิ่ม |
| platform_admin_app | USAGE / ไม่มี | อ่านทะเบียน ไม่ได้สิทธิ์เปลี่ยน status, bootstrap หรือ Job |
| iflow_asset_fleet_app | USAGE / ไม่มี | เจ้าของ Asset Fleet ตรวจงานอ่านและ pool ใหม่ |
| iflow_asset_fleet_owner | เป็นเจ้าของและ CREATE / ไม่มี | ตรวจ DDL และเส้นทาง import โดยไม่ติดต่อระบบจริง |
| ifoam_app | USAGE / มี | เจ้าของ iFoam ตรวจการอ่าน schema หลักและ shared ผ่าน connection ใหม่ |
| ifoam_owner | เป็นเจ้าของและ CREATE / ไม่มี | ตรวจ maintenance, migration tooling และ search_path |
| cloudsqlconnpooladmin | ระบบ / ไม่มี | ผู้ดูแล Cloud SQL ตรวจ managed pooling และการเชื่อมต่อใหม่ |
| cloudsqlobservability | ระบบ / ไม่มี | ตรวจความต่อเนื่องของข้อมูลติดตามและ permission errors |
| cloudsqlreplica | ระบบ / ไม่มี | ตรวจสุขภาพ replication ที่แยกและได้รับอนุมัติ หรือหลักฐานจากผู้ให้บริการ |

- ทั้ง 5 runtime ห้ามได้ CREATE บน schema หลัก ผลสองแอปต้องได้ probe_select=true, cross_schema=false, worker_member=false ตรวจสิทธิ์ผ่าน catalog ก่อน เจ้าของงานทดสอบด้วยบัญชีสำหรับสำเนาและข้อมูลสังเคราะห์ในสภาพแวดล้อมที่อนุญาตเท่านั้น ไม่เปิด flags เพื่อทดสอบ บันทึกผลการเชื่อมต่อเดิมและใหม่แยกจากผล catalog
- คง ACL ของ shared, pg_database_owner และสิทธิ์แยกของ cloudsqlsuperuser จำนวนข้อเสนอ USAGE ทดแทนขณะนี้เป็น **0** หากพบผู้พึ่งพาให้หยุด ระบุ role, object และการอนุมัติก่อนประเมินใหม่ ไม่ให้สิทธิ์เพิ่มทั้งกลุ่ม ไม่แตะ [บัญชีระบบ Cloud SQL](https://docs.cloud.google.com/sql/docs/postgres/users) ไม่ login แทน หากไม่มีบริการเทียบเท่าหรือไม่มีหลักฐานให้คง BLOCKED
- ตรวจบัญชีหาย, ค่า NULL ที่ไม่คาดหมาย, other_logins, บทบาท NOLOGIN ที่เคยมี USAGE 10 ราย, group/SET ROLE, dynamic SQL, extension และฐานอื่นอีก 2 ฐานที่ใช้ role ร่วมกันเทียบกับ A แยกผลตามฐานและขอบเขตที่ได้รับอนุญาต ตัวเลขเดิมเป็นจุดเทียบ ห้ามสร้างบัญชีระบบให้ยอดตรงหรือมองข้ามความต่างที่ยังอธิบายไม่ได้

## 4. Rollback และการตัดสินใจเมื่อผลไม่แน่นอน

| จุดที่หยุด | สิ่งที่ทำและเกณฑ์กู้คืน |
|---|---|
| ก่อน COMMIT ของ membership หรือ ACL | ROLLBACK ใน session ของผู้เปลี่ยน ตรวจจาก session ใหม่เทียบ snapshot ก่อนธุรกรรมนั้น รวม grantor และ 12 บัญชี ถ้า session ขาดให้ตรวจผลก่อนสรุป |
| C หรือ D บันทึกแล้ว แต่ยังไม่มี role ใหม่ | หยุดผู้เขียน ตรวจว่าไม่มีการเปลี่ยนแทรกหรือผู้รับสิทธิ์ต่อ ใช้แผนย้อนที่อนุมัติแยกโดยผู้มอบเดิม ย้อน ACL ไปตาม snapshot ก่อน D รวมข้อยกเว้นที่เพิ่มเฉพาะรอบ จากนั้นย้อนเฉพาะ membership ที่เพิ่มใน C แบบ RESTRICT ตรวจกลับ A หากไม่แน่ใจให้กู้สำเนาใหม่ ห้าม CASCADE |
| 0003 ล้มเหลวใน transaction | [0003 จัดการ BEGIN และ COMMIT เอง](https://www.postgresql.org/docs/18/sql-begin.html) ห้ามใช้ transaction ครอบเพื่อหวัง ROLLBACK หลังไฟล์จบ ยกเลิก transaction ที่ค้าง ตรวจจาก session ใหม่ว่ากลับ D จริง ไม่มี role ใหม่และ C/D ยังมีผล หากต้องกลับ A ให้ใช้ขั้นก่อนหน้า |
| หลุดช่วง COMMIT หรือผลไม่ชัดเจน | หยุด retry และ Job ยืนยันว่า session เดิมจบแล้ว ให้ DBA ตรวจ transaction และ lock ที่เกี่ยวข้อง เปิด session อ่านอย่างเดียวใหม่ตรวจรายงานเทียบ D/E และบันทึกการรัน ถ้าตรง E ใช้ postflight ห้ามรันซ้ำ ถ้าตรง D ให้หาสาเหตุก่อนอนุมัติใหม่ ถ้ามี role บางส่วนหรือข้อมูลขัดกันให้แยกสำเนาเก็บหลักฐานและหยุด |
| E บันทึกแล้วหรือ postflight ไม่ผ่าน | คง flags ปิด ห้ามเปิด PUBLIC คืนเพราะ Job อาจได้รับสิทธิ์ ห้าม DROP ROLE, แก้ history หรือใช้ down script ที่ไม่ได้ทบทวน เก็บหลักฐาน ให้ DBA เลือกวิธีแก้ไปข้างหน้าที่อนุมัติแยก หรือกู้ baseline ก่อน C ลง **sandbox ใหม่** ที่ได้รับอนุมัติ ตรวจข้อ 1 ใหม่และทำ F เทียบ A ไม่กู้ทับต้นทาง |

**บันทึกส่งมอบต่อรอบ** ระบุเลขงานและผู้รับรอง เป้าหมายที่ตรวจแล้ว เวลาต้นทางและเวลากู้จริง UTC เวอร์ชัน SHA-256 จุด A–F ผล ACL/สมาชิกและผู้มอบก่อน–หลัง ผลรายบัญชีทั้ง 12 และฐานร่วม ผลทดสอบแอป ข้อผิดพลาดที่ลบข้อมูลลับแล้ว ระยะกู้คืน ส่วนต่างของจุดข้อมูล และการจัดการสำเนาหลังจบ ใช้ PASS / FAIL / NOT RUN / BLOCKED แยกกัน ต้องผ่านทุกจุดและไม่มีผลกระทบค้างจึงเสนอขออนุมัติเปลี่ยนจริงแยกได้ ผลซ้อมไม่อนุมัติ Production หรือ Part 5 อัตโนมัติ

## 5. หลักฐานในเครื่องจากรอบเตรียมแผนก่อนตรวจ Cloud

[ชุดทดสอบเฉพาะส่วน](../scripts/0003-impact.postgres.test.mjs) ใช้ PostgreSQL 18.6 ชั่วคราว บัญชีสังเคราะห์ทั้งหมด รวมชื่อจำลองของระบบ Cloud SQL ไม่มีการติดต่อฐานจริง ทดสอบความต่างของสิทธิ์ทั้ง 12 บัญชี การย้อน ACL, membership ผิดแบบ, การล้มเหลวหลังเริ่มสร้าง role, การผ่าน 0003 และตรวจจาก session ใหม่ รวมกรณีมี grant เกิน ไม่จำลองอำนาจผู้มอบแบบ Cloud SQL หรือการ restore จริง

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --test scripts/0003-impact.postgres.test.mjs
node node_modules/eslint/bin/eslint.js scripts/0003-impact.postgres.test.mjs
```

ผลสุดท้าย PASS 9/9 รวม parent และ ESLint PASS รอบแรกของ postflight พบ 42501 จากการ resolve function ใน schema ที่ bootstrap ไม่ได้ USAGE โดยตรง จึงเปลี่ยนเป็นตรวจ pg_proc กับ pg_namespace โดยไม่เพิ่มสิทธิ์ ไม่มีการรัน Cloud SQL 18.7, restore, Production migration, build หรือ deploy ในรอบนี้

ตรวจเพิ่มแยกด้วย `node --input-type=module -e` และ fixture scratchDatabase เดิม ดึง SQL ทั้งสองบล็อกในเอกสารนี้ไปรันบนฐานชั่วคราว PASS 1/1 อ่านค่า 180006 และยืนยันแถว grantor กับ PUBLIC USAGE ได้ ผลเวอร์ชันนี้ต้องหยุดที่ข้อ 1 หากเป็นการซ้อม Cloud
