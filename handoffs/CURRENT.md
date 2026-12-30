# ส่งต่องานสร้างโรงงาน

**Part 4 • ผู้ใช้อนุมัติให้แยก Activation จาก Hub แล้ว** [ขั้นตอนที่ใช้แทนของเดิม](../docs/factory-services.md) และ [ผลทดสอบกับข้อจำกัด 0009](../docs/release-verification.md) งานถัดไปคือยืนยันสิทธิ์ bootstrap และผลกู้คืนฐานรุ่น 0008 ก่อนใช้ 0009 เท่านั้น ตรวจ Job ID และ Admin UID เดิม ห้ามสร้าง BIO-01 อีกครั้ง ยังต้องผ่าน Template, IAM, Credential, Session, Firebase และ Storage ก่อนเปิด Worker ภายหลัง การเชื่อม Hub จึงค่อยใช้ caller projects และการอนุมัติแยก

**30 ธ.ค. 2026 • ประวัติก่อนอนุมัติ 0009** [A DONE, B/C ได้รับอนุมัติเมื่อผ่านเงื่อนไข](../docs/cloud-automation.md) อย่าเปิด API ซ้ำ รอผลตรวจจากผู้ดูแลองค์กรและ DBA คง BIO-01 และ Job เดิม เงื่อนไข Hub เดิมถูกแทนด้วย 0009 ในโค้ดแล้ว [ตัวเตรียม Job](../scripts/release/provisioning-job.mjs) รอ digest ของ image งานจริง, version สองตัวส่วน caller projects สองฝั่งใช้เมื่อเชื่อม Hub [ขั้นตอนให้ผู้ใช้ทำเอง](../docs/DEPLOYMENT.md) ยังไม่มีการ deploy

ตรวจ `node --conditions=react-server --experimental-strip-types --test --test-isolation=none --test-name-pattern="^(job socket|disabled or web|provisioning arguments|activation requires|worker accepts|provisioner accepts)" scripts/cloud-jobs.unit.test.mjs scripts/job-database.unit.test.mjs` ผ่าน 7/7 ในเครื่อง ไม่เรียก Cloud Run ตรวจ PowerShell เชิงจำลองได้ 17 arguments ตรวจ import แบบสถิตจาก entry point พบไฟล์ 30 รายการภายในขอบเขตที่ Dockerfile คัดลอก ไม่มี Docker ใน PATH จึงยังไม่มีผลทดสอบ image

**30 ธ.ค. 2026 • BIO-01** [ผลตรวจ Cloud](../docs/cloud-automation.md) เปลี่ยนและตรวจ FactoryProvisionerCloudSqlAccess แล้ว ห้ามเพิ่ม binding ซ้ำ รอผู้ดูแลองค์กรตรวจ inherited access และ DBA ยืนยันว่ามีรหัสอยู่แล้วหรือไม่โดยไม่เผยค่า ผู้ใช้อนุมัติเฉพาะ Condition รอบนี้ คง Job เดิมและหยุดก่อนแก้สิทธิ์อื่นหรือสร้าง Secret

**30 ธ.ค. 2026 • Pending Packing** [ผลตรวจหลังคืน export](../docs/release-verification.md) ยืนยันโครงสร้างและประวัติ 0041 ที่ใช้จริงก่อนแก้สัญญาระหว่าง API รายใบสั่งกับบัญชีรับจ่าย ห้ามนำยอดจากทั้งสองแบบมาบวกกันหรือรัน 0041 ทับ เมื่อแก้แล้วตรวจ Finished Goods, Gateway และ Build รุ่นเดียวกันอีกครั้งตามขอบเขตอนุมัติ คง BIO-01 และ Job เดิม

**main 703ced5** [ผลตรวจล่าสุด](../docs/release-verification.md) ให้ผู้ดูแลองค์กร 674730188706 ตรวจ inherited access ตาม [รายการตั้งค่า](../docs/cloud-automation.md) พบ factory-provisioner อยู่แล้ว อย่าสร้างซ้ำ ผล Template 46/46 เดิมใช้ยืนยัน main นี้ไม่ได้เพราะ 0041 เปลี่ยน ตรวจสัญญา Pending Packing กับทีมที่ดูแลก่อนอนุมัติ Template ใช้ BIO-01 และ Job เดิมเท่านั้น

**Part 4 • Platform 0003–0008 APPLIED / VERIFIED** [หลักฐาน 29 ธ.ค. 2026](../docs/release-verification.md) ยืนยัน COMMIT และ postflight จาก session ใหม่บน production แล้ว ห้ามใช้ preflight ฐาน 0002 หรือตัวรัน 0003–0008 ซ้ำ ผู้รับผิดชอบฐานข้อมูลถือสำเนา DPAPI นอก Git ตรวจ ACL และลบคลัสเตอร์ Local แล้ว

**งานถัดไปของ BIO-01** ใช้ Job เดิม PENDING attempt 0, UID และ audit เดิม ห้ามสร้างซ้ำหรือกำหนด ACTIVE เอง ตรวจ [ผล Template 46/46](../docs/release-verification.md) แล้ว ไม่ประกาศ APPROVED จาก fixture ให้ผู้ดูแลองค์กรยืนยัน effective access ของเว็บ/build/Job ตาม [รายการ Secret](../docs/cloud-automation.md) และระบุโครงการ runtime แยก ผู้ใช้สั่งหยุดสร้าง Secret หากตรวจสิทธิ์องค์กรไม่ได้ ยังไม่มีการตั้งรหัสหรือสร้าง Secret ใด ห้ามเปิด Worker หรือ flags ไม่ Deploy

## Part 4 — Release A สำหรับ Foliar • 29 ธ.ค. 2026 • BLOCKED

**รอตรวจทานเอกสารร่วม** ให้ทีม DEV และ Platform ตรวจ [สารบัญเก้าโมดูล](../docs/CODING-STANDARDS.md) และ [PR Checklist](../docs/PR-CHECKLIST.md) โดยเฉพาะข้อยกเว้น legacy และสิทธิ์ที่แตกต่างกัน ยังไม่ติดตั้ง automated guard หรือเปิดใช้เป็นมาตรฐานทีม งาน Release A ที่ค้างอยู่ด้านล่างยังคงเดิม

[หลักฐาน คำสั่งและลำดับปฏิบัติ](../docs/release-verification.md) อยู่บน main@5387fea พร้อมการแก้ใน working tree เท่านั้น ผ่าน 108/108, ESLint และ Build แยก ห้ามนำผลซ้อมไปนับเป็นการ Apply จริง

1. ให้คลังยืนยันยอดรับจริง 100,000 ซองจากใบสั่งที่ลบ เทียบใบรับและรายการเบิก ห้ามปรับยอดหรือลบ audit เอง
2. ขอหลักฐาน migration ของ Foliar และการกู้คืนที่ตรวจสอบได้ ยืนยันช่วงหยุดเขียนและไม่ให้ revision 00027-xcx เขียนสลับกับรุ่นใหม่ เมื่อครบเงื่อนไขให้ตรวจ target ซ้ำแล้วใช้ [0042](../migrations/0042_pending_packing_compatibility.up.sql) เพียงไฟล์เดียว ตรวจ postflight และยอดเทียบก่อนเปลี่ยน
3. ผู้ใช้ดูแล deployment ตรวจด้วยบัญชีจริงก่อนรับ traffic รวมถึง QC materials และ Dashboard คงสอง flags false ไม่เปลี่ยน gate เดิมของ Hub และไม่เปิด Release B หรือ Sandbox

## ประวัติ Part 4 — หลังอ่าน Production จาก main@5387fea

[ผลตรวจและลำดับแก้ไข](../docs/release-verification.md) ห้ามรัน Foliar 0037–0041 ซ้ำ ขั้นถัดไปเมื่ออนุมัติคือเตรียมแก้ความต่าง 0041 บนฐานจำลอง ตรวจการจับคู่รหัสสินค้า ยืนยันยอดจากใบสั่งผลิตที่ลบแล้ว และทบทวนสิทธิ์ก่อนเปลี่ยนจริง แยกการอนุมัติ DDL, ข้อมูล, ACL และ Deployment ยังคง flags false และ Sandbox ON HOLD ไม่ได้แก้ Hub

## ประวัติ Part 4 — รวม #43 และ #42 ต่อจาก main@69afe21

ตรวจหัว main บน GitHub ก่อนเริ่มงานต่อ ใช้ประวัติ #43 และ #42 ร่วมกัน ไม่รวมซ้ำ ดู [ไฟล์ ผลตรวจและคำสั่ง](../docs/release-verification.md) Template 46 ไฟล์ ซ้อมผ่านบน 18.6 ชุดทดสอบ #43 ยังมี 13 เคสที่ไม่ผ่านเหมือนก่อนรวม

ก่อนเผยแพร่ให้ตรวจ history และ schema ของ Foliar 0037–0041 โดยเฉพาะชื่อเดิม 0035_production_pending_packing ห้ามรันซ้ำ งาน preflight และ recovery ของ platform_admin กับการยืนยันชุด Hub ยัง BLOCKED ไม่ได้ Deploy คง flags ทั้งสอง false และ Sandbox ON HOLD

## ประวัติ Part 4 — รวม main ในเครื่อง วันที่ 28 ธันวาคม 2026

ฐานร่วมเดิม • Production BLOCKED • Sandbox ON HOLD • ไม่ Push หรือ Deploy

- ใช้ผลรวมบน `integration/factory-platform-main` ของ `514d9e3` และ `30e425b` เป็นจุดอ้างอิงสำหรับ refactor ในเครื่อง ไม่ย้อนรวมสี่ฟังก์ชันซ้ำ ไม่สันนิษฐานว่า origin มีผลรวมนี้แล้ว
- [รายละเอียดไฟล์และคำสั่ง](../docs/release-verification.md) ครอบคลุม Template 41 ไฟล์, Gateway, API, เมนูและเส้นทางเฉพาะที่ตรวจ คงประวัติ WIP และหัวกระดาษรายโรงงาน การซ้อม 18.6 ไม่ยืนยัน 18.7 ผล Build เดิมไม่ครอบคลุมการรวมครั้งนี้
- งานถัดไปใน Part 4 ใช้หลักฐานผู้ดูแลยืนยัน history ของ registry และ recovery ใช้ session ของ platform_bootstrap_admin รัน scripts/release/platform-preflight.sql เมื่อยืนยันฐานถึง 0002 เท่านั้น ตรวจ catalog บน 18.7 ชั่วคราวเมื่อมี binary ที่อนุมัติ เก็บ migration Hub ทั้งสามไว้ในชุดเผยแพร่ ตรวจการใช้งานจริงและ Build ผลรวมเมื่ออนุมัติ ห้ามเปิด flags หรือ Apply จนกว่าจะผ่านเงื่อนไขและอนุมัติชุดจริง

## ประวัติ Part 4 — Production Read-only Preflight วันที่ 28 ธันวาคม 2026

**BLOCKED สำหรับ Apply • Sandbox ON HOLD** อ่าน [หลักฐาน คำสั่งและ checksum](../docs/release-verification.md), [สถานะ](../docs/STATUS.md) และ [Roadmap](../docs/ROADMAP.md) รอบนี้กลับจาก main ที่สะอาดไป `refactor/factory-clone-readiness@da11c0e` ตามที่อนุมัติ Hub ยังอยู่ `main@c4a48a1` มีงานค้างเดิม ไม่แก้ไฟล์ Hub

- Production PostgreSQL 18.7 ยืนยันเฉพาะ SELECT ในธุรกรรมอ่านอย่างเดียวแล้ว ROLLBACK ตรวจเงื่อนไขของ 0003 จาก catalog ผ่าน แต่ไม่มี session ของ platform_bootstrap_admin สำหรับ preflight เต็ม และยังไม่พิสูจน์ GRANT ในกรณี effective ADMIN โดยไม่มีแถวตรง ห้ามเปลี่ยน membership หรือ PUBLIC เพื่อทดสอบ
- ตรวจ registry สอดคล้องถึง 0002 ไม่มีตาราง history กลาง Hub 72/75 ไม่พบแถวขัด CHECK ทั้ง 5 และ trigger ตรง guard ยังไม่ได้ใช้ migration จริง ตรวจ recovery ได้เฉพาะข้อมูล backup และ PITR ตรวจ template 38/38 และ Gateway ผ่าน 15/15 บน 18.6 หลังพบการเปลี่ยน line endings ของ 0007–0008 ยังไม่อนุมัติ template
- สิ่งที่ต้องแก้ก่อน release คือความต่างระหว่าง main กับสาขานี้ในหน้ารายงานสินค้าสำเร็จรูป สินค้ารอบรรจุ เมนูตรวจรับและ API ที่เกี่ยวข้อง รวมทั้งชุด Hub ที่ยังไม่ติดตาม migration สามไฟล์ด้วย Git ต้องรักษางานเดิมขณะรวมรุ่น รอบนี้ไม่ได้ merge หรือแก้โค้ด
- ก่อนขอ Apply รวมชุด ให้ยืนยันหลักฐานประวัติ 0001–0002 และ recovery จากผู้รับผิดชอบ ใช้ session bootstrap ที่ได้รับอนุญาตสำหรับ preflight ห้ามนำ credentials มาใส่เว็บ ไม่ใช้บัญชีเว็บสวม role ไม่ทวนขั้นที่ผ่านแล้วหากข้อมูลไม่เปลี่ยน คง flags ปิด

แก้เฉพาะเอกสาร Factory ห้าไฟล์ที่กล่าวถึงข้างต้นรวม handoff และ CHANGELOG เสนอ `docs(factory): record read-only release checks and Foliar branch divergence`

## ประวัติ HEAD ก่อน da11c0e

28 ธันวาคม 2026 • Factory `refactor/factory-clone-readiness` และ Sales Hub `main` ระหว่างทำงาน Factory HEAD เปลี่ยนจาก `730ac39` เป็น `c8af968` โดยไม่ได้เกิดจากคำสั่งของ Codex มีบางส่วนของ public-access.ts และ Gateway ใน commit แล้ว ส่วน 0003 และงานต่อยังอยู่ใน working tree ผลทดสอบด้านล่างอ้างอิง working tree รวม ห้ามใช้ HEAD อย่างเดียวแทน ห้ามย้อนทับงานเดิม

## ประวัติ Part 4 — ฐานร่วมเดิม • Sandbox ON HOLD • Production BLOCKED

ยึด [Roadmap](../docs/ROADMAP.md), [สถานะ](../docs/STATUS.md) และ [เกณฑ์สิทธิ์ปัจจุบัน](../docs/provisioning-identities.md) แทนข้อเสนอเก่าเรื่องถอน PUBLIC และสร้าง Sandbox ห้ามใช้ขั้นตอนเปลี่ยน ACL เดิม ไม่ต้องสร้าง project, instance หรือกู้ข้อมูลไปโครงการอื่น

- หลักฐานเดิมของ registry ถึง 0002 ไม่มีตาราง history กลาง ปรับเฉพาะ `migrations/platform/0003_factory_provisioning_gateway.up.sql` ตรวจ SHA-256 ของ 0004–0008 ตรงเดิม ตรวจ [checksum ใหม่](../docs/release-verification.md) ก่อนพิจารณา release ถ้าพบว่าเป้าหมายเคยใช้ 0003 แล้วให้หยุด ห้ามใช้ฉบับนี้ทับ
- `scripts/release/0003-impact.sql` เพิ่มผลตรวจสิทธิ์จริง `platform-preflight.sql`, `0003-postflight.sql` และ `platform-postflight.sql` ใช้เกณฑ์เดียวกับ `src/server/factory-runtime/public-access.ts`, `runtime-role.ts` และ `src/server/platform-admin/provisioning/{job-identity,database-gateway}.ts` ไม่เปลี่ยน search_path หรือเปิดสิทธิ์ใหม่
- `scripts/fixtures/job-identities.mjs` และสี่ไฟล์ทดสอบด้านล่างคง PUBLIC USAGE บนฐานชั่วคราว ตรวจ 12 บัญชีจำลองเทียบก่อนและหลัง 0003 ตรวจสิทธิ์รายคอลัมน์ ตาราง sequence ฟังก์ชัน SECURITY DEFINER และ role escalation รวมถึงสิทธิ์ที่เปลี่ยนหลังสร้างโรงงาน
- PASS 46/46 รวม parent, ไม่มี skip บน PostgreSQL 18.6 ชั่วคราวในเครื่อง ชื่อฐาน production ภายใน cluster ชั่วคราวที่ตรวจ data_directory แล้ว ใช้ fixture จำลอง 0001–0002, Apply และ Verify 0003–0008, 38 templates, Worker, tenant isolation, retry, rollback และ reconciliation บริการภายนอกเป็นตัวจำลอง ไม่มีการทดสอบหน้าเว็บถึง Cloud จริง ESLint ผ่าน คำสั่งสุดท้ายจาก Factory root

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/0003-impact.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs
node node_modules/eslint/bin/eslint.js src/server/factory-runtime/public-access.ts src/server/factory-runtime/runtime-role.ts src/server/platform-admin/provisioning/job-identity.ts src/server/platform-admin/provisioning/database-gateway.ts scripts/fixtures/job-identities.mjs scripts/0003-impact.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs
```

**งานต่อ** ยังไม่มีการอนุมัติ Production เมื่อได้รับขอบเขตตรวจจริง ให้ยืนยัน target, ประวัติ, recovery และตรวจสิทธิ์จาก session bootstrap ที่อนุญาตตามเกณฑ์ใหม่ ต้องยืนยันว่า engine มอบ SET ได้จริงกรณี effective ADMIN แต่ไม่มีแถวตรงซึ่ง PostgreSQL ชั่วคราวไม่ได้จำลอง ห้ามสรุปจากผล catalog อย่างเดียว ถ้าพบสิทธิ์อันตรายให้หยุด ไม่แก้บัญชีเดิมเพื่อฝืนให้ผ่าน คง flags ปิดและ template REVIEW_REQUIRED, executable=false ไม่มีการเปลี่ยน IAM, credentials หรือ deploy

เสนอ `fix(factory): validate effective privileges without changing shared public access`

## ประวัติ Part 4 — แก้การตรวจสิทธิ์ข้ามโรงงานและยืนยันเงื่อนไข 0003

อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [ผลทดลองพร้อมขอบเขตขออนุมัติ Sandbox](../docs/0003-change-list.md) ไม่วนตรวจ Backup หรือ IAM ต้นทางหากไม่มีเหตุใหม่ งาน Cloud ยัง BLOCKED ก่อน A รอผู้ใช้ตัดสินใจเรื่อง Sandbox และสิทธิ์กู้ข้อมูล ไม่ใช้ฐานอื่นแทน คง flags ทั้งสอง false ไม่มีการแก้หรือใช้ migration บนระบบจริง

- `src/server/factory-runtime/runtime-role.ts` ปฏิเสธสิทธิ์ข้าม schema ของ owner และ ACL ของบุคคลอื่นบน schema โรงงาน `scripts/release/platform-preflight.sql` แยกปัญหาผู้มอบออกจาก Worker `scripts/release/platform-postflight.sql` ตรวจ schema ของ Job และ login อีกครั้งหลัง 0008 แก้กฎเมื่อ BLOCKED ใน AGENTS.md
- ก่อนแก้ postflight ยอมรับ PUBLIC ที่เปิดกลับและ runtime ตอบ 200 เมื่อ owner ได้ USAGE บน schema อื่น หลังแก้ผ่าน regression รวมการยกเลิก grant แล้วเข้าได้ตามเดิม ทดสอบที่เพิ่มใน `0003-impact`, `factory-gateway`, `provisioning-worker` และ `hub-migrations` ใน scripts ของ Factory
- ผลสุดท้าย 44/44, 3/3 บน PostgreSQL 18.6 ชั่วคราว และ 5/5 ตรวจ flag กับ login รวม parent ไม่มี skip บริการภายนอกใช้ตัวจำลอง ESLint เฉพาะไฟล์ผ่าน คำสั่งจาก Factory root

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/0003-impact.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/hub-migrations.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/cloud-jobs.unit.test.mjs scripts/job-database.unit.test.mjs
node node_modules/eslint/bin/eslint.js src/server/factory-runtime/runtime-role.ts scripts/0003-impact.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs scripts/hub-migrations.postgres.test.mjs
```

เสนอ `fix(factory): enforce tenant schema isolation and verify provisioning grants`

## ประวัติ Part 4 — BLOCKED ก่อนจุด A ของการซ้อม 0003

28 ธันวาคม 2026 เวลา 11:25–11:28 น. ไทย ผู้ใช้ยืนยันว่ายังไม่มี Sandbox ที่อนุมัติ อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [หลักฐานกับแผนซ้อม](../docs/0003-rehearsal.md) ก่อนดำเนินการต่อ

- ยืนยันต้นทาง Cloud SQL 18.7, backup 7/7 สำเร็จ, อ่าน backup ล่าสุดและช่วง PITR ได้ ตรวจ IAM ต้นทาง 6/6 เฉพาะบัญชีผู้ตรวจ ไม่มีผลยืนยันสิทธิ์ผู้กู้บนปลายทางหรือผู้มอบ Worker บนสำเนา
- รอบนี้แก้เฉพาะ `docs/0003-rehearsal.md`, `docs/STATUS.md`, `docs/ROADMAP.md`, `handoffs/CURRENT.md` และ `CHANGELOG.md` ใน Factory ไม่เปิด session ฐานข้อมูล ไม่สร้างทรัพยากร ไม่ restore ไม่แก้ IAM ไม่ใช้ migration และไม่ deploy คง FACTORY_PROVISIONING_ENABLED=false, FACTORY_SERVICES_ENABLED=false และ template ปิด
- ขั้นถัดไป เมื่อมี project และชื่อ instance สำหรับ Sandbox ที่ได้รับอนุมัติ ให้ตรวจตัวตนผู้กู้กับ IAM ทั้งสองฝั่ง การแยกเครือข่ายและข้อมูลตามข้อ 1 แบบอ่านอย่างเดียว ทวน backup และ PITR ใหม่ ขออนุมัติการสร้างหรือกู้แยกก่อนทำจริง ห้ามใช้ instance ที่มองเห็นเพียงเพราะเป็น 18.7 ยังไม่เริ่ม Part 5

ชื่อ commit ที่เสนอสำหรับ Factory `docs(factory): record Cloud SQL backup checks and missing sandbox approval`

## ประวัติ Part 4 — เตรียมซ้อม 0003 บน Cloud SQL 18.7 แยก

อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [แผนซ้อมพร้อมตาราง 12 บัญชีและ Rollback](../docs/0003-rehearsal.md) ก่อนทำต่อ ยังคง BLOCKED สำหรับ Part 5 คง FACTORY_PROVISIONING_ENABLED=false, FACTORY_SERVICES_ENABLED=false และ template ปิดเหมือนเดิม

- เพิ่ม `scripts/release/0003-postflight.sql` สำหรับหลัง 0003 ก่อน 0004 โดยเฉพาะ ตรวจ session, คู่สิทธิ์ Job และ grantor แบบอ่านอย่างเดียว ขยาย `scripts/release/0003-impact.sql` ให้แยกการมี USAGE จริงจากการพึ่ง PUBLIC ปรับ `scripts/0003-impact.postgres.test.mjs` และเอกสารสถานะ แผนหลัก ประวัติและงานส่งต่อใน Factory เท่านั้น
- ทดสอบ PostgreSQL 18.6 ในเครื่องผ่าน 9/9 รวม parent และ ESLint ผ่าน คำสั่งในแผนซ้อม ใช้ 12 บัญชีจำลอง ข้อมูลจริงในหัวข้อก่อนหน้ามาจากรอบอ่านเดิม รอบนี้ไม่เชื่อม Cloud หรือ Production ไม่สร้างทรัพยากร ไม่เปลี่ยนสิทธิ์จริง ไม่ deploy
- ขั้นถัดไป ให้ DBA และเจ้าของข้อมูลทบทวนข้อ 1 ของแผน ระบุ instance ทดสอบที่อนุมัติ ผู้รับรองทั้ง 12 บัญชี วิธีแยกข้อมูลและการกู้คืน ขออนุมัติแยกก่อนสร้างหรือกู้สำเนา ตรวจ 18.7 และเก็บ baseline A ก่อนการซ้อม ห้ามเริ่มจาก GRANT หรือรัน 0003 บนระบบจริง

ชื่อ commit ที่เสนอสำหรับ Factory `test(factory): verify migration 0003 boundaries and document Cloud SQL rehearsal`

## ประวัติ Part 4 — รายการสิทธิ์ก่อน 0003 พร้อมให้ DBA ทบทวน

ยัง BLOCKED สำหรับ Part 5 อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [รายงาน 12 บัญชีพร้อมรายการเปลี่ยนแปลง](../docs/0003-change-list.md) ตรวจ working tree ทั้งสอง repo ก่อนทำต่อ คง FACTORY_PROVISIONING_ENABLED=false, FACTORY_SERVICES_ENABLED=false, REVIEW_REQUIRED และ executable=false

- ตรวจฐาน production 18.7 ผ่าน platform_admin_app โดย READ ONLY แล้ว ROLLBACK พบ runtime 5, owner 4 และระบบ Cloud SQL 3 ราย ทั้ง 12 อาศัย PUBLIC สำหรับ USAGE บน public ไม่พบเหตุผลให้ grant เพิ่มทันที ยังไม่อนุมัติถอนสิทธิ์
- postgres และ platform_bootstrap_admin รายงาน ADMIN ของ Worker ทั้งคู่แต่ไม่มีแถวโดยตรง เสนอ postgres เป็นผู้มอบ ให้ bootstrap เป็นผู้รับแบบ ADMIN TRUE, INHERIT FALSE, SET FALSE และใช้ bootstrap รัน 0003 หลังได้รับอนุมัติเท่านั้น ยังไม่ได้ทดสอบการมอบสิทธิ์จริง
- แก้ `scripts/release/0003-impact.sql` และ `scripts/0003-impact.postgres.test.mjs` ผ่าน 7/7 รวม parent บน 18.6 ชั่วคราว ESLint ผ่าน บันทึกผลกระทบ Hub ใน `docs/platform-documents.md` ไม่มีการแก้ migration, สิทธิ์จริง, IAM, secrets, commit, push หรือ deploy
- ขั้นถัดไป ให้ DBA ยืนยันผู้ดำเนินการ ผลต่อบัญชีระบบและรายการผู้ใช้ที่ต้องคง USAGE กับเจ้าของ Foliar, Hub, Platform, Asset Fleet และ iFoam ตรวจ backup/restore ทวนบน Cloud SQL 18.7 แยกที่ได้รับอนุมัติด้วย session ใหม่ ตรวจ preflight ด้วย bootstrap หลังแก้เงื่อนไขบนสำเนา แล้วขออนุมัติเปลี่ยนสิทธิ์จริงและใช้ migration แยก ไม่รัน 0001–0002 ซ้ำ

ชื่อ commit ที่เสนอ

- Factory `test(factory): classify public schema consumers and verify worker grant candidates`
- Hub `docs(hub): confirm runtime and owner access before Factory 0003`

## ประวัติ Part 4 — เตรียมแก้สองเงื่อนไขก่อน 0003

ยัง BLOCKED สำหรับ Part 5 อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [รายงานกับวิธีแก้ 0003](../docs/0003-remediation.md) ก่อนทำต่อ ตรวจ working tree ทั้งสอง repo คง FACTORY_PROVISIONING_ENABLED=false และ FACTORY_SERVICES_ENABLED=false คง template เดิม ห้ามรัน 0001–0002 ซ้ำ

- ตรวจ SELECT ตาม `scripts/release/0003-impact.sql` บน PostgreSQL 18.7 จริง ยังไม่พบ direct membership ตามข้อกำหนด Worker และ public ยังให้ USAGE ผ่าน PUBLIC มี 12 LOGIN ที่อาจได้รับผล ตรวจกับ Foliar และ Hub ไม่พบ dependency ที่ตรวจได้ใน public และมีสิทธิ์ schema ของตัวเอง ดู `docs/platform-documents.md` ใน checkout Hub ไม่ได้เปลี่ยนสิทธิ์จริง
- เพิ่มการตรวจ membership ตรงตัวใน `scripts/release/platform-preflight.sql` แยก fixture ใน `scripts/fixtures/job-identities.mjs` และซ้อม `scripts/0003-impact.postgres.test.mjs` ร่วมกับ gateway บน 18.6 ชั่วคราวผ่าน 20/20 รวม parent tests และ ESLint เฉพาะส่วนผ่าน ไม่ได้เปลี่ยน migration, IAM, secrets, commit, push หรือ deploy
- ถัดไป ให้ DBA ยืนยัน grantor และ membership ผ่าน session ที่ได้รับอนุญาต ประเมินผลข้ามฐานและจัดทำรายชื่อที่ต้องคง USAGE จริง ตรวจแผน restore และซ้อมบนสำเนา 18.7 ทวนสิทธิ์ใน session ใหม่ ขออนุมัติเปลี่ยนสิทธิ์และใช้ migration แยกจากการตรวจแบบอ่านอย่างเดียว หยุดหาก 0003 preflight ยังไม่ผ่าน คงข้อกำหนด Cloud และ E2E ตาม [ผลตรวจ Part 4](../docs/release-verification.md)

ชื่อ commit ที่เสนอ

- Factory `test(factory): rehearse worker membership and public schema changes before 0003`
- Hub `docs(hub): record shared schema impact for Factory 0003`

## ประวัติ Part 4 — ผลอ่าน Production และข้อค้างก่อน Part 5

**ยังไม่อนุมัติให้ deploy หรือแก้ฐานจริง** อ่าน [สถานะ](../docs/STATUS.md), [แผนหลัก](../docs/ROADMAP.md) และ [ผลตรวจพร้อมคำสั่ง](../docs/release-verification.md) ตรวจ Git ทั้งสอง repo ก่อนทำต่อ คง FACTORY_PROVISIONING_ENABLED=false, FACTORY_SERVICES_ENABLED=false, REVIEW_REQUIRED, executable=false และ trusted release list ว่าง

- ยืนยัน PostgreSQL 18.7 บน ionflow-central-postgres ฐาน production ผ่าน proxy ในธุรกรรม READ ONLY แล้ว ROLLBACK สำรองอัตโนมัติผ่านสามรอบล่าสุด เปิด PITR 7 วันตามค่าเก็บ log ยังไม่ตรวจ restore
- ปิดข้อค้างเมนู Foliar แล้ว ฐานมี 50 โมดูลเปิด 48 ผู้ใช้ยืนยัน Sidebar สูงสุด 29 รายการ ตรวจ `scripts/identity-access.unit.test.mjs` และ `scripts/sidebar-menu.contract.test.mjs` ผ่าน 10/10 หลังแก้ test เท่านั้น คง UI และสิทธิ์จริง
- Hub มี 72/75 สำเร็จ ไม่มี failed หรือ rolled back เนื้อหาตรงหลังเทียบ LF/CRLF ต่างลำดับ 3 ช่วง ปรับ `scripts/hub-migrations.postgres.test.mjs` ทวน 72+3 บน 18.6 ชั่วคราวตามสองลำดับผ่าน 2/2 ESLint ผ่าน ดู `docs/platform-documents.md` ฝั่ง Hub
- ยังไม่ใช้ migration จริง ไม่มีการเปลี่ยน IAM, secret, flags, commit, push หรือ deploy

### ทำต่อก่อนเปิด Part 5

1. ให้ DBA ยืนยัน direct membership ของ platform_bootstrap_admin ต่อ platform_provisioning_worker และประเมินผลกระทบของ PUBLIC USAGE บน schema public ตาม [หลักฐาน](../docs/release-verification.md) pg_has_role รายงานว่าสามารถ admin ได้ แต่ไม่มีแถวตรงเงื่อนไข 0003 ห้ามใช้ migration เพื่อทดลองหรือแก้ grant โดยไม่ได้อนุมัติ
2. ยืนยันหลักฐาน registry 0001–0002 จากผู้ดูแล ไม่มีตารางประวัติใน platform_admin ห้ามรันซ้ำ ทดสอบกู้คืนแยก ทวน catalog บน 18.7 และ preflight สำหรับบัญชี bootstrap หลังแก้ข้อค้าง ตรวจ checksum ของ artifact จริงก่อนขออนุมัติใช้เฉพาะ Factory 0003–0008 และ Hub 170000 → 180000 → 190000 ที่ยังขาด
3. ตรวจ Cloud และ E2E ใน environment แยกเมื่อได้รับอนุมัติ รอเกณฑ์อนุมัติ template และ release ก่อนเข้า Part 5 ผู้ใช้รับผิดชอบ deploy

ชื่อ commit ที่เสนอสำหรับรอบตรวจ Production

- Factory `test(factory): align Foliar navigation and replay observed Hub migration order`
- Hub `docs(hub): record read-only production migration checks`

## ประวัติ Part 4 ก่อนอนุมัติอ่านฐานจริง

**ยังไม่พร้อม deploy** ตรวจ [แผนหลัก](../docs/ROADMAP.md), [สถานะ](../docs/STATUS.md) และ [ผลตรวจ Part 4 พร้อม checksum และคำสั่งจริง](../docs/release-verification.md) ก่อนเริ่ม ตรวจ Git diff ทั้งสอง checkout รักษางานค้างของผู้ใช้ คง FACTORY_PROVISIONING_ENABLED=false, FACTORY_SERVICES_ENABLED=false, REVIEW_REQUIRED, executable=false และ trusted release list ว่าง

- PASS 22/22 บน PostgreSQL 18.6 ชั่วคราวและการตรวจ template ทั้ง 38 ไฟล์ ตรวจ Factory 0003–0008 ด้วย `scripts/fixtures/job-identities.mjs`, `scripts/release/platform-preflight.sql` และ `platform-postflight.sql` ตรวจ Hub 72+3 และ replay ด้วย `scripts/hub-migrations.postgres.test.mjs` เพิ่ม `scripts/release/foliar-menu.sql` และ `scripts/foliar-menu.postgres.test.mjs` ฝั่ง Hub บันทึกผลที่ `docs/platform-documents.md` ไม่มีการแก้ migration
- PASS 5/5 Job และ 11/11 session, flags และ business routes ของ `scripts/factory-login-boundary.unit.test.mjs` รวม 38 ผ่าน ตรวจ ESLint เฉพาะส่วนและ CLI ปิด flag ผ่าน Build ในเครื่องแยกสำเนาผ่านทั้งสอง repo หลังย้าย use client ใน `src/features/material-issues/material-issue-workspace.tsx` และเลื่อนการอ่าน `app/api/stock/wip-ff/balances/route.ts` ไปตอนรับ request
- FAIL 2 กรณีใน `scripts/identity-access.unit.test.mjs` และ `scripts/sidebar-menu.contract.test.mjs` ที่ [เมนู Foliar](../docs/release-verification.md#foliar) ไม่ลดเงื่อนไข ไม่แก้สิทธิ์
- BLOCKED การใช้ migration จริง ยังไม่ได้ยืนยันประวัติจริง สิทธิ์และการกู้คืน Cloud และ E2E จริง NOT RUN ผู้ใช้อนุมัติเฉพาะการ build ในเครื่อง ยังไม่มีการ deploy หรือเปลี่ยน IAM

### แผนเดิมก่อนตรวจ Production (ใช้สถานะล่าสุดด้านบน)

1. ยืนยันรายการเมนูและชื่อกลุ่มกับผู้รับผิดชอบ Foliar ตรวจสิทธิ์ `stock_raw_material_codes` และ `stock_customer_materials` ด้วยรายงานอ่านอย่างเดียวเมื่อได้รับอนุมัติ แล้วแก้ตามข้อกำหนดจริงและทวนสองกรณีที่ไม่ผ่าน
2. ยืนยันรุ่นฐานจริงซึ่งเคยรายงาน 18.7 ทวน catalog บนรุ่นเดียวกัน ตรวจประวัติทั้งสองระบบกับ backup, PITR, ผล restore และสิทธิ์ ใช้เฉพาะรายการที่ยังขาดบนเป้าหมายที่อนุญาต ห้ามรัน 0001 หรือ 0002 ซ้ำและห้ามแก้ประวัติ
3. ตรวจ Cloud จริงใน environment ที่อนุมัติ รวม Firebase, Secret Manager, GCS, OIDC, Job และ Scheduler ยืนยัน E2E ในพื้นที่ทดสอบแยกและขออนุมัติ template ตามเกณฑ์ก่อนเปิดใช้งานจริง
4. เมื่อผ่านเกณฑ์ ให้ผู้ใช้เตรียม revision ที่ยังไม่มี traffic เก็บ revision เดิมและตรวจตัวรับ Hub ก่อนผู้ส่ง Factory ตาม [Deployment](../docs/DEPLOYMENT.md) ทำ 20 ขั้นตาม Roadmap ภายใต้สิทธิ์ที่อนุมัติ

ชื่อ commit ที่เสนอสำหรับ Part 4

- Factory `fix(factory): defer WIP reads and verify platform and Hub upgrades`
- Hub `docs(hub): record migration rehearsal and integration release gates`

## ประวัติ Part 3

อ่าน [แผนหลัก](../docs/ROADMAP.md) และ [สถานะ](../docs/STATUS.md) ก่อนเริ่ม ตรวจ Git diff กับ migration history ทั้งสอง checkout อีกครั้ง คง FACTORY_PROVISIONING_ENABLED=false และ FACTORY_SERVICES_ENABLED=false ไม่เปิดใช้ template หรือเพิ่ม trusted release

- Factory ใช้ `src/server/factory-runtime/{secret,admin}.ts` ตรวจชื่อและเลขรุ่นจาก registry และ `src/server/platform-admin/provisioning/{cloud-resources,runtime-access,rotate-runtime}.ts` ออก credential แยก UUID ตรวจเจ้าของก่อนรับช่วง สร้างคู่บัญชี hf/fh และหมุนรุ่นขณะระงับโรงงานเท่านั้น
- ใน provisioning เดียวกัน `provisioning-worker.ts`, `factory-services.ts` และ `job-identity.ts` ตรวจ lease, สิทธิ์, private storage และการอนุมัติ Hub ก่อน ACTIVE เพิ่ม [0008](../migrations/platform/0008_factory_cloud_operations.up.sql) เก็บสถานะงานที่ไม่มีค่าลับ ป้องกันเปิดกลับระหว่างหมุนรุ่น
- เตรียม `scripts/run-provisioning.mjs`, `Dockerfile.provisioning` และ `deploy/jobs/provisioning.{job,scheduler}.json` ฝั่ง Hub ใช้ `Dockerfile.outbox`, `deploy/jobs/outbox.{job,scheduler}.json` และ `docs/platform-outbox.md` กับ runner เดิม ยังไม่สร้าง Job, เปลี่ยน IAM หรือ deploy
- PASS 42 รายการตาม runner แยก PostgreSQL 18.6 ชั่วคราว 20, Job 5 และ Hub 17 เพิ่มหรือปรับ `scripts/provisioning-worker.postgres.test.mjs`, `scripts/cloud-jobs.unit.test.mjs` และ `scripts/fixtures/{cloud-automation,cloud-resources,job-identities}.mjs` การตรวจ TypeScript, ESLint เฉพาะส่วนและ CLI เมื่อปิด flag ผ่าน ดู [คำสั่งจริงและคู่มือ](../docs/cloud-automation.md) Cloud ทั้งหมดจำลอง ยังไม่ทดสอบ image จริง
- หากจองเพิ่ม version แล้วไม่มีหลักฐานผล ห้ามออกซ้ำ ตรวจ audit ตามคู่มือก่อนแก้ไข ห้ามเปิดโรงงานที่หมุนรุ่นค้างไว้ ตรวจ policy การสร้าง token แยกทิศทางกับผู้ดูแลก่อนเปิดงานจริง

### แผนเดิมก่อนตรวจ Part 4

1. ตรวจ preflight ในเครื่องของ Factory 0003–0008 และ Hub `20261226170000_platform_factory_events` → `20261226180000_platform_order_status_events` → `20261226190000_platform_documents` เทียบ API เดิม ตรวจ checksum และลำดับ template 38 ไฟล์บน PostgreSQL ชั่วคราว ตรวจสิทธิ์และ schema isolation ก่อนเสนออนุมัติ คง REVIEW_REQUIRED และ executable=false
2. ยืนยันข้อกำหนดเมนู Foliar 43/46 และทดสอบเมื่อปิด flags ไม่ลดเงื่อนไขของ test เดิม
3. BLOCKED สำหรับ migration จริงจนยืนยัน instance, DB, schema, role, history, backup/PITR และ recovery ตาม [ขั้นตอน migration](../docs/cloud-automation.md#migration) ห้ามรัน 0001–0002 ซ้ำ ณ สิ้น Part 3 ยังไม่ได้อนุมัติ Production Build หรือ Cloud จริง การ deploy เป็นหน้าที่ผู้ใช้

ชื่อ commit ที่เสนอสำหรับ Part 3

- Factory `feat(factory): automate tenant credentials and service identities for provisioning`
- Hub `chore(hub): prepare scheduled platform outbox job templates`

## ประวัติ Part 2

- Factory ใช้ `app/factories/[factoryId]/workspace.tsx`, `[...path]/page.tsx`, `app/api/factories/[factoryId]/modules/[...path]/route.ts` และ `src/server/factory-runtime/{business,business-context,routing,membership,storage}.ts` เชื่อมเมนูตามสิทธิ์, รายการธุรกิจ, รูปและเอกสาร ใช้ pool เดิมผ่าน context ใน `src/server/auth/access-repository.ts`, `src/server/database/database.ts`, `src/server/material-issues/material-issue-database.ts` และ `app/api/stock/_lib/stock-write-database.ts`
- Factory แยก cookie ใน auth-http, login, logout และ platform-admin/authorization เพิ่ม PATCH ใน `app/api/platform-admin/factories/route.ts` กับ `factory-repository.ts`, `app/(platform-admin)/admin/factories/factory-management-client.tsx` และ `migrations/platform/0007_factory_suspension.up.sql` การสร้างฐานใหม่ตั้งค่าเมนูและ DML ใน `src/server/platform-admin/provisioning/database-gateway.ts` ตรวจ catalog สองขั้นใน `database-contract.ts`
- Factory แยกไฟล์ใน `src/server/{sample-log-attachments,warehouse-receipt-images}.ts` และเอกสารใน `src/server/sales-hub/{documents,delivery,repository,outbox}.ts` ฝั่ง Hub ตรวจ `src/server/platform-factories/handler.ts`, `src/server/delivery-orders/{events,events-validation,queries,evidence,orders}.ts`, `src/server/invoices/{events,validation}.ts` และ `prisma/migrations/20261226190000_platform_documents/migration.sql` ดู `docs/platform-documents.md` ใน checkout Hub
- PASS Factory 121 และ Hub 55 ตาม runner รวม PostgreSQL 18.6 ชั่วคราวและระบบภายนอกจำลอง เพิ่มหลักฐานใน `scripts/fixtures/{job-identities,factory-services,business-runtime}.mjs`, `scripts/factory-hub-contract.postgres.test.mjs`, `scripts/{factory-login-boundary,platform-admin-authorization}.unit.test.mjs` และ Hub `scripts/{delivery-order-events,invoice-events}.unit.test.ts` ตรวจ ESLint และ TypeScript เฉพาะส่วนผ่าน
- ยังไม่รับรอง Production หรือ workflow ทุกหน้าจริง ต้องทดสอบการสลับแท็บและสิทธิ์จริง การนำเข้า/ส่งออกและไฟล์ครบวงจร เก็บข้อจำกัด Foliar 43/46 ไว้ใน Part 4 ไม่มีการแก้ seed เดิมหรือเปลี่ยน expected เพื่อให้ผ่าน ระวังฐานทดสอบเก่าที่ไม่ตรงกับ digest สิทธิ์ล่าสุด
- BLOCKED การใช้ migration บน Cloud SQL จนยืนยัน target, สิทธิ์, history และ backup/PITR ตรวจ 0003–0007 และ Hub 170000 → 180000 → 190000 ตามชื่อเต็มในแผนหลัก ไม่รัน 0001 หรือ 0002 ซ้ำ

ชื่อ commit ที่เสนอสำหรับ Part 2

- Factory `feat(factory): scope business modules, storage and suspension by factory`
- Hub `feat(hub): validate tenant delivery and invoice events and evidence`

## ประวัติ Part 1

### สิ่งที่ส่งมอบจาก Part 1

- Factory มีการรับช่วง lease และตรวจลำดับใน `src/server/sales-hub/outbox.ts` ประวัติและคำขอส่งซ้ำใน `src/server/sales-hub/outbox-audit.ts` และ `src/server/sales-hub/outbox-recovery.ts` ผู้ดูแลใช้งานผ่าน `app/api/factories/[factoryId]/outbox/route.ts` และ `src/features/production-orders/factory-hub-orders.tsx`
- Factory PASS 8/8 จาก `scripts/fixtures/factory-services.mjs` และ `scripts/fixtures/outbox-recovery.mjs` ผ่านตัวทดสอบ PostgreSQL เดิม, `scripts/legacy-outbox.postgres.test.mjs`, สัญญา Hub บนฐานชั่วคราว, `scripts/factory-login-boundary.unit.test.mjs` และ `scripts/factory-ui.contract.test.mjs`
- Hub เพิ่ม `src/server/platform-factories/outbox-worker.ts`, `scripts/recover-platform-outbox.ts`, `scripts/platform-outbox.unit.test.ts` และ `docs/platform-outbox.md` ผลรวมกับสัญญาเดิม PASS 17/17 การปิด flag ทำให้ CLI ข้ามการส่ง
- อัปเดต `AGENTS.md`, `docs/ROADMAP.md`, `docs/STATUS.md`, `docs/factory-services.md`, `docs/factory-order-status.md`, `docs/outbox-recovery.md`, `CHANGELOG.md` และไฟล์นี้ ตรวจ ESLint และ TypeScript เฉพาะส่วนผ่านทั้งสอง repository

### ข้อจำกัดก่อนเปิดใช้งาน

Part 3 จัด Job และ Scheduler ตามคู่มือ Hub หลังตรวจแผนสิทธิ์ Parts 4–5 ตรวจ [migration ของ Hub](../docs/factory-order-status.md) กับ schema เต็ม การส่งซ้ำพร้อมกัน OIDC สองทิศทาง บริการจริงและ Foliar ยังไม่ใช้ migration บน Cloud SQL ไม่เปลี่ยน IAM, Secret, deployment หรือ traffic คงทั้งสอง flag ปิดและ manifest รอตรวจสอบ

**ชื่อ commit ที่เสนอสำหรับ Part 1**

- Factory `feat(factory): recover tenant outbox deliveries and audit authorized retries`
- Hub `feat(hub): schedule recovery of approved factory outboxes`
