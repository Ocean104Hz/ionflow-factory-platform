# Part 2 — การใช้โมดูลร่วมกันโดยแยกโรงงาน

27 ธันวาคม 2026 • [สถานะ](STATUS.md) • [แผนหลัก](ROADMAP.md) • [การตรวจ Login](factory-runtime-routing.md)

## ผลตรวจ Inventory และขอบเขตที่เปิดให้โรงงานใหม่

ตรวจ route จริงใน app, API, สิทธิ์ใน app_modules, sidebar, caller, SQL, pool, รูปภาพและการเชื่อมต่อ Hub ก่อนแก้ เปรียบเทียบรายการใน [business-modules.ts](../src/lib/business-modules.ts) กับข้อมูลหลังสร้างโรงงานทดสอบบน PostgreSQL ทุกคู่ href และ module_key ตรงกัน 41 รายการ สิทธิ์แต่ละคนยังขึ้นกับบทบาทที่เปิดใช้ หน้าแสดงผลและ API มีคนละชั้นตรวจ การมีชื่อในตารางนี้ไม่ได้แปลว่าได้ทดสอบทุกปุ่มในเบราว์เซอร์แล้ว

| งาน | เส้นทางต่อท้าย `/factories/<uuid>/` | หลักฐานและขอบเขต |
| --- | --- | --- |
| Login / เลือกโรงงาน | `/login` และ dashboard | ใช้ช่องรหัสโรงงานเดิมและ Firebase UID ตาม session ตรวจ ACTIVE, job, config, email และ membership ทุก request |
| สิทธิ์และการตั้งค่า | settings, audit_log | เขียนสิทธิ์และข้อมูลหลักผ่านผู้ดูแลที่มี settings เท่านั้น แยกข้อมูลอ้างอิงของ Master กับสิทธิ์แก้ไข |
| ซื้อและรับของ | pr, purchase-orders, raw-material-receiving, material-receiving-inspection | รายการ สร้าง รายละเอียด แก้ไข PR และอ้างอิง PO ตรวจตามโมดูลและการอนุมัติเดิม รูปรับของผูกกับเอกสาร |
| การผลิต | bom, product-production-orders-v1, finished-goods-orders, production-reports, production-receipts-v1, fertilizer-powder-mixing, production-quality | ใช้ production-v1, เลขเอกสาร, สูตร, การผสมและ QC เดิม |
| เบิกและบรรจุ | material-requisitions, material-issues, packaging-report, packing-summary | ใช้รายการและธุรกรรมเดิม รวม pool ของใบเบิก |
| QC และตัวอย่าง | qc_raw_material, qc-organic-fertilizer, qc_product_weight_check, nc-reports, sample-submissions, sample-submission-log, lab_sample_receiving | ใช้ QC เดิมและรูปตามสิทธิ์เอกสาร |
| อินทรีย์และ WIP | wip-receiving-issuing, organic_raw_material_receiving, organic_extraction_temperature, organic_extraction_material_ledger, effervescent_material_ledger | ใช้บัญชีรับจ่ายและยอดอ้างอิงของฐานที่เลือก |
| คลังและการนำเข้า | stock_products, stock_products_bio, stock_raw_material_codes, stock_customer_materials, stock_remaining_materials_ff, stock_rm_ff, stock_wip_ff | อ่าน แก้ไข และนำเข้าผ่าน API เดิมของแต่ละโมดูล การส่งออกฝั่ง client ใช้ชุดข้อมูลในหน้าปัจจุบัน |
| Sales Hub | production-orders, products, delivery-orders, invoices | ใช้ [สิทธิ์คำสั่งผลิต](factory-order-status.md) และเอกสารที่ผูก parent กับโรงงานเดียวกัน ตรวจ scope และลำดับก่อนส่งผ่าน [outbox](outbox-recovery.md) |

**เหตุผลของจำนวนเมนู** ตรวจ [กฎงานคลัง](BUSINESS_RULES.md), [navigation](../src/lib/constants/navigation.ts), route จริง และ migration แล้ว 0001 มี 43 รายการ, 0003 ปิด V2 สองรายการ, 0013, 0015 และ 0030 เพิ่มสามรายการ เมื่อสร้างฐานใหม่ gateway กำหนดค่าเริ่มต้นโดยปิด inventory ตัวอย่างและงานซ่อมที่ยังใช้ข้อมูลจำลองสี่หน้า (repair-requests, maintenance-work, equipment, maintenance-reports) แล้วเพิ่มทะเบียนรหัสวัตถุดิบและวัสดุลูกค้าที่มี API จริงให้ factory_admin เท่านั้น รวม 41 รายการ การคลังใช้โมดูล stock จริง ไม่เปิดหน้าจำลองหรือสร้างโมดูลทดแทน การเปลี่ยนนี้มีผลเฉพาะฐานใหม่ ไม่มีการเขียนทับ seed หรือสิทธิ์ Foliar เดิม

[ผลตรวจฐานจริง Part 4](release-verification.md#foliar) ยืนยันทั้งสองเมนูคลังใน Foliar แล้ว ตัวเลข 43 นับ seed แรก ส่วน 46 รวม comment ทดสอบจาก export จริง 33 เส้นทาง ซ่อนซ่อมบำรุง 4 รายการ Sidebar แสดงสูงสุด 29 เมนูตามสิทธิ์ของผู้ใช้ ไม่ใช้จำนวนนี้แทน 41 โมดูลของโรงงานใหม่

## ขอบเขตการเข้าถึง

- `app/factories/[factoryId]/workspace.tsx` อ่านเมนูจาก schema ที่ตรวจแล้ว กรองตาม allowlist และสิทธิ์ก่อน render หน้า `[...path]/page.tsx` ผูก provider กับโรงงาน ผู้ใช้และเส้นทาง แยกจาก layout เดิม การเปลี่ยนโรงงานต้องเข้าสู่ระบบใหม่ แท็บเก่าส่ง UUID เดิมแล้วถูกปฏิเสธ
- `app/api/factories/[factoryId]/modules/[...path]/route.ts` ส่งต่อเฉพาะ handler ภายในที่กำหนดไว้ ตรวจ cookie ผูก UUID, Origin และ CSRF สำหรับการเขียน คงการตรวจของ handler และไม่ cache คำตอบ การยืนยันตัวตนและ dashboard ใช้สัญญาเดิม เส้นทางภายใน, provisioner และ login ไม่อยู่ในรายการ
- `src/server/factory-runtime/business.ts` ใช้ routing และ runtime เดิม ตรวจการเชื่อมต่อและ SCRAM ผ่าน membership.ts ใช้ AsyncLocalStorage เฉพาะ request ไม่เก็บรหัสผ่านหรือ pool ใน cache ส่วนกลาง ตั้ง SET LOCAL ROLE ในธุรกรรมจริง ปิด connection เมื่อจบงาน ตรวจ registry ซ้ำก่อน checkout ไม่ใช้ schema จาก client
- คง SQL แบบ qualified เดิมสำหรับ Foliar ตัวปรับ SQL ภายในรับเฉพาะ SQL ที่เขียนใน repository เหล่านี้ เปลี่ยนเฉพาะ qualifier และ literal ที่ใช้ตรวจ metadata ไม่แปลงค่าที่ bind รหัสผู้ใช้ ข้อมูลนำเข้า หรือ JSON ตัวปรับนี้ไม่ใช่ SQL parser ห้ามส่ง SQL จาก request เข้าไป ขอบเขตสิทธิ์จริงบังคับโดย role ของ PostgreSQL
- `src/server/factory-runtime/storage.ts` ตรวจ marker ตาม UUID และ job ใช้สิทธิ์ GCS อายุสั้นเฉพาะ object ใต้ `factories/<uuid>/documents/<kind>/<hash>/<id>` แยกจาก files ทุกครั้งที่เปิดต้องตรวจ bucket และ path จากแถวของเอกสารเดิม อัปโหลดแบบห้ามเขียนทับ การลองซ้ำที่ได้ 412 ต้องอ่านเทียบไบต์ก่อนยอมรับ การ rollback อาจเหลือ object ส่วนตัวที่ไม่มีแถวอ้างอิง ต้องตรวจรายการก่อนจัดการ ห้ามให้สิทธิ์ลบกว้างเพื่อทำความสะอาด
- `PATCH /api/platform-admin/factories` รับเฉพาะ id, suspended และ updatedAt ใช้คุกกี้ `ionflow_platform_session` และตรวจ Firebase กับ active Super Admin ใหม่ จำกัดอายุแปดชั่วโมง การ login ล้าง cookie อีกประเภท logout ล้างทั้งสอง หลังอัปเดตผู้ดูแลเดิมต้อง login ใหม่
- [0007](../migrations/platform/0007_factory_suspension.up.sql) ให้เว็บเรียกฟังก์ชันจำกัดขอบเขตเท่านั้น ไม่มี UPDATE status โดยตรง ใช้ row lock ตรวจ version, UID, งาน COMPLETED และ config ระงับโรงงานที่สร้างผ่านระบบนี้เท่านั้น เปิดกลับได้เมื่อมีบันทึกการระงับของงานเดียวกัน เก็บ audit ในธุรกรรมเดียวกัน คำขอใหม่และรอบ worker ตรวจ ACTIVE งานที่กำลังทำอาจเสร็จก่อนเห็นการระงับ ไม่ใช้ฟังก์ชันนี้เพื่อเปิด Foliar หรือข้าม provisioning
- `src/server/platform-admin/provisioning/database-gateway.ts` ตรวจ catalog ของ template เดิมก่อนเพิ่ม DML ที่จำเป็นใน createFresh เท่านั้น เพิ่ม DELETE สำหรับ settings_masters, m_stock_items, m_stock_documents, r_stock_document_lines และ INSERT/UPDATE/DELETE สำหรับ m_stock_raw_material_codes ตรวจ digest สิทธิ์หลังปรับใน database-contract.ts พร้อม history เดิม ไม่ซ่อมฐานที่มีอยู่เมื่อ retry ต้องตรวจ digest ทั้งสองกับ PG เป้าหมายก่อนอนุมัติ ฐานจาก snapshot เก่าอาจถูกปฏิเสธ ต้องจัด migration แยกถ้าพบฐานเช่นนั้น

### รายการ API ธุรกิจที่อนุญาต

`admin/access`, `document-number`, `fertilizer-powder-mixing`, `finished-goods-orders/materials`, `finished-goods-orders`, `material-issues`, `organic-documents`, `packaging-documents`, `production-quality`, `production-v1`, `purchasing`, `qc-documents`, `qc-raw-material-paper`, `qc-raw-material`, `sales-hub/documents`, `sample-submission-log/attachments`, `settings/branding`, `settings/masters`, `stock/customer-materials`, `stock/products-bio/draft`, `stock/products-bio`, `stock/products`, `stock/raw-material-codes`, `stock/remaining-materials-ff`, `stock/rm-ff`, `stock/wip-ff/balances`, `stock/wip-ff`, `warehouse-documents`, `warehouse-receipt-images` และ `sales-hub/delivery/<uuid>`

### จุดอ้างอิงเดิมที่เหลือ

นับ `foliar_fertilizer|W1-FF|FF-001` แบบไม่แยกตัวพิมพ์ใน ts, tsx, js, mjs, cjs, json, sql ของ working tree คอลัมน์เป็นจำนวนครั้ง/จำนวนไฟล์ แยกข้อมูลทดสอบออกจาก runtime

| ตำแหน่ง | ก่อน | หลัง | เหตุผล |
| --- | --- | --- | --- |
| app | 154/10 | 151/8 | SQL ของ stock และเส้นทางเดิม ตรวจตัวระบุ regclass จาก context แยกจากค่า bind |
| src/server | 307/36 | 308/37 | SQL เดิม, ตำแหน่งตรวจ config และ role, ตัวปรับ qualifier, สัญญาและการแยก Foliar |
| src/features | 5/3 | 3/2 | label ของหน้ารุ่นเดิม เมื่อมี context ใช้ทะเบียน |
| src/components, src/lib | 0 | 0 | ใช้ URL ที่ผูก UUID |
| config | 3/1 | 3/1 | factory-targets.json สำหรับฐานเดิมเท่านั้น |
| scripts | 592/68 | 606/69 | เครื่องมือตรวจฐานเดิมและ regression ที่ต้องทดสอบการแยก |
| migrations | 797/69 | 797/69 | ประวัติ SQL และ template ไม่แก้ย้อนหลัง |
| Hub src/server | 13/8 | 11/8 | routing รหัสสงวนและ contract ของโรงงานเดิม |

## การตรวจและข้อจำกัด

PASS Factory 121 รายการจากตัวทดสอบ Node รวมรายการแม่ PostgreSQL ตามรายงานของ runner แบ่งเป็น login และ route 8, admin 11, access และฐาน 58, branding/BOM/เลขเอกสาร 31, UI contract 2 และ PostgreSQL 11 ส่วน Hub ผ่าน 55 รายการ แบ่งเป็น event และ factory 14, outbox 3, ใบส่งสินค้า 27 และ invoice 11 ไม่มีการนับรอบที่รันซ้ำ

PostgreSQL 18.6 เป็น cluster ชั่วคราว ทดสอบ role และ SQL จริงสองโรงงานกับ identity เดียวกัน ข้อมูลหลักชื่อเดียว ยอด Stock ต่างกัน rollback แล้วเท่าเดิม เพิกถอนสมาชิก ระงับโรงงานและป้องกันคำสั่งเก่า รวมทั้ง event เอกสาร การส่งซ้ำและหลักฐานข้ามโรงงาน การตรวจ Trigger ฝั่ง Hub ใช้ตารางจำลองที่เกี่ยวข้องกับฟังก์ชันเดิม Firebase, Secret Manager, GCS, OIDC, HTTP และ Prisma ใน unit test เป็นตัวจำลอง

**BLOCKED** ยังไม่ยืนยัน instance, database, schema, login, ประวัติ migration, backup/PITR และแผนกู้คืนบน Cloud SQL ห้ามรัน 0001–0002 ซ้ำ ตรวจ 0003–0006 ก่อน 0007 และ Hub 20261226170000 → 20261226180000 → 20261226190000 บนสำเนาฐานเต็มก่อนใช้จริง เมื่อมีปัญหาให้ปิดการส่งงานใหม่ เก็บคิวและ revision เดิม ตรวจ drift และใช้ forward fix ที่อนุมัติแล้ว ห้ามแก้ history เพื่อให้ผ่าน

**NOT RUN** การใช้งานทุกหน้าผ่านเบราว์เซอร์จริง การนำเข้าและส่งออกทุกชนิด การทดสอบพร้อมกันบน Cloud จริง การยืนยัน Foliar กับ Hub จริง Production Build และการ deploy คงสอง flag ปิดและ manifest REVIEW_REQUIRED, executable=false ไม่มีการอนุมัติ digest สำหรับ release

## คำสั่งที่ตรวจผ่าน

เริ่มแต่ละบรรทัดจาก Factory root ด้วย PowerShell ฝั่ง Hub ใช้ checkout ข้างกัน

```powershell
node --experimental-strip-types --test --test-isolation=none --test-name-pattern='^business |^login |^Logout and|^scoped order POST|^outbox GET' scripts/factory-login-boundary.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none scripts/platform-admin-authorization.unit.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-access-pool.unit.test.mjs scripts/factory-access-transaction.unit.test.mjs scripts/factory-access-write.unit.test.mjs scripts/factory-database.unit.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-branding.unit.test.mjs scripts/bom.unit.test.mjs scripts/document-number.unit.test.mjs
node --test --test-isolation=none --test-name-pattern='^scoped production orders|^outbox retry' scripts/factory-ui.contract.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --trace-deprecation --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-skip-pattern='unauthorized, incomplete|parallel workers execute|expired attempts, repeated|resume only the incomplete|lost claim and database|transient retries stop|wrong factory evidence|lost access commit|invalid identity or secret|resume rejects revoked|completion rechecks credential|runtime enforces tenant|session routes the same UID|completion acknowledgement loss|real logins|worker uses|worker refuses|read-only checks|rejects a shared|connection lost|unavailable reconciliation|partial objects' scripts/provisioning-worker.postgres.test.mjs scripts/factory-hub-contract.postgres.test.mjs scripts/legacy-outbox.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/factory-events.unit.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-factories.unit.test.ts
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-outbox.unit.test.ts
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/delivery-order-events.unit.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node node_modules/jiti/lib/jiti-cli.mjs scripts/invoice-events.unit.test.ts
node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' 'app/factories/[factoryId]/[...path]/page.tsx' 'app/api/factories/[factoryId]/modules/[...path]/route.ts' next-env.d.ts 'app/api/internal/hub/v1/factories/[factoryId]/delivery-orders/[id]/attachments/[attachment]/content/route.ts' 'app/(platform-admin)/admin/factories/factory-management-client.tsx' app/api/platform-admin/factories/route.ts app/api/auth/login/route.ts app/api/platform-admin/auth/login/route.ts src/server/platform-admin/provisioning/database-gateway.ts
Set-Location ../ionflow-sales-hub; node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' src/server/platform-factories/handler.ts src/server/invoices/validation.ts src/server/invoices/events.ts src/server/delivery-orders/events-validation.ts src/server/delivery-orders/events.ts src/server/delivery-orders/evidence.ts src/server/delivery-orders/queries.ts src/server/delivery-orders/orders.ts
node node_modules/eslint/bin/eslint.js 'app/factories/[factoryId]/[...path]/page.tsx' 'app/factories/[factoryId]/workspace.tsx' 'app/api/factories/[factoryId]/modules/[...path]/route.ts' 'app/api/internal/hub/v1/factories/[factoryId]/delivery-orders/[id]/attachments/[attachment]/content/route.ts' 'src/lib/business-modules.ts' 'src/lib/factory-path.ts' 'src/components/factory/business-navigation.tsx' 'src/server/factory-runtime/business-context.ts' 'src/server/factory-runtime/business.ts' 'src/server/factory-runtime/membership.ts' 'src/server/factory-runtime/storage.ts' 'scripts/fixtures/business-runtime.mjs' 'scripts/factory-hub-contract.postgres.test.mjs' src/server/platform-admin/provisioning/database-contract.ts src/server/platform-admin/provisioning/database-gateway.ts app/api/platform-admin/factories/route.ts src/server/platform-admin/authorization.ts src/server/sales-hub/outbox.ts
Set-Location ../ionflow-sales-hub; node node_modules/eslint/bin/eslint.js src/server/platform-factories/handler.ts src/server/invoices/validation.ts src/server/invoices/events.ts src/server/delivery-orders/events-validation.ts src/server/delivery-orders/events.ts src/server/delivery-orders/evidence.ts src/server/delivery-orders/queries.ts src/server/delivery-orders/orders.ts
node -e 'const fs=require("fs");for(const d of ["app","src/server","src/features","src/components","src/lib","scripts","config","migrations","../ionflow-sales-hub/src/server"]){let n=0,t=0,map={};for(const f of fs.readdirSync(d,{recursive:true}).map(s=>s.replaceAll("\\","/")).sort()){if(!/\.(tsx?|m?[jc]s|json|sql)$/.test(f))continue;const s=fs.readFileSync(d+"/"+f,"utf8");const refs=(s.match(/foliar_fertilizer|W1-FF|FF-001/ig)||[]).length; n+=refs;t+=Number(refs>0);if(refs)map[f.split("/")[0]]=1}console.log(d,n,t,"")}'
```

## ตำแหน่งที่แก้ใน client

ใช้ `src/lib/factory-path.ts` กับ `src/components/factory/business-navigation.tsx` สำหรับ fetch, ลิงก์และการนำทางที่เดิมชี้ไปหน้า root คงเส้นทางเดิมเมื่ออยู่หน้า Foliar

- `src/components/factory/app-shell.tsx`
- `src/components/factory/branding-provider.tsx`
- `src/components/factory/document-number-generator.tsx`
- `src/components/factory/patterns.tsx`
- `src/components/factory/use-settings-postgres.ts`
- `src/components/factory/user-settings.tsx`
- `src/features/documents/foliar-actions.tsx`
- `src/features/documents/foliar-document-detail.tsx`
- `src/features/documents/foliar-document-tables.tsx`
- `src/features/fertilizer-powder-mixing/mixing-api.ts`
- `src/features/fertilizer-powder-mixing/mixing-provider.tsx`
- `src/features/finished-goods-orders/finished-goods-material-picker-modal.tsx`
- `src/features/finished-goods-orders/finished-goods-order-client.ts`
- `src/features/inventory/warehouse-client.ts`
- `src/features/master-data/use-unit-master.ts`
- `src/features/material-issues/material-issue-workspace.tsx`
- `src/features/organic-documents/use-organic-documents.tsx`
- `src/features/packaging-reports/packaging-client.tsx`
- `src/features/packaging-reports/packaging-provider.tsx`
- `src/features/production-flow/production-receipts-workspace.tsx`
- `src/features/production-flow/production-reports-workspace.tsx`
- `src/features/production-flow/production-v1-client.ts`
- `src/features/production-quality/production-quality-api.ts`
- `src/features/purchase-requisitions/pr-components.tsx`
- `src/features/purchase-requisitions/pr-detail.tsx`
- `src/features/purchase-requisitions/pr-editor.tsx`
- `src/features/purchase-requisitions/pr-provider.tsx`
- `src/features/qc-documents/use-qc-documents.ts`
- `src/features/raw-material-inspections/raw-material-inspections.tsx`
- `src/features/raw-material-inspections/raw-material-paper-workspace.tsx`
- `src/features/raw-material-receiving/receiving-header.tsx`
- `src/features/raw-material-receiving/receiving-po-dialog.tsx`
- `src/features/stock_customer_materials/import/stock_customer_materials_import_dialog.tsx`
- `src/features/stock_customer_materials/stock_customer_materials_workspace.tsx`
- `src/features/stock_products/import/stock_products_import_dialog.tsx`
- `src/features/stock_products/stock_products_workspace.tsx`
- `src/features/stock_products_bio/stock_products_bio_client.ts`
- `src/features/stock_products_bio/stock_products_bio_preview.tsx`
- `src/features/stock_raw_material_codes/import/stock_raw_material_codes_import_dialog.tsx`
- `src/features/stock_raw_material_codes/stock_raw_material_codes_form.tsx`
- `src/features/stock_raw_material_codes/stock_raw_material_codes_workspace.tsx`
- `src/features/stock_remaining_materials_ff/import/stock_remaining_materials_ff_import_dialog.tsx`
- `src/features/stock_remaining_materials_ff/stock_remaining_materials_ff_workspace.tsx`
- `src/features/stock_rm_ff/import/stock_rm_ff_import_dialog.tsx`
- `src/features/stock_rm_ff/stock_rm_ff_workspace.tsx`
- `src/features/stock_wip_ff/import/stock_wip_ff_import_dialog.tsx`
- `src/features/stock_wip_ff/stock_wip_ff_workspace.tsx`
- `src/features/wip_receiving_issuing/wip_receiving_issuing_stock.ts`
- `src/features/wip_receiving_issuing/wip_receiving_issuing_workspace.tsx`
