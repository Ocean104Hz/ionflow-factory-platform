# Part 4 — ผลตรวจและเงื่อนไขก่อนเปิดใช้งาน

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
