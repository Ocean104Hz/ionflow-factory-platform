# ประวัติการเปลี่ยนแปลง

## แยก Factory Activation ออกจาก Sales Hub

เพิ่ม [0009](migrations/platform/0009_independent_hub_activation.up.sql) และปรับ Worker ให้ตรวจฐาน Template สิทธิ์และ Storage ก่อน ACTIVE เชื่อม Hub ภายหลังด้วย Job ID เดิม ใช้ lease แยกและตรวจสิทธิ์ก่อนเข้าถึงข้อมูล Hub ปรับการเตรียม Job และเพิ่มการทดสอบ [ผลตรวจในเครื่องและสถานะ Production](docs/release-verification.md)

## 2026-12-30 — เตรียม Provisioning Job แบบปิดการทำงาน

เปิด Secret Manager API ใน ionflow-data-prod ตามชุด A เพิ่ม [ตัวเตรียมคำสั่งในเครื่อง](scripts/release/provisioning-job.mjs) และ [ขั้นตอนสร้าง Job](docs/DEPLOYMENT.md) ทดสอบการแยก credential และยืนยันว่า Activation ยังบังคับ Sales Hub ไม่เปลี่ยน ACL หรือเปิด Worker

## 2026-12-30 — จำกัด Cloud SQL Client ของ Provisioner

บันทึก [ผลตรวจหลังเปลี่ยน IAM ของ ionflow-data-prod](docs/cloud-automation.md) เฉพาะบัญชีงานให้เข้าถึง instance ตามเงื่อนไขที่อนุมัติ ไม่เปลี่ยน binding ของเว็บ ไม่มีการสร้าง Secret หรือรัน Job

## 2026-12-30 — คืนฟังก์ชันรับจ่ายสินค้ารอบรรจุ

คืน `savePendingPackingMovement`, `cancelPendingPackingSource` และชนิดข้อมูลที่ใบสั่งสินค้าสำเร็จรูปเรียกใช้ คง API รายใบสั่งเดิม เพิ่มการทดสอบแก้และยกเลิกเอกสารเลขเดียวกันสองโรงงาน แก้การอ่าน path ที่มีช่องว่างของชุดทดสอบ Windows [ข้อจำกัดของ 0041](docs/release-verification.md)

## 2026-12-29 — ตรวจ IAM และ Runtime Secret สำหรับ BIO-01

บันทึก [การตั้งค่าบนโครงการเดิม](docs/cloud-automation.md) และ [ผลตรวจ main 703ced5](docs/release-verification.md) ยังยืนยัน IAM ที่สืบทอดไม่ได้ พบปัญหา 0041 และ Gateway หลังรวมโค้ด ไม่มีการสร้าง Secret หรือเปิด Worker

## 2026-12-29 — ตรวจความพร้อม BIO-01 หลัง Platform 0008

ตรวจ Template 46 ไฟล์กับ generator และ PostgreSQL 18.7 จัดทำ [รายการเชื่อมต่อแยกเว็บและ Job](docs/cloud-automation.md) และ [ผลทดสอบ 45/45](docs/release-verification.md) คงการปิดระบบสร้างโรงงาน ยังไม่ได้สร้าง Secret เพราะยืนยันสิทธิ์ที่สืบทอดไม่ได้

## 2026-12-29 — Platform 0003–0008 บน Production

เพิ่มทางเลือก Logical Restore ที่ผู้รับผิดชอบอนุมัติเฉพาะชุดนี้ ซ้อมกู้ PostgreSQL 18.7 ในเครื่องแล้ว Apply ครบ 6 ไฟล์ใน transaction เดียว ตรวจ postflight และข้อมูลเดิมทั้งหมดผ่าน คง BIO-01 PENDING และ Foliar ACTIVE [ผลกู้คืน คำสั่งและข้อจำกัด](docs/release-verification.md) ยังไม่เปิด Worker หรือ Deploy

## 2026-12-29 — ตรวจคิวก่อนอัปเกรด Platform

ยืนยัน [Bootstrap Preflight บน production](docs/release-verification.md) ผ่าน psql แบบโต้ตอบ และเทียบประวัติ 0001–0002 กับ catalog จริง บันทึกการอนุญาตสิทธิ์เฉพาะที่กำหนดใน 0003–0008 ก่อน Apply

รองรับ PENDING ที่ตรงกับ audit การสร้างและยังไม่เคยเริ่ม เพิ่มการล็อกคิวตลอด 0003–0008 และตรวจความครบถ้วนก่อน commit ซ้อมทั้ง rollback และ postflight บนฐานชั่วคราวก่อนใช้จริง

## รอตรวจทาน — มาตรฐานร่วมการพัฒนาโรงงาน

เพิ่ม [สารบัญและกฎร่วม](docs/CODING-STANDARDS.md) คู่มือเก้าโมดูล กฎตาม directory และ [รายการตรวจ PR](docs/PR-CHECKLIST.md) แยกข้อกำหนดสำหรับระบบเดิมและโรงงานใหม่ อ้างอิงโค้ด main@5387fea และงาน Release A ใน working tree รอบนี้แก้เฉพาะ Markdown ไม่มีการเพิ่ม CI หรือเปลี่ยน Release Gate

## 2026-12-29 — เตรียม Release A สำหรับ Foliar

เพิ่ม 0042 แบบ forward-only สำหรับโครงสร้างและสิทธิ์สินค้ารอบรรจุเดิม แยกออกจากตัวสร้าง Template ตรวจรหัสทั้งสองแบบ ป้องกันยอดซ้ำ การนำรายการยกเลิกกลับมาใช้ และการลบใบสั่งที่ยังมียอดค้างใน transaction เดียว ปรับการทดสอบเอกสาร 13 เคสตามหน้าจอและการจองเลขปัจจุบัน ตรวจบน PostgreSQL 18.7 และ Build ในเครื่องผ่าน [หลักฐานและสิ่งที่ขวางการปล่อย](docs/release-verification.md) ไม่มีการเปลี่ยน Production

## 2026-12-28 — Production Preflight ของ 5387fea

ตรวจฐานจริงแบบอ่านอย่างเดียว พบตารางสินค้ารอบรรจุรุ่นเดิมที่ไม่ตรง 0041 และยอดเชื่อมเอกสารที่ลบแล้ว ตรวจ Template 46 ไฟล์ ประวัติ Hub และสาเหตุของ 13 เคสที่ยังไม่ผ่าน [หลักฐานและข้อจำกัด](docs/release-verification.md) ไม่มีการเปลี่ยนฐานจริงหรือ Deploy

## 2026-12-28 — รวม #43 และ #42 เข้ากับระบบหลายโรงงาน

- รวมข้อมูลสต็อก Dashboard งานเอกสารและยอดสินค้ารอบรรจุผ่านบริบทโรงงานเดิม ย้าย Migration ใหม่ของ #42 เป็น 0041 คง 0035 เดิม
- เพิ่ม Template 0037–0041 และตรวจการแยกโรงงานกับ PostgreSQL ชั่วคราว [ผลตรวจและข้อจำกัดของเทสต์เดิม](docs/release-verification.md) ไม่มีการ Apply บน Production หรือ Deploy

## 2026-12-28 — Part 4 รวม Factory main และระบบหลายโรงงาน

- รวมรายงานรับจ่ายสินค้าสำเร็จรูป เลข FGM สินค้ารอบรรจุแบบชั่วคราว ตรวจรับวัสดุและชื่อวัตถุดิบ QC เชื่อมหน้าจอ เมนู API และเอกสารกับ Factory Context
- นำงานหลักจาก main มารวมกับ Dashboard, BOM, การผลิต, จัดซื้อ, บรรจุ, WIP และ Sales Hub รักษาการยกเลิกเอกสารและประวัติ ledger ตรวจจุดเลือกสต็อกบรรจุให้ใช้ URL โรงงาน
- เพิ่ม Template 0034–0036 รวม 41 ไฟล์และตรวจ 62 ตารางธุรกิจบน PostgreSQL ชั่วคราว คง REVIEW_REQUIRED ไม่มีการใช้ migration จริง ดู [ผลตรวจ](docs/release-verification.md)

## 2026-12-28 — Part 4 ตรวจ Release Gate หลังเปลี่ยน HEAD

- บันทึก [ผลอ่าน Cloud SQL 18.7](docs/release-verification.md) แยก effective ADMIN จากผล GRANT ที่ยังพิสูจน์ไม่ได้ ตรวจเงื่อนไขฐาน Hub และข้อมูลเดิมเทียบ CHECK ใหม่ห้าข้อ
- ตรวจ 38 templates และทดสอบ Gateway ผ่าน 15/15 หลัง checkout พบสาขา Part 4 ยังขาดหน้าและ API ที่มีใน main และฐาน Foliar มีโครงสร้าง 0034–0036 แล้ว ไม่เปลี่ยนสิทธิ์หรือใช้ migration จริง

## 2026-12-28 — Part 4 ใช้ฐานร่วมเดิมโดยคง PUBLIC USAGE

- ปรับเฉพาะ migration 0003 ที่ยังไม่ใช้ตามหลักฐานเดิม แยกการค้นชื่อออกจากสิทธิ์ข้อมูล ตรวจอำนาจมอบ Worker และตรวจผล GRANT ก่อน commit เพิ่ม [เงื่อนไขร่วม](docs/provisioning-identities.md) ใน SQL, Gateway, Job และ Runtime
- ทดสอบความคงเดิมของ 12 บัญชีจำลอง การปฏิเสธสิทธิ์ตาราง คอลัมน์ sequence และ routine รวม SECURITY DEFINER ตลอดจนการแยก schema และการกู้คืนบน PostgreSQL ชั่วคราว พัก Sandbox ไม่มีการเปลี่ยน Production

## 2026-12-28 — Part 4 ปิดช่องว่างการตรวจสิทธิ์ schema โรงงาน

- Runtime ปฏิเสธสิทธิ์ส่วนเกินทั้งสองทิศทาง ตรวจอำนาจ bootstrap ก่อน 0003 และตรวจ schema ของ Job อีกครั้งหลัง 0008 โดยไม่เปลี่ยน migration
- เพิ่ม [หลักฐานจากฐานชั่วคราว](docs/0003-change-list.md) เรื่องการมอบสิทธิ์ Worker และผลต่อ Hub เมื่อจำกัด public รวมถึงกติกาทำงานอิสระต่อเมื่อพบ blocker ใน AGENTS.md

## 2026-12-28 — Part 4 ตรวจความพร้อมก่อนซ้อม 0003 แบบอ่านอย่างเดียว

- บันทึก [ผลตรวจ Cloud SQL ต้นทาง](docs/0003-rehearsal.md) ครอบคลุม backup อัตโนมัติ 7 ชุด ช่วง PITR และสิทธิ์บัญชีผู้ตรวจ แยกผลจากการทดสอบ restore จริง
- ยืนยัน BLOCKED ก่อนจุด A เนื่องจากยังไม่มี Sandbox ที่อนุมัติ ไม่มีการเปลี่ยนทรัพยากร สิทธิ์ หรือฐานข้อมูล

## 2026-12-28 — Part 4 แผนซ้อม Cloud SQL 18.7 สำหรับ 0003

- เพิ่ม [แผนซ้อมและการกู้คืน](docs/0003-rehearsal.md) และ [จุดตรวจหลัง 0003](scripts/release/0003-postflight.sql) ขยายรายงานให้เห็น USAGE ที่มีผลจริงแยกจากสิทธิ์ผ่าน PUBLIC
- ตรวจบัญชีจำลองทั้ง 12 ราย การย้อนสิทธิ์และการตรวจจาก session ใหม่บน PostgreSQL 18.6 ผ่าน 9/9 ไม่มีการใช้ Cloud หรือเปลี่ยน migration เดิม

## 2026-12-28 — Part 4 ตรวจบัญชีและผู้มอบสิทธิ์ 0003

- ขยายรายงานอ่านอย่างเดียวให้แยกประเภทบัญชี ตรวจสิทธิ์โดยตรงและสิทธิ์ที่มีผลต่อ Worker ตรวจชื่อที่หายไปและรวมยอดบัญชีใหม่โดยไม่เปิดเผยชื่อ
- จัดทำ [รายการเสนอก่อนเปลี่ยนสิทธิ์](docs/0003-change-list.md) ครบ 12 รายการ ชุดทดสอบผ่าน 7/7 ไม่แก้สิทธิ์หรือใช้ migration บน Production

## 2026-12-28 — Part 4 เตรียมแก้สิทธิ์ก่อน 0003

- เพิ่ม [รายงานผลกระทบ](scripts/release/0003-impact.sql) กับ [แผนสำหรับ DBA](docs/0003-remediation.md) ตรวจ Foliar และ Hub แบบอ่านอย่างเดียว แยกสาเหตุ membership ออกจาก PUBLIC ใน preflight
- ซ้อมบนฐานชั่วคราวรวม regression ของ gateway ผ่าน 20/20 คง migration และสิทธิ์จริงเดิม

## 2026-12-28 — Part 4 ตรวจ Production แบบอ่านอย่างเดียว

- [ยืนยันทะเบียน Foliar และประวัติ Hub](docs/release-verification.md) ปรับเฉพาะสัญญาทดสอบเมนูตามเกณฑ์ที่ผู้ใช้ยืนยัน 29 รายการ ผ่าน 10/10 ไม่มีการแก้หน้าจอหรือสิทธิ์
- ซ้อม migration Hub ตามประวัติจริงและลำดับชื่อบน PostgreSQL ชั่วคราวผ่าน 2/2 พบเงื่อนไขสิทธิ์ที่ยังไม่ผ่านสำหรับ Factory 0003 ยังไม่ใช้ migration จริง ไม่เปลี่ยน IAM, flags หรือ deploy

## 2026-12-28 — Part 4 ตรวจในเครื่อง ยังไม่เผยแพร่

- เพิ่ม [รายงานและคำสั่งตรวจ](docs/release-verification.md) กับ SQL อ่านอย่างเดียวสำหรับ registry และ Foliar ตรวจ 38 templates, Factory 0003–0008 บนฐานชั่วคราว และประวัติ Hub 72+3 รายการพร้อมทดสอบรันซ้ำ
- แก้ตำแหน่ง use client ของใบเบิกวัสดุและให้ API ยอด WIP รอ request ก่อนอ่านสิทธิ์ Build ผ่านทั้งสอง repo ตรวจเฉพาะส่วนผ่าน 38 และไม่ผ่าน 2 เรื่องเมนู เก็บข้อกำหนดเดิมจนกว่าจะยืนยันทะเบียนและสิทธิ์จริง ไม่เปิด flag หรือใช้ migration บนระบบจริง

## 2026-12-27 — Part 3 ในเครื่อง ยังไม่เผยแพร่

- เพิ่ม [0008 และขั้นตอนจัดเตรียม Cloud](docs/cloud-automation.md) ออก secret ต่อ UUID ตรวจรุ่นจาก registry และหมุน credential ของโรงงานที่ระงับ รองรับการรับช่วงเมื่อการตอบกลับขาดหาย
- Worker สร้างคู่บัญชีตามทิศทาง ตรวจ uniqueId และสถานะก่อนเปิดโรงงาน ตรวจ bucket, marker, Firebase และการอนุมัติ Hub เพิ่ม heartbeat ที่ตรวจ attempt และ step
- เพิ่ม CLI, Dockerfile และแม่แบบ Job กับ Scheduler ทั้งสองฝั่ง ตรวจในเครื่องผ่าน 42 รายการรวมผลของตัวทดสอบแม่ ไม่มีการสร้างทรัพยากรจริง เปลี่ยน IAM หรือ deploy

## 2026-12-27 — Part 2 ในเครื่อง ยังไม่เผยแพร่

- เชื่อมหน้าและ API ธุรกิจเดิมกับ session, membership, role, pool และ schema ที่ตรวจจากทะเบียน แยกเมนู ข้อมูลหลัก คลังและเอกสารตาม UUID ดู [inventory และคำสั่งทดสอบ](docs/multi-tenant-runtime.md)
- แยก cookie ผู้ดูแล เพิ่มการระงับและเปิดกลับพร้อม audit ผ่าน migration 0007 ปรับสิทธิ์ DML และเมนูเฉพาะโรงงานที่สร้างใหม่ ตรวจ catalog ก่อนและหลังโดยไม่แก้ประวัติ 38 ไฟล์
- ผูกไฟล์กับเอกสารและโรงงาน รองรับใบส่งสินค้าและใบแจ้งหนี้ผ่าน outbox กับ Hub ที่ตรวจสิทธิ์รายโรงงาน เตรียม Hub migration 20261226190000 ยังไม่ใช้กับระบบจริง
- ตรวจเฉพาะส่วนผ่าน Factory 121 และ Hub 55 รวม PostgreSQL ชั่วคราวและบริการจำลอง ยังไม่มีการเปิด flag, deploy หรือเปลี่ยน IAM

## 2026-12-26 — งานในเครื่องที่ยังไม่ได้เผยแพร่

- เพิ่ม [การกู้คืนคิว Event รายโรงงาน](docs/outbox-recovery.md) รองรับการเรียกตามรอบจาก Hub เก็บ Audit ในธุรกรรมเดียวกับการเปลี่ยนสถานะคิว กันผลจาก Worker ที่หมดสิทธิ์ และให้ผู้ดูแลตรวจและสั่งส่งซ้ำจากหน้าคำสั่งผลิตโดยใช้ Event เดิม

- กำหนด [Final Roadmap 5 Parts](docs/ROADMAP.md) เป็นแผนหลัก แยกผลพัฒนา ทดสอบ migration และความพร้อมใช้งานจริงใน [STATUS](docs/STATUS.md)

- เพิ่ม[หน้าคำสั่งผลิตจาก Sales Hub รายโรงงาน](docs/factory-order-status.md) แยกสิทธิ์อ่านและเปลี่ยนสถานะ ป้องกันคำสั่งซ้ำ บันทึก Event ในธุรกรรมเดียวกับเอกสาร และเตรียม migration ฝั่ง Hub สำหรับ 5 สถานะ

- เพิ่ม [การเข้าสู่ระบบแยกโรงงาน](docs/factory-runtime-routing.md) ผูก session กับโรงงาน ตรวจสมาชิกและสิทธิ์ใหม่ทุกคำขอ รองรับ Dashboard, ข้อมูลผู้ใช้, หน้าตาโรงงาน และการอ่านคำสั่ง Sales Hub

- เพิ่ม [Storage และ Sales Hub รายโรงงาน](docs/factory-services.md) แยก UUID และบัญชีบริการ พักงานรอผู้ดูแล Hub ผ่าน 0006 และทดสอบการป้องกันการเข้าถึงข้ามโรงงาน

- ผูก UID ผู้ดูแลจาก Firebase ตั้งแต่สร้างคำขอ เพิ่ม 0005 และการเข้า PostgreSQL แยกโรงงานผ่าน Secret Manager พร้อม API ตรวจสมาชิกและทดสอบการกู้คืน ดู [ขอบเขตและผลตรวจ](docs/factory-runtime-access.md)

- แก้ชื่อและสิทธิ์ของเทมเพลต 0007 ที่ 0023 ต้องใช้ ป้ายกำกับใน 0001 และการคำนวณ checksum เมื่อไฟล์ใช้รูปแบบขึ้นบรรทัดใหม่ต่างกัน ดู [บันทึกการตรวจเทมเพลต](docs/factory-template-review.md)
- เพิ่มการตรวจประวัติ migration และโครงสร้างฐานข้อมูล รวมถึงการตรวจซ้ำเมื่อไม่ได้รับผล COMMIT ดู [การกู้คืนฐานข้อมูล](docs/factory-database-recovery.md)
- แยกบัญชีเข้าใช้งานของ worker และ provisioner ออกจากบทบาท NOLOGIN และเชื่อม database executor กับขั้นตอนรับงาน ลองใหม่ และกู้คืนงาน ดู [การกู้คืนงาน](docs/provisioning-job-recovery.md)
- จัดเอกสารโครงการแยกตามหน้าที่ ดู [สารบัญ](README.md)

## Phase 1 — ผลตรวจต้นแบบ UI เดิม

ผลด้านล่างเป็นบันทึกย้อนหลัง ไม่มีวันที่ระบุ และไม่ได้ยืนยันผลของโค้ดปัจจุบัน

No component/browser UI framework is installed. The existing narrow Node source-contract file and the new branding-logic tests use built-in Node tests and the already-installed TypeScript transpiler (not type checking).

| Check / command | Result |
| --- | --- |
| Inspect package.json, AGENTS.md, app sources, local Next.js routing/client guides | PASS — source inspection |
| `npx --yes shadcn@latest add button card badge input textarea select tabs dialog alert-dialog dropdown-menu sheet tooltip separator skeleton table label --yes` | PASS — 16 primitive files generated |
| `npm install class-variance-authority lucide-react tw-animate-css` | PASS — required primitive dependencies installed |
| `npx --yes prettier@3.6.2 --write app src scripts/factory-ui.contract.test.mjs components.json` | PASS — source formatting only; no tests/build/typecheck |
| `git diff --check` | PASS — no whitespace errors (Git reports LF/CRLF notices) |
| `rg -n '\\bany\\b\|fetch\\(\|process\\.env\|https?://' app src -g '*.ts' -g '*.tsx'` | PASS — no matches in application source |
| Component/browser UI tests | NOT RUN - no existing scoped UI test runner available |
| `node --test scripts/factory-ui.contract.test.mjs scripts/factory-branding.unit.test.mjs` | PASS — focused source/branding checks; sandbox spawn was blocked (EPERM), then rerun with approval |
| Build / lint / typecheck / E2E / coverage | NOT RUN — not authorized |
| Desktop/tablet/mobile visual inspection | NOT RUN — responsive classes implemented, browser appearance not verified |

The source contract file checks shell links/Sheet, Production Order columns and section order, semantic badge tones, table overflow and shared dialog structure. It does not prove runtime rendering, keyboard operation, or interaction correctness.

Dependency installation reported **5 high-severity audit findings** in the installed dependency tree. They were not investigated or auto-fixed in this UI phase; do not treat this template as production-ready.
