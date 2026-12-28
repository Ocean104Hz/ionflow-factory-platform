# คำสั่งผลิตจาก Sales Hub รายโรงงาน

**27 ธันวาคม 2026** การจบงานผ่านใบส่งสินค้าของโรงงานใหม่ต้องใช้ Hub migration 20261226190000 หลัง 170000 และ 180000 ก่อนรับ event จริง ดู [Part 2 และข้อจำกัด](multi-tenant-runtime.md) ผลก่อนหน้านี้เก็บไว้เป็นประวัติ

26 ธันวาคม 2026 ตรวจในเครื่องเท่านั้น ดู [สถานะและข้อจำกัด](STATUS.md) และ [การเข้าโรงงาน](factory-runtime-routing.md)

## เส้นทางใช้งานและสิทธิ์

- เข้า `/factories/<uuid>/production-orders` จาก[เมนูโรงงาน](../app/factories/%5BfactoryId%5D/workspace.tsx), [Dashboard](../src/features/dashboard/dashboard.tsx), [กราฟ](../src/features/dashboard/factory-daily-overview-chart.tsx) หรือ [คิวคำสั่ง Hub](../src/features/dashboard/work-queue-cards.tsx) ลิงก์ใช้ UUID ของ session ที่ตรวจแล้ว โมดูลที่ยังไม่ย้ายยังคงปิดลิงก์ในโรงงานใหม่
- [หน้า Dashboard](../app/factories/%5BfactoryId%5D/dashboard/page.tsx) และ [หน้าคำสั่ง](../app/factories/%5BfactoryId%5D/production-orders/page.tsx) ใช้หน้าครอบร่วม ตรวจสิทธิ์บนเซิร์ฟเวอร์ แยกจาก provider ของโรงงานเดิม [รายการและรายละเอียด](../src/features/production-orders/factory-hub-orders.tsx) ค้นหา กรอง แบ่งหน้า และดูสินค้า สถานะ ประวัติและผลการส่ง เลือกสถานะแล้วกดยืนยัน รีเฟรชเพื่อตรวจผลล่าสุด
- [GET และ POST](../app/api/sales-hub/orders/route.ts) ที่ `/api/sales-hub/orders?factoryId=<uuid>` รับ UUID ตรงกับ session เพียงค่าเดียว ตรวจ Firebase พร้อมการเพิกถอน สถานะ ACTIVE ข้อมูลเชื่อมต่อ บัญชีและอีเมลจริงทุกคำขอ [GET](../src/server/factory-runtime/read.ts) ต้องมีโมดูล `production_orders` ที่เปิดใช้งาน อ่านเฉพาะฐานที่ผูกกับโรงงานและตรวจรหัสในคำสั่งจาก Hub
- เลือกจำกัด [POST](../src/server/factory-runtime/routing.ts) ไว้ที่บทบาทระบบ `factory_admin` ที่ยังเปิดและได้โมดูลนี้โดยตรง ไม่ให้สิทธิ์เขียนจากสิทธิ์อ่านหรือ Super Admin เบราว์เซอร์กำหนดผู้กระทำไม่ได้ ต้องผ่าน Origin และ CSRF ส่ง JSON ขนาดไม่เกิน 8192 ไบต์ เฉพาะ `id`, `expectedVersion`, `status` และ `reason` พร้อม `Idempotency-Key` เป็น UUID ตัวพิมพ์เล็ก คง `FACTORY_SERVICES_ENABLED=false` จนพร้อมทั้งสองฝั่ง ในระหว่างนี้หน้าคำสั่งโรงงานใหม่ใช้ได้เฉพาะส่วนอ่านเมื่อมี session ที่พร้อม
- [กฎสถานะ](../src/server/sales-hub/production.ts) ก่อนอนุมัติเปลี่ยนความพร้อมวัตถุดิบได้ ต้องพร้อมก่อนอนุมัติและอนุมัติก่อนเริ่มผลิต วัตถุดิบไม่พร้อมและการปฏิเสธต้องใส่เหตุผล จำกัด 500 ตัวอักษรตามสัญญา Hub ไม่อนุญาตคำสั่งยกเลิก ปฏิเสธไปแล้ว หรือเริ่มผลิตแล้ว เส้นทางโรงงานเดิมใช้ session เดิมและคงกฎของระบบเดิม

## การส่งซ้ำและการกู้คืน

1. ใช้ transaction เดียวใน schema โรงงาน ล็อกด้วยคีย์เดียวกับขาเข้าจาก Hub ตรวจสิทธิ์หลังได้ล็อก และล็อกแถวคำสั่งก่อนตรวจเวอร์ชันและสถานะ [repository.ts](../src/server/sales-hub/repository.ts) บันทึกสถานะ ลำดับ Event และ `hub_events` ร่วมกับหลักฐานการรับใน `hub_commands` เดิม ใช้ค่า hash แยกประเภทคำสั่งและโรงงาน ตรวจ UID และเนื้อหาคำขอซ้ำ หากบันทึกส่วนใดไม่ได้ให้ rollback ทั้งชุด
2. ถ้าผลบันทึกไม่แน่นอน ให้ลองคำขอเดิมด้วยคีย์เดิม ระบบคืน Event ID เดิมโดยไม่เปลี่ยนสถานะซ้ำ การใช้คีย์กับข้อมูลอื่นหรือส่งเวอร์ชันเก่าด้วยคีย์ใหม่คืน 409 ให้โหลดเอกสารใหม่ก่อนตัดสินใจ
3. เมื่อ commit แล้วตอบผลบันทึกในโรงงานและเรียก [outbox](../src/server/sales-hub/outbox.ts) หลังตอบ HTTP เฉพาะคำสั่งนั้น การส่งจริงอาจเกิดมากกว่าหนึ่งครั้งเมื่อคำตอบสูญหาย ใช้ Event ID เดิมเป็นคีย์ปลายทาง ตรวจคำตอบ APPLIED หรือ IDEMPOTENT_REPLAY พร้อม Event ID และเลขอ้างอิงคำสั่งของ Hub งานถัดไปของคำสั่งเดียวกันรอรายการก่อนหน้า DELIVERED เสมอ
4. การติดตามผลใช้ PENDING, DELIVERED และ FAILED หาก process หยุดหลัง commit หรือยังไม่ถึงเวลาลองใหม่ ให้บริการ Hub เรียก `outbox:deliver` ตาม [ข้อตกลงบริการ](factory-services.md) ด้วย OIDC เฉพาะโรงงาน มี[คำสั่งสำหรับ Job และการตรวจคิว](outbox-recovery.md) แล้ว รอตั้งรอบจริง การรีเฟรชหน้าเป็นการอ่านเท่านั้น เมื่อส่งไม่ผ่านถาวรหรือครบ 10 ครั้ง ให้ตรวจข้อมูลปลายทาง ลำดับ และหลักฐานก่อนยืนยันส่งซ้ำจากหน้ารายละเอียดด้วยสิทธิ์ผู้ดูแล ห้ามลบแถว สร้าง Event ใหม่ทับ หรือข้ามลำดับ

## ฝั่ง ionflow-sales-hub และ migration

- `src/server/factory-events/validation.ts` รองรับ MATERIAL_READY, MATERIAL_NOT_READY, FACTORY_ORDER_APPROVED, FACTORY_ORDER_REJECTED และ PRODUCTION_STARTED ผ่านตัวตรวจรูปแบบเดียวกับสัญญาเดิม โดยบังคับ source ของ platform และรหัสโรงงานที่ได้รับอนุมัติ `src/server/platform-factories/handler.ts` ตรวจชื่อ constraint ใหม่ในขั้นยืนยันความพร้อม การบันทึกใช้ตัวตรวจเจ้าของคำสั่ง เลขลำดับ และการรับซ้ำเดิม
- PREPARED `prisma/migrations/20261226180000_platform_order_status_events/migration.sql` ต่อจาก `20261226170000_platform_factory_events` เปลี่ยน CHECK `platform_event_scope` เป็น `platform_order_event_scope` ภายใน transaction เดียว ขยายเฉพาะ 5 ชนิดข้างต้น ไม่แก้แถวข้อมูลหรือเขียนทับ migration ก่อนหน้า ฝั่ง Factory ไม่มี migration เพิ่ม
- BLOCKED บน Cloud SQL เป้าหมายที่บันทึกไว้คือ `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน `production` schema `ionflow_sales_hub` ยังไม่ได้ยืนยันสิทธิ์และความพร้อมกู้คืน ต้องตรวจ instance, database, ผู้ใช้และเจ้าของ, migration history, CHECK เดิม, enum, ขนาดตาราง เวลาล็อกและแผนสำรองก่อนดำเนินการ การตรวจแถวเดิมอาจล็อกตาราง ใช้ lock timeout 5 วินาทีและ statement timeout 30 วินาที หยุดเมื่อสถานะผิดคาด หากยังไม่ commit ให้ rollback ถ้า commit แล้วให้คงบริการปิด ตรวจ constraint ที่ผ่าน validation และแก้ต่อด้วย migration ใหม่โดยคงประวัติเดิม

## หลักฐานที่ตรวจ

- PASS ฝั่ง Factory 24 รายการสำหรับ HTTP, Dashboard และตัวกรอง กับ 2 รายการสำหรับสัญญาหน้าเว็บ
- PASS 17 รายการบน PostgreSQL 18 ชั่วคราว รวม [ทดสอบสองโรงงาน](../scripts/fixtures/factory-services.mjs) สิทธิ์อ่านอย่างเดียว เปลี่ยนโรงงานใน URL ใช้ order ID อีกโรงงาน คำขอซ้ำพร้อมกัน บังคับ rollback หลังเขียน Event และจำลองคำตอบหาย ตรวจ payload ที่สร้างจริงด้วยตัวตรวจจาก checkout ของ Hub [การทดสอบ migration](../scripts/factory-hub-contract.postgres.test.mjs) ใช้ตารางจำลองเฉพาะส่วน
- PASS ฝั่ง Hub 10 + 4 รายการ รวม `scripts/platform-factories.unit.test.ts` ตรวจคำขอซ้ำ เนื้อหาขัดแย้ง คีย์ไม่ตรงและผิดโรงงาน ใช้ Prisma และบริการยืนยันตัวตนจำลอง
- PASS TypeScript และ ESLint เฉพาะไฟล์ด้านล่าง และ `git diff --check` ทั้งสอง repository
- NOT RUN เบราว์เซอร์จริง ฐาน Hub เต็มรูปแบบ Firebase, OIDC และ Cloud SQL จริง ชุดทดสอบทั้งโครงการ build และ deploy ไม่มีการเปลี่ยนค่า IAM หรือ secret

### คำสั่งจากโฟลเดอร์ Factory

แต่ละบรรทัดเริ่มจากโฟลเดอร์ Factory

```powershell
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-login-boundary.unit.test.mjs scripts/dashboard-analytics.unit.test.mjs scripts/production-purchasing-filter.unit.test.mjs
node --test --test-isolation=none --test-name-pattern="^Login submits|^scoped production orders" scripts/factory-ui.contract.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/provisioning-worker.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/factory-events.unit.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-factories.unit.test.ts
node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' 'app/factories/[factoryId]/workspace.tsx' 'app/factories/[factoryId]/dashboard/page.tsx' 'app/factories/[factoryId]/production-orders/page.tsx' app/api/sales-hub/orders/route.ts src/features/dashboard/dashboard.tsx src/features/dashboard/factory-daily-overview-chart.tsx src/features/dashboard/work-queue-cards.tsx src/features/production-orders/factory-hub-orders.tsx src/server/factory-runtime/read.ts src/server/factory-runtime/routing.ts src/server/sales-hub/production.ts src/server/sales-hub/repository.ts src/server/sales-hub/outbox.ts
node node_modules/eslint/bin/eslint.js 'app/factories/*/workspace.tsx' 'app/factories/*/dashboard/page.tsx' 'app/factories/*/production-orders/page.tsx' app/api/sales-hub/orders/route.ts src/features/dashboard/dashboard.tsx src/features/dashboard/factory-daily-overview-chart.tsx src/features/dashboard/work-queue-cards.tsx src/features/production-orders/factory-hub-orders.tsx src/server/factory-runtime/read.ts src/server/factory-runtime/routing.ts src/server/sales-hub/production.ts src/server/sales-hub/repository.ts src/server/sales-hub/outbox.ts scripts/factory-login-boundary.unit.test.mjs scripts/factory-ui.contract.test.mjs scripts/factory-hub-contract.postgres.test.mjs scripts/fixtures/factory-services.mjs
Set-Location ../ionflow-sales-hub; node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' src/server/factory-events/validation.ts src/server/platform-factories/handler.ts scripts/platform-factories.unit.test.ts
Set-Location ../ionflow-sales-hub; node node_modules/eslint/bin/eslint.js src/server/factory-events/validation.ts src/server/platform-factories/handler.ts scripts/platform-factories.unit.test.ts
git diff --check
git -C ../ionflow-sales-hub diff --check
```
