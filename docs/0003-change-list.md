# Part 4 — รายการเสนอเปลี่ยนสิทธิ์ก่อน Migration 0003

> **เก็บเป็นประวัติ** ข้อเสนอถอน PUBLIC และขอ Sandbox ด้านล่างถูกพักไว้ ไม่ต้องดำเนินการหรือขออนุมัติรายการนี้ ดู [เกณฑ์ที่ใช้แทน](provisioning-identities.md)

**สถานะ HOLD** ตรวจแบบอ่านอย่างเดียวเมื่อ 28 ธันวาคม 2026 เวลา 07:01–07:03 น. ไทย ยังไม่อนุมัติการเปลี่ยน ACL, membership หรือ migration บนระบบจริง รายชื่อนี้เป็นรายงานผลกระทบ ไม่ใช่รายการสั่ง GRANT

[รายงาน SQL](../scripts/release/0003-impact.sql) • [วิธีซ้อมและย้อนกลับ](0003-remediation.md) • [เงื่อนไข 0003](../migrations/platform/0003_factory_provisioning_gateway.up.sql) • [Preflight](../scripts/release/platform-preflight.sql)

## ผลทดสอบขอบเขตสิทธิ์และข้อเสนอให้ตัดสินใจ 28 ธันวาคม 2026

**คง 0003 เดิม** ตรวจ [Job](../src/server/platform-admin/provisioning/job-identity.ts), [Gateway](../src/server/platform-admin/provisioning/database-gateway.ts) และ [Runtime](../src/server/factory-runtime/runtime-role.ts) แล้ว ทุกชั้นต้องป้องกันการใช้ schema อื่น แม้ไม่มีตารางใน public วันนี้ สิทธิ์จาก [PUBLIC](https://www.postgresql.org/docs/18/sql-grant.html) ยังครอบคลุม role ใหม่ทั้งหมด [การทดสอบบน 18.6](../scripts/0003-impact.postgres.test.mjs) ยืนยันว่าแม้ถอน USAGE จาก Worker เฉพาะรายและกำหนด search_path โดยตัด public ออก Worker ยังเรียก public.fixture_probe() ที่อนุญาต EXECUTE ตามค่าเริ่มต้นได้ การถอนจาก PUBLIC ในฐานนี้จึงจำเป็นภายใต้ข้อกำหนดเดิม ห้ามเพียงยกเว้นชื่อ public ในตัวตรวจ

ในการทดลองแบบ ROLLBACK การให้ USAGE ตรงเฉพาะ 9 บัญชีแอปและเจ้าของจำลองก่อนถอนจาก PUBLIC คงการเข้าถึงเดิมของทั้ง 9 ได้โดยไม่ให้ CREATE และ Worker ไม่ได้ USAGE ผลของ 3 บัญชีระบบจำลองยังเปลี่ยน จึงห้ามรับรองผลกับบริการ Cloud หรือให้สิทธิ์จริงทั้ง 9 โดยอัตโนมัติ เลือกเฉพาะผู้พึ่งพาที่ได้รับการยืนยัน การทดสอบ Prisma ตามลำดับจริง 72+3 ผ่านโดยไม่ให้ USAGE ทดแทนแก่ Hub ทั้ง app และ owner อ่าน factory_orders ได้และแอปยังอ่าน history ไม่ได้

ทดสอบด้วย CREATEROLE ทั้งไม่มี membership และมี membership แบบ ADMIN FALSE แล้วมอบ SET ให้ login ไม่ได้ทั้งสองกรณี (42501) หลัง 0003 การถอน ADMIN OPTION จาก bootstrap ด้วย RESTRICT ถูกปฏิเสธ (2BP01) เพราะ [grant ต่อเนื่องขึ้นกับผู้มอบ](https://www.postgresql.org/docs/18/sql-revoke.html) ให้คง ADMIN TRUE เฉพาะคู่ Worker → bootstrap ที่ SET FALSE และ INHERIT FALSE ส่วน Worker → login คง ADMIN FALSE, SET TRUE, INHERIT FALSE การทดสอบนี้ไม่พิสูจน์อำนาจ postgres แบบ Cloud SQL

## ขอบเขตที่เสนอให้อนุมัติครั้งเดียว ยังไม่ได้สร้างหรือจองชื่อ

- เสนอ project `ionflow-0003-sbx` ในองค์กรและบัญชีเรียกเก็บเงินที่ผู้ดูแลอนุมัติ ภูมิภาค `asia-southeast3`, Cloud SQL Enterprise PostgreSQL **18.7** แบบ Zonal `db-g1-small` SSD 10 GB ตามขนาดต้นทาง ใช้ `if-0003-rehearsal` สำหรับซ้อมและ `if-0003-restore` สำหรับตรวจ F ไม่เกิน 8 ชั่วโมงต่อตัว หยุดถ้าชื่อไม่ว่าง ขนาดไม่พอ หรือยืนยัน minor ไม่ได้ ห้ามเลือกฐานที่มีงานอื่น
- [ราคาเครื่องกรุงเทพฯ โดยประมาณ](https://instances.usage.ai/gcp/sql/region/asia-southeast3) 0.0368 USD/ชั่วโมง/ตัว และใช้ [ราคา SSD อ้างอิง](https://cloud.google.com/sql/pricing) 0.000232877 USD/GiB-ชั่วโมง คิดที่ 10 GiB เป็นประมาณ **0.31 USD ต่อ 8 ชั่วโมง หรือ 0.63 USD รวม 16 instance-hours** เสนอวงเงิน 5 USD รวมส่วนเผื่อ ทวนราคา region และรายการเครือข่าย, logs, backup ที่เก็บเพิ่มและภาษีก่อนเริ่ม ราคาเป็นค่าประเมิน ไม่ใช่การตั้งเพดานค่าใช้จ่ายอัตโนมัติ
- ผู้ดูแลองค์กรจัดเตรียม project, billing, Cloud SQL Admin API และเครือข่ายส่วนตัวแยก DBA ใช้ `cloudsql.backupRuns.get` บนต้นทาง กับ `cloudsql.instances.create/restoreBackup/get/list/connect/delete` บน Sandbox เท่านั้น (แต่ละชื่อใช้ prefix cloudsql.instances.) ให้ update เฉพาะเมื่อจำเป็นกับ deletion protection ผู้ทำงานฐานข้อมูลใช้บัญชีซ้อมแยกตามหน้าที่ ห้ามเพิ่ม IAM ต้นทางหรือให้เว็บรับสิทธิ์ดังกล่าว [ข้อกำหนดการ restore](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restoring)
- ขออนุมัติสำเนาข้อมูลภายใต้การควบคุมของเจ้าของข้อมูล ปิด public IP และเส้นทางไป Production ตั้งแต่ restore ไม่ใช้ credential จริง ไม่มี Worker, scheduler หรือ integration ขาออก ตรวจผ่าน session DBA เฉพาะ sandbox ไม่แก้ [job-pools.ts](../src/server/platform-admin/provisioning/job-pools.ts) ที่ตรึงปลายทางจริง คง flags ปิด ใช้ [เกณฑ์ A–F เดิม](0003-rehearsal.md) ห้ามเปลี่ยนสิทธิ์บน Production
- หลังจบหรือถึงกรอบเวลา ปิด session และ proxy บันทึกเฉพาะผลที่ตัดข้อมูลลับ ทวน project และชื่อทั้งสองตัว ปิด deletion protection เฉพาะเป้าหมายเมื่ออนุญาต แล้ว [ลบ instance ซ้อม](https://docs.cloud.google.com/sql/docs/postgres/delete-instance) โดยไม่เก็บ final backup หากนโยบายอนุญาต ตรวจสำเนาและค่าใช้จ่ายค้าง ถอนสิทธิ์ชั่วคราวและให้ผู้ดูแลปิด project เฉพาะที่สร้างเพื่อซ้อม ห้ามลบ backup ต้นทาง

## กลุ่มบัญชีที่อาจเสีย USAGE บน public

ยืนยัน `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน production เวอร์ชัน 18.7 ผ่าน proxy เดิม ใช้ platform_admin_app อ่าน catalog ในธุรกรรม REPEATABLE READ READ ONLY โดยตรวจปลายทาง session และ transaction_read_only ก่อนอ่าน แล้ว ROLLBACK ไม่สวมบทบาทหรือทดสอบคำสั่งเขียนบนฐานจริง

เกณฑ์คัดเลือกคือมี LOGIN, CONNECT และ USAGE ที่ประเมินว่าจะหายหากถอนจาก PUBLIC โดยไม่นับผู้ที่ยังมีสิทธิ์ผ่านเจ้าของ, superuser หรือ grant อื่นที่สืบทอดได้ พบ 12/12 ไม่มีบัญชีนอกกลุ่มที่เข้าเกณฑ์ ทั้ง 12 ไม่มี CREATE บน public และไม่มี ADMIN ของ Worker คอลัมน์ shared แสดง USAGE แยกจาก public

| บัญชี | หน้าที่และ schema หลัก | shared | ข้อเสนอที่ต้องให้เจ้าของงานยืนยัน |
|---|---|---|---|
| `foliar_fertilizer_app` | runtime ของ foliar_fertilizer | ไม่มี | คง schema เดิม ตรวจ login, เมนูและ stock บนสำเนา ไม่เสนอ grant เพิ่ม |
| `foliar_fertilizer_owner` | เจ้าของ foliar_fertilizer | ไม่มี | ตรวจ DDL และงานเก่าที่ไม่ระบุ schema |
| `ionflow_sales_hub_app` | runtime ของ ionflow_sales_hub | มี | คง shared ตรวจ Prisma, order, receipt และเอกสาร |
| `ionflow_sales_hub_owner` | เจ้าของ ionflow_sales_hub | มี | คง shared ตรวจ schema ของ Prisma และประวัติ migration |
| `platform_admin_app` | runtime ของ platform_admin | ไม่มี | คงสิทธิ์ทะเบียนเดิม ห้ามรับ Worker หรือ bootstrap |
| `iflow_asset_fleet_app` | runtime ของ iflow_asset_fleet | ไม่มี | รอเจ้าของ Asset Fleet ตรวจงานอ่านและงานภายนอก |
| `iflow_asset_fleet_owner` | เจ้าของ iflow_asset_fleet | ไม่มี | รอเจ้าของตรวจ DDL และเครื่องมือนำเข้าข้อมูล |
| `ifoam_app` | runtime ของ ifoam | มี | คง shared รอเจ้าของตรวจแอปและ integration |
| `ifoam_owner` | เจ้าของ ifoam | ไม่มี | รอเจ้าของตรวจ migration และ maintenance |
| `cloudsqlconnpooladmin` | ระบบจัดการ connection pool ของ Cloud SQL | ไม่มี | ห้ามแก้รายบัญชี ยืนยันผลต่อ managed pooling |
| `cloudsqlobservability` | ระบบติดตามฐานข้อมูล Cloud SQL | ไม่มี | ห้ามแก้รายบัญชี ยืนยันการเก็บข้อมูลติดตาม |
| `cloudsqlreplica` | ระบบ replication ของ Cloud SQL | ไม่มี | ห้ามแก้รายบัญชี ยืนยันผลต่อ replication |

ทั้ง 5 runtime มี USAGE และไม่มี CREATE บน schema หลัก ทั้ง 4 owner เป็นเจ้าของตรงและมี CREATE ใน schema ตนเอง ไม่พบ relation, type, routine, operator, extension หรือ default ACL เฉพาะ public ไม่มี dependency ที่เครื่องมือตรวจพบในหก schema รวม shared, iflow_asset_fleet และ ifoam ไม่มีการอ่านธุรกรรมธุรกิจจริง ไม่ได้ตรวจโค้ดระบบภายนอกสอง repo และไม่สามารถสรุปว่างานภายนอกไม่มีการพึ่งพา public ได้

**จำนวนที่เสนอให้รับ USAGE ทดแทนทันทีคือ 0** เพราะยังไม่มีหลักฐานการใช้งานที่ต้องรักษา ห้ามตีความว่าอนุมัติให้ถอน PUBLIC ได้ทันที หากมีงานที่พึ่งพาจริง ให้บันทึก role, object, ผู้รับผิดชอบ, ผลทดสอบ และเหตุผลแยกก่อนเสนอ USAGE เฉพาะราย ไม่เพิ่ม CREATE หรือสิทธิ์ตาราง ห้ามแก้ผู้ใช้ที่บริการจัดการตาม [ข้อกำหนด Cloud SQL](https://docs.cloud.google.com/sql/docs/postgres/users) หากยังยืนยันผลกับระบบจัดการไม่ได้ ให้หยุดและตรวจใน Cloud SQL ที่แยกและได้รับอนุญาตหรือขอข้อมูลจากผู้ให้บริการ

## ผู้มอบและผู้รับ Worker Membership

| ผลจาก catalog | postgres | platform_bootstrap_admin |
|---|---|---|
| LOGIN และ CONNECT | มี | มี |
| CREATEROLE และสมาชิก cloudsqlsuperuser | มี | มี |
| SUPERUSER | ไม่มี | ไม่มี |
| pg_has_role แบบ MEMBER WITH ADMIN OPTION ต่อ Worker | true | true |
| แถวมอบ ADMIN โดยตรงใน pg_auth_members | 0 | 0 |
| MEMBER, SET, USAGE ต่อ Worker | false ทุกค่า | false ทุกค่า |
| SET ROLE platform_admin_owner | ไม่มี | มี |
| สิทธิ์มอบ CREATE และ CONNECT ของฐาน | มี | มี |
| สิทธิ์มอบ USAGE บน public และสิทธิ์ผ่านเจ้าของ schema | มี | มี |

**เสนอให้ DBA ใช้ postgres เป็นผู้มอบ และ platform_bootstrap_admin เป็นผู้รับเท่านั้น** สำหรับการแก้ membership นี้ บัญชีที่ใช้รัน 0003 ต้องเป็น platform_bootstrap_admin ตามเงื่อนไขในไฟล์ ห้ามใช้ postgres รัน 0003 แทน ไม่มีการยืนยันตัวบุคคลผู้ถือบัญชีหรือการล็อกอินด้วยบัญชีดังกล่าวในรอบนี้ ผล ADMIN ที่มีผลใช้งานไม่ใช่หลักฐานว่ามีแถวตรงตามที่ 0003 ตรวจ และยังไม่พิสูจน์ว่า Cloud SQL จะยอมรับ GRANT จริง

พบอีก 5 บทบาทของผู้ให้บริการที่รายงาน ADMIN ร่วมด้วย ไม่นำมาใช้เป็นผู้ดำเนินการ ไม่แก้ cloudsqlsuperuser หรือใช้บัญชีระบบ ไม่มีบัญชีแอปอยู่ในกลุ่มผู้มอบ ห้ามใช้สิทธิ์ CREATEROLE เพียงอย่างเดียวตัดสิน รายละเอียดตาม [pg_has_role](https://www.postgresql.org/docs/18/functions-info.html), [pg_auth_members](https://www.postgresql.org/docs/18/catalog-pg-auth-members.html) และ [GRANT](https://www.postgresql.org/docs/18/sql-grant.html)

## รายการเปลี่ยนแปลงที่รอการอนุมัติ

| ลำดับ | ก่อน | สถานะที่ต้องการ | เกณฑ์หยุด |
|---|---|---|---|
| 1. Membership ระดับ instance | Worker NOLOGIN, NOINHERIT ไม่มีแถวรับหรือมอบ membership | สมาชิกโดยตรงเพียงหนึ่งคู่ โดยมอบ platform_provisioning_worker ให้ platform_bootstrap_admin แบบ ADMIN TRUE, INHERIT FALSE, SET FALSE | หากมีแถวอื่น, Cloud SQL ปฏิเสธผู้มอบ, หรือให้ SET/USAGE มาด้วย ให้หยุด ห้ามเพิ่ม privilege เพื่อแก้ชั่วคราว |
| 2. ตรวจผู้พึ่งพา public | บัญชีในตาราง 12 รายและบทบาท NOLOGIN ที่มี USAGE อีก 10 ราย ไม่นับชื่อ pg_* | ยืนยันผู้รับผลกระทบครบ ตรวจ group role, SET ROLE และ connection ใหม่ เก็บหลักฐานทดแทนเฉพาะที่จำเป็นก่อนถอน | ถ้ามีบัญชีใหม่ หายไป หรือผู้ใช้ระบบยังไม่ได้ยืนยัน ให้ประเมินใหม่ |
| 3. ACL ภายใน production | pg_database_owner เป็นเจ้าของ public, PUBLIC ได้ USAGE อย่างเดียว, cloudsqlsuperuser มี USAGE และ CREATE แยก | หลังอนุมัติเฉพาะ ให้ผู้ดูแล schema ถอนเฉพาะ USAGE บน public จาก PUBLIC ด้วย RESTRICT คง ACL อื่นรวม shared และ cloudsqlsuperuser ทุกประการ | หากต้องเปลี่ยนบัญชีระบบ, ใช้ CASCADE, ขยายสิทธิ์เว็บ หรือสิทธิ์ Job ยังเข้าถึง public ได้ ให้หยุด |
| 4. ตรวจหลังเปลี่ยนก่อน 0003 | BLOCKED | required_edges และ all_edges เท่ากับ 1, can_set และ inherited เป็น false, public_usage และ public_create เป็น false ทวน preflight และแอปจาก session ใหม่ | ห้ามใช้ migration เป็นตัวทดสอบ ห้ามรัน 0001–0002 ซ้ำ ต้องขออนุมัติ migration แยก |

การเปลี่ยนสมาชิกมีผลทั้ง instance พบฐานอื่นที่เปิดรับ connection อีก 2 ฐาน ไม่ได้เชื่อมฐานเหล่านั้น การเปลี่ยน ACL จำกัดที่ schema public ของ production ก่อนดำเนินการจริงให้เก็บ snapshot รวม grantor, ACL และสมาชิก ทดสอบ restore แยกบน 18.7 และยืนยันผู้อนุมัติ ถ้าขั้นตอนใดไม่ผ่านก่อน COMMIT ให้ ROLLBACK ถ้า commit แล้วให้หยุด Job ตรวจผลที่บันทึกจริงและใช้ [แผนย้อนกลับตามจุดที่ค้าง](0003-remediation.md) ห้ามเปิด PUBLIC คืนโดยไม่ตรวจผลต่อ Job ที่อาจสร้างแล้ว

## ตรวจซ้ำ

ใน session ที่ยืนยันเป้าหมายแล้ว ใช้ [รายงานอ่านอย่างเดียว](../scripts/release/0003-impact.sql) พร้อมหยุดเมื่อเกิดข้อผิดพลาด ตรวจรายบัญชีตาม principal, roles, logins, public_only, home_usage, home_create, shared_usage และ worker_admin บัญชีที่หายไปจะแสดง roles=0 บัญชีใหม่ที่เข้าเกณฑ์นอกบัญชีที่ตรวจแล้วจะรวมเป็น other_logins กลุ่ม cloud_sql_managed และ other_candidate รายงานรวม ไม่ใช้ผลรวมอนุมัติผู้มอบรายบุคคล

รอบนี้ใช้ SELECT/CTE ของรายงานพร้อม query ยืนยัน ACL และสิทธิ์ผู้ดำเนินการเพิ่มเติมในฐานจริง [ชุดทดสอบเฉพาะส่วน](../scripts/0003-impact.postgres.test.mjs) ผ่าน 7/7 รวม parent บน PostgreSQL 18.6 ชั่วคราว และ ESLint ผ่านเฉพาะไฟล์ที่แก้ คำสั่งใน Factory root

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --test scripts/0003-impact.postgres.test.mjs
node node_modules/eslint/bin/eslint.js scripts/0003-impact.postgres.test.mjs
```
