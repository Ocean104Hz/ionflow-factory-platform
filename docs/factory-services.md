# พื้นที่จัดเก็บและ Sales Hub สำหรับโรงงานใหม่

**หลัง [0009](../migrations/platform/0009_independent_hub_activation.up.sql)** การเปิดโรงงานไม่ต้องมี Hub โรงงานใหม่เริ่มด้วย `hub_status=DISCONNECTED` บนงานเดิม ส่วน [ขั้นตอนเปิดโรงงาน](provisioning-job-recovery.md) ยังคงตรวจฐาน สิทธิ์ และ Storage ครบ

เฉพาะเมื่อ CONNECTED และเปิดบริการที่ได้รับอนุมัติแล้วจึงใช้ production_orders, products ของ Hub, invoices, delivery_orders, callback ธุรกิจ, ไฟล์หลักฐานผ่าน Hub และ outbox ได้ ตรวจสมาชิกและสิทธิ์ทุกครั้งที่อ่านหรือเขียนจาก session ส่วนคำสั่งผลิต V1, Dashboard, ข้อมูลหลัก และคลังใช้ตามสิทธิ์ในโรงงาน ขั้นตอนนี้ไม่เปลี่ยนเส้นทาง Foliar เดิม

**27 ธันวาคม 2026** ไฟล์แนบรับของและตัวอย่างใช้สิทธิ์เฉพาะ object ผูกกับ job และเอกสาร ใบส่งสินค้าและใบแจ้งหนี้ใช้ Hub V2 เมื่อผ่าน gate ดู [Part 2 และข้อจำกัด](multi-tenant-runtime.md) ผลก่อนหน้านี้เก็บไว้เป็นประวัติ

ทดสอบเฉพาะในเครื่อง 26 ธันวาคม 2026 ดู [สถานะระบบ](STATUS.md) และ [สิทธิ์ผู้ดูแล](factory-runtime-access.md) ก่อนใช้งาน

## การจัดเก็บไฟล์

[storage.ts](../src/server/factory-runtime/storage.ts) ใช้ bucket ส่วนตัวที่เตรียมไว้สำหรับแพลตฟอร์ม ตรวจ `FACTORY_PRIVATE_BUCKET`, `FACTORY_STORAGE_PROJECT_NUMBER`, uniform bucket-level access และ public access prevention แบบ enforced ทุกครั้ง ควรแยก bucket ตาม environment และห้ามให้ผู้ใช้ปลายทางเข้าถึงโดยตรง

- Worker สร้าง `factories/<factoryId>/.platform/owner.json` เก็บ UUID และคีย์ `jobId:CONFIGURING_STORAGE` ใช้ [ifGenerationMatch=0](https://cloud.google.com/storage/docs/json_api/v1/objects/insert) แล้วอ่านกลับ หากมีไฟล์อยู่แล้วต้องตรงทั้งโรงงานและงานเดิม ความผิดพลาดไม่ทำให้ลบหรือเขียนทับข้อมูล
- [GET และ PUT](../app/api/factories/%5BfactoryId%5D/files/%5BobjectId%5D/route.ts) ที่ `/api/factories/{factoryId}/files/{objectId}` ใช้ Firebase Bearer และตรวจ registry, config, ผู้ดูแล และ marker ทุกครั้ง UUID ต้องเป็นตัวพิมพ์เล็ก ผู้ใช้ส่งชื่อ bucket หรือ path เองไม่ได้
- PUT รับ `application/octet-stream` ขนาด 1 ไบต์ถึง 8 MiB สร้างที่ `factories/<factoryId>/files/<objectId>` ได้ครั้งเดียว คืน 201 หรือ 409 หากซ้ำ GET ส่งไฟล์เป็น attachment แบบ no-store ไม่มี URL สาธารณะ ไม่มี API ลบหรือ list
- ตัดสิทธิ์จาก ADC ด้วย [Credential Access Boundaries](https://cloud.google.com/iam/docs/downscoping-short-lived-credentials) เฉพาะ object เดียวและแยกสิทธิ์สร้างกับอ่าน บัญชีต้นทางยังต้องได้รับการตรวจ IAM รวมสิทธิ์สืบทอด การแยกนี้อาศัยเซิร์ฟเวอร์ที่เชื่อถือได้ ยังไม่พิสูจน์การแยกกรณีบัญชีต้นทางรั่วไหล
- ไฟล์แนบเดิมของ Foliar ใช้เส้นทางเดิม การย้ายไฟล์ของโมดูลธุรกิจและการกำหนด retention ต้องตรวจแยก

## การอนุมัติและการกู้คืน

[provisioning-worker.ts](../src/server/platform-admin/provisioning/provisioning-worker.ts) ใช้ [factory-services.ts](../src/server/platform-admin/provisioning/factory-services.ts) เป็นค่าเริ่มต้น คงการตรวจฐานและ [ตรวจ lease กับ UID](../src/server/platform-admin/provisioning/runtime-access.ts) คร่อมการตั้งค่าบริการ การหยุดหลังเขียนภายนอกจะไม่ย้อนข้อมูลที่ปลายทาง

1. หลังโรงงาน ACTIVE ผู้ดูแลระบุ `--connect-hub <factoryUuid> <jobUuid>` ผ่าน [Job เดิม](../scripts/run-provisioning.mjs) ใช้ [hub-client.ts](../src/server/factory-runtime/hub-client.ts) ส่ง bind ไปยัง `/api/internal/v1/platform-factories/{factoryId}/bind` ด้วยคีย์ `jobId:CONFIGURING_SALES_HUB` และเลข attempt แยกจากคีย์ Hub ใช้ [Google ID token](https://cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/generateIdToken) อีกทิศตรวจกลับที่ `/api/internal/hub/v1/factories/{factoryId}/probe` ต้องตรง UUID, ชื่อ, รหัส, งานและรอบเดิมที่จบแล้ว ค่า `running=true` และ `step=CONFIGURING_SALES_HUB` ใน probe หมายถึงการเชื่อมต่อที่ยืนยันรหัสบัญชีทั้งสองและยังถือ lease อยู่เท่านั้น
2. Hub สร้าง Factory และ FactoryConnection ที่ปิดไว้พร้อม audit ใน transaction เดียว ใช้ UUID โรงงานเดียวกันและ connection ID เท่ากับ job ID เวลามาตรฐาน Asia/Bangkok ตามสัญญา v5 ห้ามยึดรหัสเดิมหรือแก้ mapping เมื่อ retry
3. เมื่อ Hub ตอบ 202 บันทึก `WAITING_APPROVAL` แยกจากงานเดิม คง ACTIVE และ COMPLETED ผู้ดูแล Hub ต้องตรวจทั้ง Factory และ Connection รวมถึงสถานะ CONFIG_VALID วันตรวจและผู้อนุมัติ
4. หลังอนุมัติ เรียกคำสั่งเดิมซ้ำโดยใช้ UUID ทั้งสองค่าเดิม [connectFactoryHub](../src/server/platform-admin/provisioning/factory-services.ts) ตรวจ bind และ verify รวมทั้งรหัสบัญชีบริการก่อนเผยแพร่ CONNECTED ตรวจ claim ใหม่เมื่อ retry และปฏิเสธผลจาก lease เก่า หากขาดการตอบกลับหลัง commit ให้ตรวจสถานะแล้วใช้คำสั่งเดิมโดยไม่เปิดคิวสร้างโรงงานซ้ำ
5. ความล้มเหลวระหว่างเชื่อมต่อบันทึก FAILED หรือรอ lease หมดอายุหากธุรกรรมไม่ยืนยัน ข้อมูลเดิมยังอยู่ ห้ามเปลี่ยน mapping หรือบังคับสถานะเอง

## ข้อตกลงระหว่างสอง repository

ทั้งสองฝั่งกำหนด `FACTORY_PLATFORM_ORIGIN` และ `FACTORY_SALES_HUB_ORIGIN` เป็น HTTPS origin ที่เชื่อถือได้แยกตาม environment ค่า Hub ต้องตรง HUB_APP_ORIGIN และ origin โรงงานต้องอยู่ใน allowlist ของ Hub เปิดใช้ได้หลังตรวจระบบ dispatch และ event receipt เท่านั้น คง `FACTORY_SERVICES_ENABLED=false` ทั้งสองฝั่งและ `FACTORY_PROVISIONING_ENABLED=false` ฝั่ง Worker จนผ่านการตรวจ

[service-identity.ts](../src/server/factory-runtime/service-identity.ts) แปลง UUID เต็มเป็นฐาน 36 ความยาว 25 ตัวอักษรโดยเติมศูนย์ด้านหน้า บัญชี `hf-<id>` อยู่ใน `FACTORY_HUB_CALLER_PROJECT` ใช้ส่งจาก Hub ไปโรงงาน บัญชี `fh-<id>` อยู่ใน `FACTORY_EVENT_CALLER_PROJECT` ใช้ส่งกลับ [Worker Part 3](cloud-automation.md) สร้างทั้งสองบัญชีเมื่อยังไม่มี ตรวจเจ้าของและ uniqueId ก่อนเปิดใช้งาน ต้องวางแผนสิทธิ์แยกทิศทางล่วงหน้า ตรวจสิทธิ์ generateIdToken เฉพาะบัญชีปลายทางที่จำเป็น แยกจากบัญชีเดิมและจากฐานข้อมูล ตรวจ issuer, audience, expiry, subject ที่ไม่ว่างและอีเมลยืนยัน ห้ามใช้บัญชีร่วมระหว่าง environment

- ฝั่ง Factory ใช้ [hub-inbound.ts](../src/server/factory-runtime/hub-inbound.ts), [contract.ts](../src/server/sales-hub/contract.ts) และ [repository.ts](../src/server/sales-hub/repository.ts) รับ products:upsert และ factory-orders:upsert v5 ตาม UUID ผ่าน connection ของโรงงานนั้น ตรวจ product sourceFactoryId และรหัสจาก registry ภายใน transaction
- [outbox.ts](../src/server/sales-hub/outbox.ts) อ่าน event ตามลำดับ ส่ง FACTORY_ORDER_RECEIVED, DRIVER_INFORMATION_UPDATED และ [สถานะคำสั่งผลิต](factory-order-status.md) ไปยัง events พร้อม event ID คงเดิม Hub เรียก outbox:deliver หลัง dispatch commit มี [Worker ตามรอบและการกู้คืน](outbox-recovery.md) สำหรับกรณีเครือข่ายขาดหรือไม่มี dispatch ใหม่ ยังไม่ตั้งรอบจริง
- ฝั่ง `ionflow-sales-hub` แก้ `src/server/platform-factories/{identity,routing,handler}.ts`, `app/api/internal/v1/platform-factories/[factoryId]/[action]/route.ts`, `src/server/dispatch/{dispatches,product-sync}.ts` และ `src/server/factory-events/{validation,receipts,business-events}.ts` ตรวจ connection ของ environment และเจ้าของคำสั่งก่อนคืนผล replay
- ยังไม่เปิด stock plan หรือ Event อื่นนอกสัญญา ห้ามสวมรหัสเดิมเพื่อส่งข้อมูล

## Migration และหลักฐาน

BLOCKED บน production ต้องยืนยัน bootstrap, instance, role, migration history, backup และการกู้คืน ตรวจคิวให้ว่างและหยุด Worker ก่อนใช้ 0006 หลัง 0003–0005 ที่ `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน `production` schema `platform_admin` ไม่ใช้ 0001 หรือ 0002 ซ้ำ ตรวจ EXECUTE ผ่าน [job-identity.ts](../src/server/platform-admin/provisioning/job-identity.ts)

แยกใช้ `ionflow-sales-hub/prisma/migrations/20261226170000_platform_factory_events/migration.sql` กับ schema `ionflow_sales_hub` ตามด้วย [migration สำหรับสถานะคำสั่ง](factory-order-status.md) หลังยืนยันเป้าหมาย Hub จริง ตรวจสอง CHECK เดิมและประเมินเวลาล็อกตาราง event เนื่องจากมีการตรวจแถวเดิม หากเกิดปัญหาก่อน commit ให้ rollback หลัง commit ให้คง flag ปิด ตรวจ constraint, audit และข้อมูลก่อนเตรียม migration แก้ต่อ

PASS 36/36 ใน Factory โดยใช้ PostgreSQL 18.6 พอร์ตสุ่ม ครอบคลุมการกู้คืน คำสั่งซ้ำ การรออนุมัติ และการเข้าถึงต่างโรงงาน [ชุดทดสอบบริการ](../scripts/fixtures/factory-services.mjs) จำลอง Google, Firebase, HTTP และ [ทดสอบ SQL Hub](../scripts/factory-hub-contract.postgres.test.mjs) กับตารางจำลองเฉพาะส่วน ชุด Hub ผ่าน 23/23 ใช้ Prisma จำลองในการทดสอบ handler ผ่าน TypeScript และ ESLint เฉพาะส่วนทั้งสอง repository ยังไม่ทดสอบระบบคลาวด์จริงหรือฐาน Hub เต็มรูปแบบ ไม่มีการเปลี่ยน IAM หรือ deploy

คำสั่งฝั่ง Factory

```powershell
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=2 scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/factory-template.unit.test.mjs scripts/job-database.unit.test.mjs scripts/provisioning-worker.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target es2017 --lib esnext,dom --module esnext --moduleResolution bundler --allowImportingTsExtensions --types node src/server/platform-admin/provisioning/provisioning-worker.ts src/server/platform-admin/factory-service.ts 'app/api/factories/[factoryId]/me/route.ts' 'app/api/internal/hub/v1/factories/[factoryId]/[action]/route.ts' 'app/api/factories/[factoryId]/files/[objectId]/route.ts'
node node_modules/eslint/bin/eslint.js src/server/factory-runtime src/server/platform-admin/provisioning/runtime-access.ts src/server/platform-admin/provisioning/provisioning-worker.ts src/server/platform-admin/provisioning/provisioning-completion.ts src/server/platform-admin/provisioning/database-gateway.ts src/server/platform-admin/provisioning/job-identity.ts scripts/fixtures/job-identities.mjs scripts/provisioning-worker.postgres.test.mjs 'app/api/factories/[factoryId]/me/route.ts' src/server/platform-admin/provisioning/factory-services.ts 'app/api/internal/hub/v1/factories/[factoryId]/[action]/route.ts' 'app/api/factories/[factoryId]/files/[objectId]/route.ts' scripts/fixtures/factory-services.mjs src/server/sales-hub/outbox.ts src/server/sales-hub/errors.ts src/server/sales-hub/contract.ts src/server/sales-hub/repository.ts 'app/api/factories/[factoryId]/me/route.ts' scripts/factory-hub-contract.postgres.test.mjs scripts/fixtures/factory-postgres.mjs
```

คำสั่งฝั่ง Sales Hub

```powershell
node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-factories.unit.test.ts
node node_modules/jiti/lib/jiti-cli.mjs scripts/factory-events.unit.test.ts; if($LASTEXITCODE){exit $LASTEXITCODE}; node node_modules/jiti/lib/jiti-cli.mjs scripts/product-sync.unit.test.ts; if($LASTEXITCODE){exit $LASTEXITCODE}; node node_modules/jiti/lib/jiti-cli.mjs scripts/dispatch.unit.test.ts
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target es2017 --lib esnext,dom --module esnext --moduleResolution bundler --esModuleInterop --types node src/server/platform-factories/handler.ts src/server/dispatch/dispatches.ts scripts/platform-factories.unit.test.ts
node node_modules/eslint/bin/eslint.js src/server/platform-factories scripts/platform-factories.unit.test.ts 'app/api/internal/v1/platform-factories/[factoryId]/[action]/route.ts' src/server/dispatch/dispatches.ts src/server/dispatch/product-sync.ts src/server/factory-events/business-events.ts src/server/factory-events/validation.ts src/server/factory-events/receipts.ts
```
