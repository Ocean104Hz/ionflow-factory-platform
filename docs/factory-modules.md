# Phase 5 · การตั้งค่าโมดูลรายโรงงาน

## ทะเบียนที่ตรวจพบ

เทียบข้อมูลอ่านอย่างเดียวจาก foliar_fertilizer.app_modules, app_role_modules และ app_roles กับ src/lib/constants/navigation.ts, app/(factory), app/api และ service ใน src/server ของโปรเจกต์นี้ ณ Phase 5 เท่านั้น มี 48 รหัส เปิดส่วนกลาง 46 รายการ มีเมนู 34 รายการ คอมเมนต์ 11 รายการ เปลี่ยนเส้นทาง 2 รายการ และไม่พบหน้า 1 รายการ ทุกเมนูที่เปิดมีรหัสในทะเบียน

คอลัมน์ API แสดงทางเข้าหลักภายใต้ /api/ หรือระบุ RSC เมื่ออ่านโดยตรง ไม่รวมบริการประกอบทั่วไป เช่น document-number คอลัมน์บทบาทแสดง mapping ของบทบาท active ตามฐานจริง ไม่บอกว่าผู้ใช้คนใดได้รับสิทธิ์ PG หมายถึง PostgreSQL และ Hub หมายถึงเส้นทาง integration ในโปรเจกต์นี้ ขีดในคอลัมน์พึ่งพาหมายถึงไม่มีข้อบังคับที่ยืนยันใน Phase นี้

**รอ** หมายถึงเลือกตั้งค่าได้ แต่ยังไม่ผ่าน isolation ทั้ง 43 รหัส รวมโมดูลสาธิตที่ต้องเปลี่ยนแหล่งข้อมูลก่อนใช้งานจริง **ไม่รับ** หมายถึงปิดการตั้งค่า ไม่เปิดสิทธิ์ผู้ดูแลผ่านโมดูล ไม่มีรายการใดพร้อมใช้งานธุรกิจใน Workspace

| Key | ชื่อ | กลุ่ม | UI | Navigation | API หลัก | ส่วนกลาง | บทบาท | ข้อมูล | ต้องเปิดร่วม | ตั้งค่า / Isolation |
|---|---|---|---|---|---|---|---|---|---|---|
| dashboard | แดชบอร์ด | OVERVIEW | /dashboard | เมนู | — | เปิด | factory_admin, factory_user | Mock/React | — | รอ |
| audit_log | ประวัติการแก้ไข | OVERVIEW | /audit_log | เมนู | RSC readFactoryAudit | เปิด | factory_admin | PG | — | ไม่รับ |
| settings | ตั้งค่าระบบ | SYSTEM | /settings | เมนู | settings/masters + settings/branding + admin/access | เปิด | factory_admin | PG | — | ไม่รับ |
| pr | PR | PURCHASING | /pr | เมนู | purchasing | เปิด | factory_admin | PG | — | รอ |
| purchase_orders | PO | PURCHASING | /purchase-orders | เมนู | purchasing | เปิด | factory_admin | PG | — | รอ |
| production_orders | คำสั่งการผลิต | PURCHASING | /production-orders | เมนู | sales-hub/orders | เปิด | factory_admin | PG/Hub | — | รอ |
| qc_raw_material | ตรวจสอบวัตถุดิบ | QC | /qc_raw_material | เมนู | qc-raw-material + qc-raw-material-paper | เปิด | factory_admin | PG | — | รอ |
| fertilizer_powder_mixing | รายงานผสมปุ๋ยผง | QC | /fertilizer-powder-mixing | คอมเมนต์ | fertilizer-powder-mixing | เปิด | factory_admin | PG | — | รอ |
| production_quality | ตรวจสอบคุณภาพการผลิต | QC | /production-quality | คอมเมนต์ | production-quality | เปิด | factory_admin | PG | — | รอ |
| packaging_report | รายงานการบรรจุ | PACKING | /packaging-report | คอมเมนต์ | packaging-documents | เปิด | factory_admin | PG | — | รอ |
| qc_organic_fertilizer | ตรวจคุณภาพปุ๋ยอินทรีย์เคมี | QC | /qc-organic-fertilizer | คอมเมนต์ | qc-documents | เปิด | factory_admin | PG | — | รอ |
| nc_reports | ใบ NC | QC | /nc-reports | เมนู | qc-documents | เปิด | factory_admin | PG | — | รอ |
| sample_submissions | ใบส่งตัวอย่าง | QC | /sample-submissions | คอมเมนต์ | qc-documents | เปิด | factory_admin | PG | — | รอ |
| sample_submission_log | แบบบันทึกการนำเข้าส่งตัวอย่างวิเคราะห์ | QC | /sample-submission-log | เมนู | qc-documents + sample-submission-log/attachments | เปิด | factory_admin | PG + storage | — | รอ |
| lab_sample_receiving | i-Lab แบบบันทึกรับตัวอย่าง | QC | /lab_sample_receiving | เมนู | qc-documents | เปิด | factory_admin | PG | — | รอ |
| qc_product_weight_check | QC ตรวจเช็คน้ำหนักผลิตภัณฑ์ | QC | /qc_product_weight_check | เมนู | qc-documents | เปิด | factory_admin | PG | — | รอ |
| raw_material_receiving | รับวัตถุดิบและวัสดุ | WAREHOUSE | /raw-material-receiving | เมนู | warehouse-documents | เปิด | factory_admin | PG | — | รอ |
| material_requisitions | เบิกวัสดุ/วัตถุดิบ | WAREHOUSE | /material-requisitions | คอมเมนต์ | warehouse-documents | เปิด | factory_admin | PG | — | รอ |
| material_issues | ใบเบิกจ่ายวัสดุ | WAREHOUSE | /material-issues | เมนู | material-issues | เปิด | factory_admin | PG | — | รอ |
| inventory | สินค้าคงคลัง | WAREHOUSE | /inventory | คอมเมนต์ | — | เปิด | factory_admin | Mock/React | — | รอ |
| stock_customer_materials | วัสดุคงเหลือลูกค้า | WAREHOUSE | /stock_customer_materials | เมนู | stock/customer-materials | เปิด | factory_admin | PG | — | รอ |
| stock_products | สต็อกสินค้า | WAREHOUSE | /stock_products | เมนู | stock/products | เปิด | factory_admin | PG | — | รอ |
| stock_remaining_materials_ff | วัสดุคงเหลือ Foliar Fertilizer | WAREHOUSE | /stock_remaining_materials_ff | เมนู | stock/remaining-materials-ff | เปิด | factory_admin | PG | — | รอ |
| stock_wip_ff | สต็อก WIP Foliar Fertilizer | WAREHOUSE | /stock_wip_ff | เมนู | stock/wip-ff | เปิด | factory_admin | PG | — | รอ |
| stock_rm_ff | สต็อก RM Foliar Fertilizer | WAREHOUSE | /stock_rm_ff | เมนู | stock/rm-ff | เปิด | factory_admin | PG | — | รอ |
| product_production_orders_v1 | ใบสั่งผลิตสินค้า V1 | PRODUCTION | /product-production-orders-v1 | เมนู | production-v1 | เปิด | factory_admin | PG | bom | รอ |
| bulk_production_orders | ใบสั่งผลิตสินค้า V2 | PRODUCTION | /bulk-production-orders | redirect V1 | — | ปิด | factory_admin | — | — | ไม่รับ |
| bom | สูตรผสมวัตถุดิบ | PRODUCTION | /bom | เมนู | production-v1 | เปิด | factory_admin | PG | — | รอ |
| production_reports | รายงานการผลิต | PRODUCTION | /production-reports | เมนู | production-v1 | เปิด | factory_admin | PG | product_production_orders_v1 | รอ |
| production_receipts_v1 | ใบรับยอดผลิต V1 | PRODUCTION | /production-receipts-v1 | คอมเมนต์ | production-v1 | เปิด | factory_admin | PG | product_production_orders_v1 | รอ |
| production_receipts | ใบรับยอดผลิต V2 | PRODUCTION | /production-receipts | redirect V1 | — | ปิด | factory_admin | — | — | ไม่รับ |
| wip_receiving_issuing | บันทึกการรับ-จ่าย WIP | ORGANIC | /wip-receiving-issuing | เมนู | organic-documents | เปิด | factory_admin | PG | — | รอ |
| organic_raw_material_receiving | ใบตรวจรับวัตถุดิบ/รับเข้าวัตถุดิบ | ORGANIC | /organic_raw_material_receiving | คอมเมนต์ | organic-documents | เปิด | factory_admin | PG | — | รอ |
| organic_extraction_temperature | บันทึกการใช้วัตถุสกัด/อุณหภูมิในการผลิต | ORGANIC | /organic_extraction_temperature | คอมเมนต์ | organic-documents | เปิด | factory_admin | PG | — | รอ |
| organic_extraction_material_ledger | บันทึกการรับ-จ่ายวัตถุดิบต้มสกัด | ORGANIC | /organic_extraction_material_ledger | เมนู | organic-documents | เปิด | factory_admin | PG | stock_rm_ff + stock_raw_material_codes | รอ |
| effervescent_material_ledger | บันทึกการรับ-จ่ายวัตถุดิบเม็ดฟู่ | ORGANIC | /effervescent_material_ledger | เมนู | organic-documents | เปิด | factory_admin | PG | stock_rm_ff | รอ |
| packing_summary | ใบแจ้งสั่งแพ็คสินค้า | PACKING | /packing-summary | เมนู | packaging-documents | เปิด | factory_admin | PG | — | รอ |
| delivery_orders | ใบส่งสินค้า | LOGISTICS | /delivery-orders | เมนู | sales-hub/documents + sales-hub/delivery/[id] | เปิด | factory_admin | PG/Hub | production_orders | รอ |
| invoices | ใบแจ้งหนี้ | SALES DOCUMENTS | /invoices | เมนู | sales-hub/documents | เปิด | factory_admin | PG/Hub | delivery_orders | รอ |
| repair_requests | ใบแจ้งซ่อม | MAINTENANCE | /repair-requests | เมนู | — | เปิด | factory_admin | Mock/local | — | รอ |
| maintenance_work | งานของช่าง | MAINTENANCE | /maintenance-work | เมนู | — | เปิด | factory_admin | Mock/local | — | รอ |
| equipment | รายการอุปกรณ์ | MAINTENANCE | /equipment | เมนู | — | เปิด | factory_admin | Mock/local | — | รอ |
| maintenance_reports | รายงานซ่อมบำรุง | MAINTENANCE | /maintenance-reports | เมนู | — | เปิด | factory_admin | Mock/local | — | รอ |
| products | สินค้าและราคากลาง | MASTER DATA | /products | คอมเมนต์ | sales-hub/documents | เปิด | factory_admin | PG/Hub | — | รอ |
| finished_goods_orders | ใบสั่งผลิตสินค้าสำเร็จรูป | PRODUCTION | /finished-goods-orders | เมนู | finished-goods-orders | เปิด | factory_admin | PG | — | รอ |
| material_receiving_inspection | ใบบันทึกการตรวจรับวัสดุ | QC | /material-receiving-inspection | เมนู | qc-documents | เปิด | factory_admin | PG | — | รอ |
| stock_raw_material_codes | ทะเบียนรหัสวัตถุดิบ RM | WAREHOUSE | /stock_raw_material_codes | เมนู | stock/raw-material-codes | เปิด | factory_admin | PG | — | รอ |
| stock_products_bio | สต็อกสินค้า BIO | WAREHOUSE | /stock_products_bio | ไม่มีหน้า | — | เปิด | factory_admin | — | — | ไม่รับ |

## หลักฐานและข้อจำกัดของกฎ

- src/server/production-v1.ts บรรทัด 327–350, 379–381 และ 415–417 อ่านสูตรก่อนสร้างใบสั่งผลิต และตรวจใบสั่งผลิตเมื่อรับยอดหรือรายงานผล ส่วน inventoryItemId อาจว่าง จึงยังยืนยันการบังคับเปิด Inventory ไม่ได้
- src/server/sales-hub/documents.ts บรรทัด 63–96 ตรวจสถานะของ hub_orders ก่อนสร้างใบส่งสินค้าและปรับสถานะที่ใช้ก่อนออกใบแจ้งหนี้ กฎนี้อิงสายงานของ Hub โดยเฉพาะ การเชื่อมใบแจ้งหนี้เป็นกฎตามลำดับสถานะ ไม่ใช่ FK ไปยังใบส่งสินค้า
- src/server/organic-documents.ts บรรทัด 109, 195–207 และ src/server/organic-rm.ts บรรทัด 97–131 สมุดรับจ่ายทั้งสองปรับยอด RM และหน้าต้มสกัดอ่านรหัสจาก m_stock_raw_material_codes
- UNVERIFIED สำหรับการบังคับเปิดคลังกับ material_issues, การบังคับให้ QC ผ่านการผลิตหรือรับวัตถุดิบก่อน และการบังคับมี PR ทุก PO ตรวจ src/server/material-issues/material-issue-repository.ts, warehouse-documents.ts, production-quality/quality-repository.ts, qc-documents.ts และ purchasing.ts ยังไม่ตั้งเป็นข้อบังคับ การใช้ settings_masters ใน finished-goods-orders.ts ต้องแยก ownership ก่อนย้าย ไม่เปิดสิทธิ์ settings ตามไปด้วย
- ตรวจ mock จาก src/components/factory/demo-provider.tsx, src/features/inventory/inventory-operations-provider.tsx และ src/features/repair-requests/repair-store.ts แยกจากข้อมูลจริง ห้ามเชื่อว่าเมนูที่ถูกคอมเมนต์ใช้งานได้เพราะทะเบียนเปิดอยู่

## การใช้งานและสิทธิ์

เปิด /platform/factories เลือกโรงงานและแท็บ **โมดูล** ค้นชื่อหรือรหัส กรองกลุ่ม สถานะ และความพร้อม เลือกทุก dependency ให้ครบก่อนบันทึก การปิดตัวหลักต้องปิดรายการที่พึ่งพาภายในชุดเดียวกัน ผู้ดูแลกดยกเลิกได้ ไม่มีการเปลี่ยนโมดูลอื่นอัตโนมัติ ตรวจวงจรตอนโหลดกฎบนเซิร์ฟเวอร์

GET และ PATCH /api/platform/factories/[factoryId]/modules ผ่าน catch-all ของ Phase 4 ตอบ private, no-store ใช้ management gate, verified session, platform_admins และตรวจ Origin กับ CSRF เมื่อเขียน PATCH รับเฉพาะ version และ enabled (รายการรหัสทั้งหมดที่ต้องการเปิด) รายการไม่ส่งมาถือว่าปิด จึงต้องส่งทั้งชุด ไม่ส่งเฉพาะผลค้นหา รหัสที่ยังไม่ตรวจรับจะถูกปฏิเสธ การเปิดส่วนกลางต้องมีอยู่ก่อน กรณีส่วนกลางปิดภายหลังให้เก็บค่าเดิมหรือเลือกปิดได้ แต่ไม่แสดงใน workspace

ตาราง factory_modules ใช้ PK (factory_id,module_key) และ FK RESTRICT ไป factories และ app_modules มีดัชนี module_key, is_enabled เริ่ม false ไม่มีแถวถือว่าปิด ไม่มีการลบเอกสาร เวลา created_at และ updated_at เป็น timestamptz การแก้ไขล็อกแถวโรงงานใน SERIALIZABLE ตรวจ SHA-256 ของโรงงานและ snapshot รวมเวลาแบบ text ระดับไมโครวินาที ตอบ 409 เมื่อข้อมูลเก่า ให้โหลดใหม่ก่อนแก้ซ้ำ ไม่มี audit เมื่อไม่มีการเปลี่ยนแปลง บันทึกการแก้เป็น update/factory ตาม CHECK ของ 0032 พร้อม before_data.modules และ after_data.modules ใน transaction เดียวกัน

Workspace อ่านแบบ REPEATABLE READ READ ONLY ตรวจสมาชิกและบทบาทใหม่ทุกครั้ง กรองส่วนกลาง โรงงาน dependency และสิทธิ์จากบทบาทรายโรงงาน ส่งเฉพาะรายการแสดงผล ไม่มีลิงก์ธุรกิจ requireFactoryModuleOperation ตรวจซ้ำกับ server session และรายการ operation ที่ผ่านการรับรองซึ่งยังว่าง ทุก operation จึงถูกปฏิเสธ ไม่มีการเปิด policy ธุรกิจของ Phase 2B หรือเปลี่ยนสิทธิ์ global

## Migration และการตรวจ

- Production PREPARED ONLY ไม่มีการ apply 0032/0033 ระบบอนุมัติปฏิเสธ 0032 ใน Phase 4 ต้องให้ 0032 ผ่านการอนุมัติและตรวจผลก่อนขอ 0033 แยก ตรวจเป้าหมาย owner, runtime, ACL, ประวัติ, backup/PITR และผลกระทบใหม่ทุกครั้ง ไม่พบ ledger ที่ยืนยันประวัติทั้งหมด
- เป้าหมายที่ตรวจ ionflow-data-prod:asia-southeast3:ionflow-central-postgres / production / foliar_fertilizer เจ้าของ foliar_fertilizer_owner, runtime foliar_fertilizer_app พบ 63 ตารางเดิม ไม่มี factory_modules หรือ 0032 ทะเบียนเดิมสี่ตารางยังอ่านอย่างเดียว Backup 1797094800000 SUCCESSFUL และเปิด PITR คำสั่งด้านล่างเป็นการตรวจเท่านั้น ข้อมูลการเชื่อมต่อใช้ค่าท้องถิ่นที่ยืนยันแล้ว
- 0033_factory_module_configuration.up.sql SHA-256 FCF78733427EC9DFC74A66993FAC9C7B8C713453DB90897B4834F740676A78F5 ไม่มี PUBLIC หรือ runtime grants หากล้มเหลวก่อน commit ให้ rollback หากพบข้อผิดพลาดหลัง commit ให้คง gate ปิด ตรวจ catalog/ACL/ข้อมูลและทำ forward fix ที่อนุมัติ หากต้องกู้คืนให้ทดสอบ PITR แยกก่อน ไม่ drop หรือ reset
- Disposable เท่านั้น ใช้คลัสเตอร์ชั่วคราว 127.0.0.1:59637 ผ่าน script ที่ตรวจ identity สร้างฐานชื่อ production ภายในคลัสเตอร์ทดสอบเพื่อรัน 0001 → 0030 → 0031 → 0032 → 0033 แล้วเปลี่ยนชื่อเป็น factory_preview ให้ selection อ่านได้และให้ preview_manager อ่าน เพิ่ม และแก้เฉพาะคอลัมน์ที่ใช้ใน fixture ห้ามลบหรือแก้ audit รหัส 43 รายการจาก 0001 ร่วมกับอีก 5 รายการใน fixture ใช้บทบาทจำลอง ไม่คัดลอกสิทธิ์จริง

```powershell
gcloud.cmd sql instances describe ionflow-central-postgres --project=ionflow-data-prod --format="json(connectionName,state,region,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled)"
gcloud.cmd sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --filter="status=SUCCESSFUL" --limit=1 --format="json(id,status,endTime)"
node --env-file=.env.local scripts/migrate-factory-management.mjs --check
node --env-file=.env.local --input-type=module -e 'import pg from "pg";let client = new pg.Client({host:"127.0.0.1",port:5433,user:"foliar_fertilizer_app",database:"production",password:process.env.FACTORY_DB_PASSWORD,options:"-c default_transaction_read_only=on -c search_path=pg_catalog"}); await client.connect();console.log(JSON.stringify((await client.query(`SELECT m.module_key k,m.title t,m.group_key g,m.href h,m.is_active a,ARRAY(SELECT r.code FROM foliar_fertilizer.app_role_modules rm JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id WHERE rm.module_key=m.module_key AND r.is_active ORDER BY r.code) roles FROM foliar_fertilizer.app_modules m ORDER BY m.sort_order`)).rows));console.log((await client.query(`select relname from pg_class where relnamespace=''foliar_fertilizer''::regnamespace and relname ~ ''0033|factory_modules|migration|module''`)).rows);await client.end()'
```

คำสั่งทดสอบที่ใช้ ชุด -Browser รวมการตรวจ PostgreSQL ของ -Management อยู่แล้ว

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.unit.test.mjs
./scripts/test-factory-preview.ps1 -Management
./scripts/test-factory-preview.ps1 -Management -Browser
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-management.json
node_modules/.bin/eslint.cmd src/server/factories/modules.ts src/server/factories/management.ts src/server/factories/management-types.ts src/server/factories/authorization.ts src/server/factories/preview.ts src/features/factory-preview/management.tsx src/features/factory-preview/workspace.tsx src/components/ui/switch.tsx scripts/factory-modules*.mjs scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs
```

เปิดโหมดทดลองด้วยตนเองจากรากโครงการ ใช้เครื่องที่มี PostgreSQL และ Chrome ตาม scripts/test-factory-preview.ps1 โหมดนี้รันทดสอบก่อนแล้วเปิดหน้าบริษัทให้ทดลองในเบราว์เซอร์ได้ถึง 10 นาที ข้อมูลหายเมื่อปิดคลัสเตอร์ ห้ามใช้กับฐานจริง

```powershell
./scripts/test-factory-preview.ps1 -Management -Interactive
```

## ผลตรวจและไฟล์ Phase 5

PASS 22/22 เมื่อนับครั้งเดียว ประกอบด้วย factory-preview.unit.test.mjs 2 ข้อ และ factory-preview.integration.test.mjs 20 ข้อ รวม 13 ข้อเดิม, 6 ข้อใหม่ใน factory-modules.cases.mjs และ browser รวม 1 ข้อ คำสั่งภายในสคริปต์คือ `node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.integration.test.mjs` ใช้ PostgreSQL 18 และแทนเฉพาะ Firebase verifier ในชุด browser ชั่วคราว

ทดสอบ constraint, grants, ปฏิเสธสิทธิ์และรหัสผิด, dependency, เขียนพร้อมกันได้เพียงคำขอเดียว, ส่งซ้ำ, audit rollback, ปิดส่วนกลาง, สลับโรงงาน และตรวจเอกสาร fixture หลังปิดโมดูล ผ่าน scoped tsc, ESLint และ git diff --check สำหรับไฟล์ tracked ที่เกี่ยวข้อง มีคำเตือน Git เรื่อง LF/CRLF

Chrome Headless 158.0.8127.109 ผ่าน desktop 1340×820 และ 375×812 คีย์บอร์ด ค้นหา ตัวกรองสามชนิด ยกเลิก บันทึก โหลดซ้ำ ตรวจ audit ปฏิเสธ session/CSRF/origin ที่ไม่ถูกต้อง จากนั้นอ่าน PostgreSQL ยืนยัน A มี bom และ pr ส่วน B มี bom ผู้ทดสอบมีสิทธิ์เฉพาะ pr จึงเห็น PR ใน A และไม่เห็นรายการหลังสลับ B ไม่พบคำขอ Legacy API, console/page errors นอกกรณีลบที่กำหนด และตอบ no-store คลัสเตอร์ชั่วคราวถูกล้างแล้ว ภาพอยู่ใน .next/phase3-evidence/{modules,modules-mobile,workspace-modules}.png

NOT RUN โหมด Interactive, Firebase จริง, full build/test, ตรวจทั้ง repository, recovery drill, Production DDL และ deploy ไม่มีการเปลี่ยนข้อมูลจริง

เพิ่มไฟล์

- docs/factory-modules.md
- migrations/0033_factory_module_configuration.up.sql
- src/components/ui/switch.tsx จาก shadcn/ui
- src/server/factories/modules.ts
- scripts/factory-modules.browser.mjs และ scripts/factory-modules.cases.mjs

แก้ไฟล์ใน working tree รวมงานที่ยังไม่ commit จาก Phase 4

- src/server/factories/authorization.ts, management.ts, management-types.ts และ preview.ts
- src/features/factory-preview/management.tsx และ workspace.tsx
- scripts/factory-preview.browser.mjs, factory-preview.integration.test.mjs, fixtures/factory-management.sql และ tsconfig.factory-management.json

ข้อเสนอ Phase 6 ให้ตรวจ ownership ของ settings_masters ทีละชนิด เลือกรายการที่เป็นของโรงงานและพึ่งพาระบบอื่นน้อย ยืนยันข้อมูลเจ้าของและ membership ก่อนออกแบบ backfill จากนั้นทดสอบ scoped SQL, composite FK, RLS, การปิดทางเข้าเดิม และสิทธิ์ราย operation ในฐานชั่วคราวก่อนประเมินเปิดใช้ ยังไม่เริ่ม Phase 6
