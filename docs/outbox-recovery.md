# Part 1 — การส่ง Event ค้างและการกู้คืน

**27 ธันวาคม 2026** คงลำดับคิวต่อคำสั่งผลิต แยก aggregate_version ของใบส่งสินค้าและใบแจ้งหนี้ ตรวจ parent และโรงงานก่อนส่ง ดู [Part 2 และข้อจำกัด](multi-tenant-runtime.md) ผลก่อนหน้านี้เก็บไว้เป็นประวัติ

ผล ณ 26 ธันวาคม 2026 ใช้งานในเครื่องทดสอบเท่านั้น สถานะรวมอยู่ใน [STATUS](STATUS.md) และ [เกณฑ์การเปิดใช้](ROADMAP.md)

## การส่งตามรอบ

- คง `FACTORY_SERVICES_ENABLED=false` และ `FACTORY_PROVISIONING_ENABLED=false` ฝั่ง Hub ใช้ `src/server/platform-factories/outbox-worker.ts` กับ `scripts/recover-platform-outbox.ts` ตาม `ionflow-sales-hub/docs/platform-outbox.md` รออนุมัติการตั้งค่า Cloud ใน Part 3 และตรวจความพร้อมก่อนเปิด
- ใน environment ที่อนุญาต ให้ Job เรียกหนึ่งรอบต่อนาทีด้วย task เดียว เปิดสิทธิ์ Scheduler เฉพาะการเรียก Job วางงบเวลาตามจำนวน connection และเวลาขอ token ตรวจการเลือก environment และ config ของ Hub ทั้ง dispatch และ receipt โดยทดสอบปิด flag ก่อน คำสั่งจริงใน Job คือ `node node_modules/jiti/lib/jiti-cli.mjs scripts/recover-platform-outbox.ts` จากราก Hub ซึ่งต้องมี source, generated Prisma client, jiti และ dependencies ตาม lockfile
- อ่านเฉพาะการเชื่อมต่อที่ active และอนุมัติแล้ว ครั้งละ 40 รายการ ส่งพร้อมกันได้ 4 โรงงาน ใช้ปลายทางและ audience ที่กำหนด ตัด legacy ออก ตรวจบัญชี hf ตาม UUID แล้ว POST ไปที่ `/api/internal/hub/v1/factories/<uuid>/outbox:deliver` โดยไม่ตาม redirect กำหนด timeout 55 วินาที แยกข้อผิดพลาดต่อโรงงาน ดู disabled, visited, delivered, failedFactories และ exit code ในผลของ Job หากบางโรงงานล้มเหลวให้ตรวจ UUID เหล่านั้นก่อนรอบใหม่
- [ทางรับ](../src/server/factory-runtime/hub-inbound.ts) ตรวจ OIDC และ ACTIVE จากทะเบียน [ตัวส่ง](../src/server/sales-hub/outbox.ts) ตรวจ schema, คำสั่ง, route, รหัสโรงงาน, ลำดับและ Event ID ใช้บัญชี fh ของโรงงาน ส่ง envelope เดิมไป events โดยใช้ event_id เป็น Idempotency-Key ทุกครั้ง การส่งหลัง dispatch และหลังบันทึกสถานะยังทำงานตามเดิม Foliar คง trigger และ flag เดิม

## การรับช่วงและลำดับ

1. เมื่อ transaction เอกสาร commit แล้ว คิวอยู่ใน hub_events ของโรงงาน เริ่มรับงานใหม่ได้ใน 30 วินาทีแรกของแต่ละรอบ สูงสุด 20 รายการต่อคำขอ เลือกเฉพาะงานถึงเวลาและรายการก่อนหน้าที่ส่งสำเร็จแล้ว ใช้ FOR UPDATE SKIP LOCKED และ lease 60 วินาที ปล่อย transaction ก่อนส่ง HTTP
2. ยืนยันเฉพาะ APPLIED หรือ IDEMPOTENT_REPLAY ที่ตรง Event และเลขอ้างอิง Hub ตรวจ lease_token, ตัวนับครั้ง, SENDING และเวลาจากฐานก่อนบันทึกผล เมื่อหมดเวลา Worker ใหม่รับช่วงด้วย lease ใหม่ การส่งซ้ำทางเครือข่ายเป็นไปได้ หากคำตอบสูญหาย Hub ตรวจ Event ID, hash และลำดับก่อนเปลี่ยนสถานะ
3. เมื่อเครือข่ายล้มเหลว คำตอบสำเร็จยืนยันไม่ได้ หรือพบ HTTP 408, 429, 5xx, ลำดับขาด หรือยังไม่มี receipt ให้ลองใหม่ เว้นระยะ `min(3600, 5 × 2^attempts)` วินาที เริ่มที่ 10, 20, 40 วินาที เวลาส่งจริงขึ้นกับรอบ Job เมื่อครบ 10 ครั้งรวมถึง lease สุดท้ายหมดอายุ ให้หยุดที่ FAILED เช่นเดียวกับข้อมูลผิดขอบเขต เหตุการณ์เก่า หรือข้อขัดแย้งถาวร ห้ามข้ามเหตุการณ์ที่ล้มเหลว
4. [Audit](../src/server/sales-hub/outbox-audit.ts) ใช้สิทธิ์ INSERT และ SELECT เดิมใน hub_commands เขียนพร้อมผลของคิว ค้นตาม `acknowledgement->>'kind'='outbox-audit'` และ `acknowledgement->>'eventId'` ใน schema ที่ตรวจสิทธิ์แล้ว เรียงตาม at ตรวจ CLAIMED, DEFERRED, RECOVERED, FAILED, STALE, REQUEUED, DELIVERED พร้อม attempt, reason, HTTP status และ UID ผู้สั่งส่งซ้ำตามกรณี ไม่มี payload, token หรือ secret ตรวจการเติบโตของตารางและเวลา query ก่อนเปิดจริง

## ตรวจงานค้างและสั่งส่งซ้ำ

- [API](../app/api/factories/%5BfactoryId%5D/outbox/route.ts) และ [การตรวจสิทธิ์](../src/server/sales-hub/outbox-recovery.ts) ใช้ Firebase session ที่ผูกโรงงาน สมาชิก active และสิทธิ์แก้คำสั่งผลิตของ factory_admin ที่ยังมี production_orders ผู้ดูอย่างเดียวใช้ไม่ได้
- `GET /api/factories/<uuid>/outbox` แสดงงานที่ยังไม่สำเร็จ 50 รายการต่อหน้า ใช้ next เป็น after กรอง orderId และ state ได้ ตรวจ recordedAt, availableAt, leaseUntil, attempts, lastStatus และ blockedBy หากจำนวน FAILED สูงขึ้น คิวเกินกำหนดหลายรอบ หรือ lease หมดอายุแล้วไม่มีการรับช่วง ให้ตรวจ Job, flag, การอนุมัติ, service identity, สถานะโรงงาน และลำดับใน Hub ก่อน
- ใน[รายละเอียดคำสั่งผลิต](../src/features/production-orders/factory-hub-orders.tsx) เลือก **ตรวจสอบก่อนส่งซ้ำ** แล้ว **ยืนยันส่งซ้ำ** เมื่อแก้สาเหตุแล้ว POST ที่ URL เดิมโดยไม่มี query รับ JSON เฉพาะ eventId และ version ของ FAILED ล่าสุด ใช้ trusted Origin, CSRF และ Idempotency-Key แบบ UUID สำหรับคำขอของผู้ดูแล หากขาดการตอบกลับให้ใช้คีย์เดิมกับข้อมูลเดิม ระบบตรวจ UID และประวัติคำขอใน transaction เดียวกับการคืนคิว
- HTTP 202 หมายถึงรับคำขอเข้าคิวหรือเคยรับแล้ว ตรวจผลรอบถัดไปด้วยการรีเฟรช เมื่อได้ 409 ให้อ่านสถานะใหม่ ห้ามเขียนทับผล Hub หรือลบ Event หากต้องย้อนการเปิดใช้ให้หยุด Scheduler ก่อน คงคิวและประวัติทั้งหมด แล้วตรวจรายการที่ยังมี lease ก่อนเปลี่ยน revision

## หลักฐานและคำสั่งที่ใช้

PASS บน PostgreSQL 18 ชั่วคราว 4/4 ตาม Node runner ซึ่งนับ parent และ subtest แยกกัน ทดสอบ [คิวสองโรงงาน](../scripts/fixtures/outbox-recovery.mjs) ผ่าน [fixture บริการ](../scripts/fixtures/factory-services.mjs) ครอบคลุมการตอบรับหาย สอง worker, backoff, ACK ผิด, หมด lease, stale, สิทธิ์อ่านอย่างเดียวและข้ามโรงงาน, rollback เมื่อเขียน audit ไม่ได้, retry ซ้ำ และลำดับ รวม [Foliar เดิม](../scripts/legacy-outbox.postgres.test.mjs) และ [ข้อกำหนด migration Hub](../scripts/factory-hub-contract.postgres.test.mjs) บน schema ทดสอบย่อ รอบแรกของ Foliar ขาด USAGE จึงเติมสิทธิ์เดิมตาม 0001 เฉพาะ fixture และทดสอบซ้ำผ่าน ไม่ได้รัน 0001 บนระบบจริง

PASS [ขอบเขต API](../scripts/factory-login-boundary.unit.test.mjs) 2/2 และ [UI contract](../scripts/factory-ui.contract.test.mjs) 2/2 ใช้ตัวจำลองและตรวจ source ตามลำดับ PASS Hub scripts/platform-outbox.unit.test.ts 3/3 รวม Job ปิด, การแยกโรงงาน, replay, stale และ gap ร่วมกับ factory-events 10/10 และ platform-factories 4/4 คำสั่ง CLI ปิดรายงาน disabled=true, visited=0 และ delivered=0 ตรวจ TypeScript และ ESLint เฉพาะไฟล์ที่ระบุผ่านทั้งสอง repository

ใช้ PowerShell จากราก Factory แต่ละบรรทัดเริ่มจากรากเดิม

```powershell
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-skip-pattern='unauthorized, incomplete|parallel workers execute|expired attempts, repeated|resume only the incomplete|lost claim and database|transient retries stop|wrong factory evidence|lost access commit|invalid identity or secret|resume rejects revoked|completion rechecks credential|runtime enforces tenant|session routes the same UID|completion acknowledgement loss' scripts/provisioning-worker.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs scripts/legacy-outbox.postgres.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern='^outbox GET|^scoped order POST' scripts/factory-login-boundary.unit.test.mjs
node --test --test-isolation=none --test-name-pattern='^scoped production orders|^outbox retry' scripts/factory-ui.contract.test.mjs
node node_modules/eslint/bin/eslint.js src/server/sales-hub/outbox.ts src/server/sales-hub/outbox-recovery.ts src/server/sales-hub/outbox-audit.ts 'app/api/factories/[factoryId]/outbox/route.ts' src/features/production-orders/factory-hub-orders.tsx scripts/fixtures/outbox-recovery.mjs scripts/legacy-outbox.postgres.test.mjs scripts/fixtures/factory-services.mjs scripts/factory-login-boundary.unit.test.mjs scripts/factory-ui.contract.test.mjs
node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' src/server/sales-hub/outbox.ts src/server/sales-hub/outbox-recovery.ts src/server/sales-hub/outbox-audit.ts 'app/api/factories/[factoryId]/outbox/route.ts' src/features/production-orders/factory-hub-orders.tsx
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-outbox.unit.test.ts
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/factory-events.unit.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-factories.unit.test.ts
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; $env:FACTORY_SERVICES_ENABLED='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/recover-platform-outbox.ts
Set-Location ../ionflow-sales-hub; node node_modules/eslint/bin/eslint.js src/server/platform-factories/outbox-worker.ts scripts/recover-platform-outbox.ts scripts/platform-outbox.unit.test.ts
Set-Location ../ionflow-sales-hub; node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' src/server/platform-factories/outbox-worker.ts scripts/recover-platform-outbox.ts scripts/platform-outbox.unit.test.ts
git diff --check -- AGENTS.md docs/ROADMAP.md docs/STATUS.md handoffs/CURRENT.md CHANGELOG.md docs/factory-services.md docs/factory-order-status.md src/server/sales-hub/outbox.ts src/features/production-orders/factory-hub-orders.tsx scripts/fixtures/factory-services.mjs scripts/factory-login-boundary.unit.test.mjs scripts/factory-ui.contract.test.mjs
git -C ../ionflow-sales-hub diff --check -- docs/platform-outbox.md src/server/platform-factories/outbox-worker.ts scripts/recover-platform-outbox.ts scripts/platform-outbox.unit.test.ts
```

**NOT RUN** ไม่มีการตรวจเบราว์เซอร์จริง การจำลอง Firebase, Secret Manager, GCS, OIDC, การส่ง HTTP และ Prisma ไม่ยืนยันบริการจริง ยังไม่ได้ทดสอบ concurrent replay กับ Hub schema เต็มหรือ Production Build ต้องยืนยันปริมาณงาน เวลา Job การแยกสองโรงงาน และ Foliar กับบริการจริงใน environment ที่อนุญาต

**Migration และ deployment** ไม่มี migration ใหม่ ใช้ template 0006 เดิมและ [ข้อกำหนด Hub](factory-order-status.md) การตรวจประวัติและใช้ migration บนฐานจริงยัง BLOCKED ตาม [STATUS](STATUS.md) ไม่มีการ deploy, ตั้ง Scheduler, เปลี่ยน IAM หรือ Secret
