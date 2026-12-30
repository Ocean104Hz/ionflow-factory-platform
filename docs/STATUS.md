# สถานะ IonFlow Factory Platform

**Part 4 • Activation แยกจาก Hub ในโค้ดแล้ว** [ผลซ้อม 0009 และทดสอบ 27/27](release-verification.md) บนฐานชั่วคราวกับบริการจำลองเท่านั้น Production ยังอยู่ที่ 0008 รอ session ของ bootstrap และหลักฐานกู้คืนปัจจุบัน BIO-01 ยัง PROVISIONING ไม่ได้เปิด Worker หรือทดสอบ Login จริง ทั้งสอง flags ยังคงปิด

**30 ธ.ค. 2026 • BIO-01 ยัง BLOCKED** [ชุด A เปิด Secret Manager API แล้ว](cloud-automation.md) ชุด B/C อนุมัติแบบมีเงื่อนไข ยังไม่เปลี่ยน IAM หรือสร้าง Secret เพิ่ม ทดสอบการเตรียม Job, socket, Storage config และเงื่อนไข Activation ในเครื่อง 7/7 ไม่ได้ทดสอบ Cloud Job จริงหรือยืนยัน login

**30 ธ.ค. 2026 • BIO-01 BLOCKED** [ยืนยัน Cloud SQL IAM ของ Provisioner](cloud-automation.md) ปรับเฉพาะ binding โดยตรงในโครงการข้อมูลแล้ว Runtime คงเดิม ยังติดสิทธิ์องค์กร การยืนยันรหัส Secret, Firebase, Storage และ Job โรงงานยัง PROVISIONING ไม่เปิด flags

**30 ธ.ค. 2026 • working tree จาก fd27c8b** [ตรวจ Pending Packing](release-verification.md) คืน export ที่หายไปแล้ว Gateway ผ่าน 19/19 บนฐานชั่วคราว แต่ชุด Finished Goods ใช้ 0041 ปัจจุบันแล้วขาดตาราง รายการนี้ยังขวางการปล่อยระบบ ทั้ง BIO-01 และการอนุมัติ Template ยัง BLOCKED

**main 703ced5 • BIO-01 Login BLOCKED** [ผลล่าสุด](release-verification.md) พบ factory-provisioner แล้ว แต่ยังอ่าน policy ขององค์กรไม่ได้ หยุดก่อนสร้าง Secret [แนวทางใช้โครงการเดิม](cloud-automation.md) การสร้าง Template จาก 0041 และ Gateway สองโรงงานล้มเหลว ผล 45/45 ด้านล่างเป็นประวัติของโค้ดรุ่นก่อน

**29 ธ.ค. 2026 • BIO-01 Login BLOCKED** [Template 46/46 และ focused tests 45/45 ผ่านในเครื่อง](release-verification.md) ยังไม่อนุมัติ Template จริง ยืนยัน IAM ระดับองค์กรไม่ได้จึงหยุดก่อนสร้าง Secret ทั้งสาม และยังไม่มีโครงการเก็บ Runtime Secret ที่อนุมัติ งานเดิมยังไม่เริ่ม

**29 ธ.ค. 2026 • Platform 0003–0008 APPLIED / VERIFIED บน Production** [หลักฐานกู้คืนและผลหลัง COMMIT](release-verification.md) กู้ Local 18.7 ผ่าน ตรวจข้อมูลเดิม 7 แถวตรงทั้งหมดและสิทธิ์แยกตามขอบเขต FF-001 ACTIVE, BIO-01 PROVISIONING งานเดิม PENDING attempt 0 ยังไม่พร้อม Login หรือเปิด Worker ไม่เปลี่ยนผล Release Gate อื่น ข้อมูลที่ระบุว่ายังไม่ Apply 0003–0008 ด้านล่างเป็นประวัติก่อนรอบนี้

## 29 ธ.ค. 2026 • Part 4 • Release A BLOCKED

**ร่างมาตรฐานทีม** [คู่มือร่วม](CODING-STANDARDS.md) ครอบคลุมเก้าโมดูล ตรวจ path และตัวอย่างกับ working tree เท่านั้น ยังไม่บังคับใช้เป็นมาตรฐานร่วม ไม่มีการเพิ่ม CI หรือทดสอบ application รอบนี้ ผลทดสอบและสถานะปล่อยด้านล่างมาจากรอบ Release A เดิม

[ผลตรวจ แผนปล่อยและวิธีย้อนกลับ](release-verification.md) บน main@5387fea พร้อม working tree ผ่าน 108/108, ESLint และ Production Build แบบแยก ตรวจ 401 no-store ครบสาม API มีข้อความ QC ระหว่าง build ต้องยืนยันด้วย session จริง ทดสอบ 0042 บน PostgreSQL 18.7 ผ่าน แต่ Foliar จริงยังมี drift และสิทธิ์เกิน ยอด 100,000 ซองทั้งหมดผูกใบสั่งที่ลบ ยังรอคลัง, history, recovery และช่วงหยุดเขียน ไม่มีการปรับยอด Apply จริง หรือ Deploy

**Release B BLOCKED** ผ่านการตรวจ Template และ catalog 46 ไฟล์ในเครื่อง คง REVIEW_REQUIRED, executable=false, flags ทั้งสอง false และ Sandbox ON HOLD ยังไม่อนุมัติเปิดโรงงานใหม่ แยกจากเส้นทาง Foliar เดิม

## หลักฐานก่อนหน้า

**28 ธันวาคม 2026 • main@5387fea • ไม่พร้อม Deploy** [Production Preflight](release-verification.md) พบโครงสร้างและข้อมูลตาม 0037–0040 แต่ขาดประวัติ checksum จริง ส่วน 0041 มีตารางเดิมที่ไม่รองรับ code_new เป็น null สิทธิ์เกินและยอดรับจากเอกสารที่ลบแล้ว ห้ามรันซ้ำ Template ผ่านระดับไฟล์ 46/46 ยังไม่อนุมัติ Hub 72/75 และ 13 เคสที่เลือกยังไม่ผ่าน ไม่ได้ Apply หรือ Deploy

ข้อมูล ณ 28 ธันวาคม 2026 ตามผลที่บันทึกไว้ ยังไม่พร้อมเปิดสร้างโรงงานอัตโนมัติ

**Part 4 • Production BLOCKED • Sandbox ON HOLD** [ผลอ่านจริงเวลา 14:12–14:20 น.](release-verification.md) ยืนยัน ionflow-central-postgres ฐาน production 18.7 และ effective ADMIN โดยไม่มีแถวตรง Worker ไม่มีสิทธิ์ข้อมูลหรือ EXECUTE ใน public ยังไม่ได้ใช้ session bootstrap หรือพิสูจน์ GRANT จริง ตรวจ Hub ไม่พบแถวขัดกับ CHECK ทั้ง 5 ไม่มีการเปลี่ยนฐานจริง

**ผลรวมล่าสุด** #44 อยู่บน main ที่ 69afe21 ต่อด้วย #43 และ #42 ใช้ Dashboard และรายงานสินค้ารอบรรจุจากฐานตามสิทธิ์โรงงาน [ดูผลตรวจและข้อจำกัด](release-verification.md) ยังไม่ Apply ชุด Foliar หรือเปิด flags

**ประวัติรอบ #44** รวม `main@30e425b` กับ `refactor/factory-clone-readiness@514d9e3` ในเครื่องแล้ว ระบบรายงานรับจ่ายสินค้าสำเร็จรูป ตรวจรับวัสดุและ QC ใช้สิทธิ์และฐานตามโรงงาน สินค้ารอบรรจุยังเป็นข้อมูลชั่วคราวในหน้าเว็บตาม main มี 43 เส้นทางใน businessModules และเมนู Foliar สูงสุด 32 รายการตามสิทธิ์ เกณฑ์เดิม 29 รายการเป็นผลก่อนรวมสาขา Hub `c4a48a1` ยังมี migration 3 ไฟล์ที่ Git ยังไม่ติดตาม

**ประวัติรอบก่อนแก้ 0003** ผู้ใช้ยืนยันว่ายังไม่มี Sandbox ที่อนุมัติ [ตรวจ Cloud SQL ต้นทางและสิทธิ์ผู้ตรวจ](0003-rehearsal.md) เวลา 11:25–11:28 น. ไทย ยืนยัน 18.7, backup สำเร็จ 7/7, อ่านช่วง PITR และ IAM ต้นทาง 6/6 ได้ ยังตรวจ IAM ปลายทางไม่ได้ Restore, ผู้มอบ Worker และผลต่อ 12 บัญชีบน Sandbox ยัง NOT RUN ไม่มีการเปิด session ฐานข้อมูลหรือเปลี่ยน Cloud รอบนี้

**ผลในเครื่องก่อนแก้ 0003** [ตรวจข้อจำกัด 0003](0003-change-list.md) และแก้การปฏิเสธสิทธิ์ข้ามโรงงาน ตรวจ 0003–0008, 38 templates, Gateway และ Worker 44/44, Hub 72+3 และ event contract 3/3 บน PostgreSQL 18.6 ชั่วคราว ตรวจ flag และบัญชี Job 5/5 [คำสั่งและผล](../handoffs/CURRENT.md) ยังไม่มีผล Cloud SQL Sandbox หรือการรับรองบัญชีระบบ 3 ราย

## สถานะตาม [Final Roadmap](ROADMAP.md)

| Part | Implementation | Testing | Migration | Production Readiness |
| --- | --- | --- | --- | --- |
| 1 Outbox | [Worker ตามรอบ การกู้คืนและ API ผู้ดูแล](outbox-recovery.md) พร้อมในเครื่อง | PASS Factory 8/8 และ Hub 17/17 รวมบริการจำลองและฐานชั่วคราว | ไม่มี migration ใหม่ ใช้ template 0006 และสัญญา Hub เดิม | ยังไม่ตั้งรอบบน Cloud หรือยืนยัน OIDC และ Foliar จริง |
| 2 Runtime | [41 โมดูลก่อนรวม mainและสิทธิ์ผู้ดูแล](multi-tenant-runtime.md) | PASS Factory 121 และ Hub 55 เฉพาะในเครื่อง | 0007 และ Hub 20261226190000 ผ่านฐานชั่วคราว | รอทดสอบทุก workflow, การแยกหลายแท็บ, Foliar และ Cloud จริง |
| 3 Cloud | [ออก credential, หมุนรุ่น, สร้างคู่บัญชี, Job และ Scheduler](cloud-automation.md) | PASS PostgreSQL 20, Job 5 และ Hub 17 ใช้ Cloud จำลอง | 0008 ผ่านฐานชั่วคราว ยังไม่ใช้จริง | BLOCKED รอ IAM, บริการจริงและการตรวจ release |
| 4 Readiness | รวม #43 และ #42 ต่อจาก #44, Template 46/46 REVIEW_REQUIRED | Gateway 18/18, Template 2/2, ตรวจไฟล์ 3/3, login และ URL 3/3, job 1/1, order 38/38, #43 ผ่าน 128/141 มี 13 เคสเดิมที่ไม่ผ่าน | ซ้อม 0034–0041 บน 18.6 อ่านจริง 18.7 พบ 0041 ไม่ตรง registry สอดคล้องถึง 0002 และ Hub 72/75 | BLOCKED ขาด bootstrap preflight, history, recovery, catalog 18.7 และตรวจชุดเผยแพร่ |
| 5 Deployment | ผู้ใช้รับผิดชอบการ deploy | NOT RUN ทั้ง 20 ขั้น | รอ Part 4 | ยังไม่ deploy หรือเปลี่ยน traffic |

[ส่งต่อ Part 5 แบบมีเงื่อนไข](../handoffs/CURRENT.md) ยังต้องปิดข้อค้าง Part 4 ก่อน deploy หรือเริ่ม E2E คงทั้งสอง flag เป็น false ผลจาก Parts ก่อนหน้าแยกจากผล Part 4

Part 3 ตรวจการกู้คืนหลังขาดคำตอบจากการสร้างทรัพยากรและการหมุนแบบระงับโรงงาน คลิกดู [ข้อจำกัดเมื่อจองเพิ่ม version แล้วไม่มีหลักฐานการเขียน](cloud-automation.md) ไม่สร้าง version ซ้ำโดยคาดเดา CLI ทั้งสองหยุดทำงานเมื่อปิด flag ยังไม่สร้าง Cloud Run Job, Scheduler หรือบัญชีจริง

## ประวัติ Cloud SQL และระบบจริงก่อนเปลี่ยนเกณฑ์ 0003

[รายการเปลี่ยนสิทธิ์สำหรับ 0003](0003-change-list.md) ตรวจแบบอ่านอย่างเดียวแล้ว 12/12 บัญชี ประกอบด้วย runtime 5, owner 4 และ Cloud SQL 3 เสนอให้ DBA ใช้ postgres เป็นผู้มอบ Worker Membership ให้ platform_bootstrap_admin หลังยืนยันในสภาพแวดล้อมที่อนุมัติ ยังไม่ได้ทดสอบ GRANT จริงหรืออนุมัติถอน USAGE จาก PUBLIC ตรวจเฉพาะส่วน 7/7 บนฐานชั่วคราวและ ESLint ผ่าน ไม่นับซ้ำกับรอบก่อนหน้า

[ตรวจเพิ่มเติมก่อน 0003](0003-remediation.md) พบ LOGIN ที่มี CONNECT และอาจเสีย USAGE บน public 12 บัญชี สองแอปยังมีสิทธิ์บน schema ของตัวเอง ไม่พบวัตถุใน public ที่ตรวจ แต่ยังต้องยืนยันงานภายนอก ให้ DBA ตรวจผู้มอบ membership, รายการผู้ใช้ที่ต้องคงสิทธิ์และแผนกู้คืนก่อนเปลี่ยนจริง ทดสอบบน 18.6 ชั่วคราวเท่านั้น

**BLOCKED** ตรวจฐานจริง PostgreSQL 18.7 แบบอ่านอย่างเดียว 28 ธันวาคม 2026 ไม่พบ direct membership ของ bootstrap ตามเงื่อนไข 0003 และ Worker มี USAGE บน schema public ผ่าน PUBLIC ห้ามปรับสิทธิ์ร่วมเอง ตรวจ backup อัตโนมัติล่าสุด 3 รอบสำเร็จและ PITR เปิดอยู่ ยังไม่ทดสอบ restore ดู [รายงาน](release-verification.md)

ยืนยันทะเบียน Foliar เปิด 48/50 รายการ ผู้ดูแลมีสิทธิ์ครบทุกเส้นทาง รวมสองเมนูคลัง ยืนยัน Sidebar สูงสุด 29 รายการแล้ว ยังไม่ได้ตรวจการใช้งานใน browser จริง

APPLIED หมายถึงผู้ใช้ให้ผลการใช้และตรวจ migration แล้ว ส่วน PREPARED หมายถึงมีโค้ดที่จัดเตรียมไว้ ยังไม่ได้ตรวจยืนยันในเครื่อง

| ส่วนงาน | หลักฐาน |
| --- | --- |
| Platform registry migration 0001 | APPLIED and verified |
| Platform runtime read-only connection | User check passed |
| Super Admin authentication and page protection | ทดสอบการปฏิเสธสิทธิ์ด้วย session และ Firebase จำลองแล้ว ยังต้องตรวจระบบจริง |
| Existing Foliar registration | GET returned FF-001, ACTIVE, ID 43fab040-d93d-4769-b5f7-48f21deedfd2 |
| Real factory list and create dialog | GET observed; POST code prepared, no real production creation tested |
| Worker permission migration 0002 | APPLIED and verified; worker NOLOGIN |
| 0003–0008 และ migration event ฝั่ง Hub | ยังไม่พบผล 0003–0008 ใน catalog และ Hub ค้าง 3 รายการ ตรวจประวัติ 72 รายการตรงเมื่อเทียบ LF/CRLF |
| Runtime access และผู้ดูแลโรงงาน | [ทดสอบเฉพาะในเครื่อง](factory-runtime-access.md) ยังไม่ยืนยัน Secret Manager และ Firebase จริง |
| Storage และ Sales Hub ของโรงงานใหม่ | เชื่อมโค้ดสอง repository และทดสอบในเครื่องแล้ว ยังไม่ยืนยัน GCS, OIDC, IAM และการอนุมัติจริง ดู [ขอบเขต](factory-services.md) |
| Login และ Dashboard รายโรงงาน | [ผลตรวจการเลือกโรงงาน](factory-runtime-routing.md) ผ่านในเครื่อง ยังไม่ได้ตั้งกุญแจ session หรือตรวจบนระบบจริง |
| คำสั่งผลิตจาก Sales Hub รายโรงงาน | [ทดสอบ 57 รายการ](factory-order-status.md) บนโค้ดสอง repository และฐานชั่วคราว คงบริการปิด ยังไม่ได้ใช้ migration 20261226180000 บน Hub จริง |
| Cloud Run Job and application deployment | Not performed |

- 0001 ยืนยันตาราง `factories`, `platform_admins`, `factory_database_configs`, `factory_provisioning_jobs` และ `factory_audit_logs` ใน `platform_admin` โดยคง schema โรงงานเดิมไว้ ยังไม่ได้พิสูจน์การแยกสิทธิ์ครบทุกโรงงาน
- 0002 ผ่าน `scripts/bootstrap-provisioning-worker.mjs --apply` และ `--verify` ตามที่ผู้ใช้รายงาน worker อัปเดต registry และสถานะงานได้จำกัด เพิ่ม config และ audit ได้ ไม่มีสิทธิ์ใช้ schema น่าน เป็นสมาชิก owner อ่านข้อมูล admin ลบโรงงาน หรือสร้าง schema
- ผู้ใช้อัปเดต `.env.local` และ `.env.example` แล้ว pool เลือก proxy หรือ socket ด้วย NODE_ENV ยังไม่ทดสอบ production socket
- Part 2 แยก cookie ผู้ดูแล ตรวจอายุไม่เกิน 8 ชั่วโมงและตรวจ active UID ทุกคำขอ เมื่อเปลี่ยนรุ่นผู้ดูแลต้อง login ใหม่ ยังไม่ทดสอบ Firebase จริง

## ผลทดสอบบน PostgreSQL 18.6 ชั่วคราว

| ส่วนงาน | ผลที่บันทึกไว้ |
| --- | --- |
| Factory template generation | ผ่าน 46 เทมเพลตในสอง schema รวมถึงการปฏิเสธสิทธิ์บางรายการ การ rollback และ replay ดู [ขอบเขตการทดสอบ](factory-template-review.md) |
| 0003 | ทดสอบ [provisioning gateway และบัญชีแยก](provisioning-identities.md) แล้ว |
| Database gateway, migration runner/history, verifier | Atomic DDL, catalog verification, rollback, locked retry and COMMIT reconciliation tested on disposable PostgreSQL 18.6. ดู [การกู้คืน](factory-database-recovery.md) |
| Database executor/backend/gateway integration | Worker ผ่านก่อนรวมสาขากับชุดเดิม 38 ไฟล์ ชุด 46 ไฟล์ผ่านเฉพาะ Template และ Gateway กับ SCRAM สองโรงงาน ยังไม่ได้รัน Worker suite ใหม่ |
| 0004 | ผ่านการทดสอบ [รับงาน ลองใหม่ ป้องกันงานเก่าเขียนทับ และกู้คืนงาน](provisioning-job-recovery.md) |
| 0005 | ทดสอบบัญชี SCRAM แยกโรงงาน การลองซ้ำ และสิทธิ์ของ UID แล้ว ดู [ผลตรวจและข้อจำกัดเมนูเดิม](factory-runtime-access.md) |
| 0006 และสัญญา Hub | [ผลตรวจบริการรายโรงงาน](factory-services.md) ผ่านชุด Factory 36/36 และ Hub 23/23 |
| การเลือกโรงงาน | [ทดสอบ 52 รายการ](factory-runtime-routing.md) รวมถึง UID เดียวในสองโรงงานและการอ่านคำสั่ง Hub แยกกัน |
| 0007 และเอกสาร Hub | [ผลตรวจ Part 2](multi-tenant-runtime.md) รวมการระงับ การคืนสิทธิ์ และการปฏิเสธ Event ผิดโรงงาน |
| 0008 | [ผลตรวจ Cloud Automation](cloud-automation.md) บน cluster ชั่วคราว ยังไม่ได้ตรวจ credential หรือ IAM จริง |

ดู [แผนงาน](ROADMAP.md)
