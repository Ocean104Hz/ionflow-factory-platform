# Phase 6.1A · Site และ Warehouse แบบอ่านอย่างเดียว

**ผล** ผ่านเฉพาะกลไกบน PostgreSQL ชั่วคราว หน้า Pilot ติด BLOCKED BY PERMISSION MAPPING การลงทะเบียนจริงและ mapping เจ้าของยังไม่มีการอนุมัติ ไม่มีการเปิดเส้นทางหรือเปลี่ยน readiness ของโมดูลจริง

## สถานะฐานและหลักฐาน

ตรวจ main ที่ HEAD 0cd41ae54a804fa04b1e8d73df2e72b5750b0b18 พร้อมงานค้าง Phase 4–5 ตรวจ proxy 127.0.0.1:5433 ว่าชี้ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ก่อนอ่าน catalog และชื่อโมดูลที่เกี่ยวข้องเท่านั้น พบ database production, transaction_read_only=on, schema foliar_fertilizer, owner foliar_fertilizer_owner, runtime foliar_fertilizer_app รวม 63 ordinary tables

พบ companies, factories, user_factory_access, user_factory_roles ตรงกับ 0030–31 ไม่พบ platform_admins, factory_settings, factory_management_audit_logs, factory_modules หรือตารางที่ชื่อมี migration ใน schema นี้ ไม่ยืนยันประวัติหรือ hash ที่เคย apply จากชื่อตารางอย่างเดียว 0032–33 ยัง PREPARED ONLY ไม่ข้ามการปฏิเสธเดิม ไม่มี 0034

SHA-256 ของไฟล์ใน working tree เรียงตาม migration

```
0030 C75BB56983E8233676B7899952C44367B9FF51EEBF61FFFB20FE659A8CBBCEC8
0031 C3F183C834E0AC2774AD5CA9529B0DBB82C2F3F10225233A9686810C2AE30602
0032 798E9BFF0648C92B4F46B1C1C2F732678B434ABD2E21B2695ABB93C784CABDBB
0033 FCF78733427EC9DFC74A66993FAC9C7B8C713453DB90897B4834F740676A78F5
```

## Master Data Ownership Matrix

ใช้ S = src/server, F = src/features, D = F/master-data/master-domain.ts, R = F/master-data/internal-references.ts ทุกแถวอ้างอิง D:1–16,49–56 ด้วย เจ้าของและ scope เป็นข้อเสนอให้ฝ่ายงานยืนยัน ไม่ใช้เป็นหลักฐาน backfill ไม่มีชนิดใดมีหลักฐานเพียงพอให้จัดเป็น Platform หรือ External Integration โดยอัตโนมัติ แม้แต่ Shared Reference ก็ยังห้ามเผยแพร่ข้ามบริษัทจนกว่าจะตรวจมาตรฐานและอนุมัติ

- PG และ SM หมายถึง PostgreSQL และแหล่งข้อมูลหลัก foliar_fertilizer.settings_masters ของเส้นทางปัจจุบัน ตาม migrations/0002_factory_settings.up.sql:3–13 และ S/factory-masters.ts:7–23,40–70
- U คือ PK id text ทั้งตารางและ UNIQUE(kind,code) แบบตรงตัว ทั้งสองมี unique index พบตรงกับฐานจริง ไม่พบ migration ต่อมาที่เปลี่ยนข้อกำหนดนี้ payload เป็น JSONB object, version bigint > 0 default 1, updated_at timestamptz default now() ทุกช่อง NOT NULL ไม่มี FK ภายใน payload ระบบเดิมตรวจรหัสและชื่อรวม alias ไม่สนตัวพิมพ์และบันทึกรหัสตัวใหญ่ตาม D:74–105,138–159
- L คือบัญชีผ่านการเข้าสู่ระบบเดิมอ่าน GET ได้ทั้งชุดพร้อมบุคลากร G คือ global factory_admin เขียนผ่าน POST พร้อม Origin/CSRF และ expectedVersion ตาม app/api/settings/masters/route.ts:10–41 และ S/factory-masters.ts:40–70 ฝั่ง SQL เดิมมี SELECT, INSERT, UPDATE ส่วน Stock มีทางเขียน units อีกทาง ตรวจ module และ admin ตาม app/api/stock/_lib/stock-unit-master.ts:349,384,400,432
- Parent เป็นตัวเลือกตาม D:49–56,93–109 ถ้าไม่มีค่าให้คงว่าง คอลัมน์ Type แสดง typeId เว้นแต่ระบุเป็น enum

| kind | Persistence | SoR | เจ้าของเสนอ | Scope เสนอ | Parent | Type | Unique | อ่าน | เขียน | ผู้ใช้ข้อมูล | งานย้าย | เสี่ยง | หลักฐาน |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| sites | PG | SM | ฝ่ายปฏิบัติการ | Factory | — | — | U | L | G | สถานที่ผลิต รับวัตถุดิบ ตรวจคุณภาพ เบิก แพ็ค | ยืนยันเจ้าของทีละ ID และ map จุดปฏิบัติงาน | สูง | S/finished-goods-orders.ts:63–66, F/production-quality/production-quality-form.tsx:342 |
| areas | PG | SM | ฝ่ายปฏิบัติการ | Factory | sites | — | U | L | G | ผสมปุ๋ย ตรวจวัตถุดิบ | ผูกพื้นที่กับ Site ในโรงงานเดียวกัน | สูง | R:44,66 |
| warehouses | PG | SM | ฝ่ายคลัง | Factory | sites | — | U | L | G | PR, PO, เลขเอกสาร | FK ระบุโรงงานและชนิด ตรวจรหัสใน snapshot | สูง | S/purchasing.ts:137,162, S/document-number/service.ts:62–70 |
| departments | PG | SM | ฝ่ายองค์กร | Company | departments | — | U | L | G | PR, BOM | ตรวจสังกัดและวงจร กำหนดสิทธิ์ใช้รายโรงงาน | สูง | R:10,23 |
| lines | PG | SM | ฝ่ายผลิต | Factory | sites / areas | — | U | L | G | ลำดับต้นสังกัดเครื่องจักรงานซ่อม | คุมชนิดและโรงงานของ parent ก่อนย้ายเครื่องจักร | สูง | F/repair-requests/repair-domain.ts:22–26 |
| shifts | PG | SM | ฝ่ายผลิต | Factory | — | — | U | L | G | รอบผสมปุ๋ย | รักษาเวลาข้ามวันและกำหนด timezone รายโรงงาน | กลาง | D:128–135, R:46,53 |
| vehicleTypes | PG | SM | ผู้ดูแลมาตรฐานรถ | Shared Reference | — | type เป็นค่า enum | U | L | G | รถในรายงานผสม | เทียบความหมายกลุ่มรถและกำหนดรายการที่ใช้ร่วมได้ก่อนแชร์ | กลาง | D:124–127, F/fertilizer-powder-mixing/mixing-header.tsx:152 |
| vehicles | PG | SM | ฝ่ายปฏิบัติการ | Factory | sites / areas | vehicleTypes | U | L | G | รถตักในรายงานผสม | ตรวจโรงงานของพื้นที่และสิทธิ์ใช้ประเภทรถ | สูง | D:113–123, R:45 |
| equipment | PG | SM | ฝ่ายซ่อมบำรุง | Factory | sites / areas / lines | — | U | L | G | อุปกรณ์ ใบแจ้งซ่อม | ตรวจสายต้นสังกัดทุกระดับ แยก mock งานซ่อม | สูง | F/repair-requests/repair-ui.tsx:13, F/repair-requests/repair-domain.ts:23–26 |
| units | PG | SM | ผู้ดูแลมาตรฐานหน่วย | Shared Reference | — | — | U | L | G + Stock | BOM, PR/PO, Stock, ผสม, ใบสั่งผลิตสำเร็จรูป | ยืนยัน alias และหน่วยที่ใช้ร่วมได้ ปิดทางเขียนจาก stock ก่อนย้าย | สูง | R:15,22,31,35, app/api/stock/_lib/stock-unit-master.ts:432 |
| categories | PG | SM | ฝ่ายผลิตภัณฑ์ | Company | — | — | U | L | G | BOM | กำหนดหมวดภายในบริษัทและ map snapshot | กลาง | R:24 |
| brands | PG | SM | ฝ่ายผลิตภัณฑ์ | Company | — | — | U | L | G | BOM | ตรวจสิทธิ์ใช้แบรนด์ระหว่างโรงงาน | กลาง | R:25 |
| processes | PG | SM | ฝ่ายวิศวกรรมผลิต | Factory | — | — | U | L | G | BOM | ผูกกระบวนการกับโรงงานและสูตรที่อนุญาต | สูง | R:26 |
| suppliers | PG | SM | ฝ่ายจัดซื้อ | Company | — | — | U | L | G | PR, PO, ตรวจวัตถุดิบ | ตรวจเจ้าของคู่ค้าและสิทธิ์อ่านข้อมูลติดต่อ | สูง | R:14,63, F/purchase-orders/po-workspace.tsx:39–60 |
| materials | PG | SM | ฝ่ายวัตถุดิบ | Factory | — | units | U | L | G | PR, PO, BOM, ผสม | ตรวจ typeId และหน่วย แยกจากทะเบียนรหัส RM จนยืนยันความสัมพันธ์ | สูง | D:109–113, S/production-v1.ts:42–44, S/fertilizer-powder-mixing/mixing-service.ts:183–190,223 |

## ความสัมพันธ์และการแปลง

D:2 เรียกว่า โรงงาน / Site แต่ S/finished-goods-orders.ts:63–66 เก็บเป็น location และ F/repair-requests/repair-domain.ts:23–26 ไล่สายสถานที่ของอุปกรณ์ จึงใช้เป็นจุดปฏิบัติงานในการทดลอง ยังไม่ทราบ cardinality จริง Factory UUID คือขอบเขตสิทธิ์จาก factories ส่วน Site และ Warehouse เป็น Master ID แบบ text ที่ต้องคงเดิม ไม่ตีความชื่อ รหัสคลัง prefix หรือ integration code เป็นเจ้าของ

ใช้หลักฐานรายแถวจากบัญชี mapping ที่ระบุแหล่ง, ID, เวอร์ชัน, ผู้อนุมัติ, บริษัท, โรงงานและเหตุผล ตรวจเจ้าของ Warehouse และ Site แยกกันก่อนตรวจความสัมพันธ์ หากมีหลายเจ้าของหรือหาไม่ได้ให้พักตรวจ ไม่มี default และไม่แจกสำเนาข้ามโรงงาน คลังที่ไม่มี parent คงว่าง ส่วน parent ที่ไม่พบ ผิดชนิดหรือข้ามโรงงานต้องกันออก ความสัมพันธ์เดิมที่ Site ถูกปิดยังแสดงพร้อมสถานะ แต่ห้ามสร้างหรือเปลี่ยนไปหา Site ที่ปิดตาม D:93–105

scripts/fixtures/master-reconciliation.mjs ใช้ blankMaster, parseSettingsMaster จาก S/settings-postgres.ts:10–20 และ masterError ตรวจ source snapshots จำลองแยกกัน โครงสร้างอิง 6 คอลัมน์เดิม มี ref แยกสำหรับหลักฐาน fixture โดยเฉพาะ ไม่ใช่การอ่านข้อมูลธุรกิจจริง รหัสเดียวกันคนละโรงงานจำลองจากคนละชุดต้นทาง เพราะตารางเดิมมี global uniqueness

| ผลการกระทบยอด | จำนวน | หลักฐานจำลอง |
|---|---:|---|
| ต้นทาง | 15 | 01–15 |
| จับคู่และผ่านการตรวจ | 8 | 01–08 |
| ไม่มี mapping | 1 | 09 |
| รหัสชนกัน | 2 | 13 และ 14 ถูกพักทั้งคู่ |
| อ้างอิงผิด | 3 | 10 ไม่พบ, 11 ชนิดผิด, 12 ข้ามโรงงาน |
| payload ผิด | 1 | 15 active เป็น string |
| คาดหมาย / อ่านกลับ | 8 / 8 | A มี 2 Site และ 3 Warehouse, B มี 1 Site และ 2 Warehouse, C ว่าง |

Dry-run เป็นฟังก์ชันอ่านอย่างเดียว รันซ้ำได้ผลเดิม ข้อมูลที่ยอมรับถูกโหลดครั้งเดียวด้วย owner ของ fixture และตรวจ payload ครบทุกแถว รหัสต้นทางซ้ำถูกบล็อกด้วย UNIQUE(source_ref) ไม่ทำ upsert หรือ dual-write รักษา version 9007199254740993 เป็นข้อความเมื่อส่งออก

## การบังคับสิทธิ์และการอ่าน

- S/factories/repository.ts:38 เป็น registry เท่านั้น S/factories/membership.ts:24–80 ตรวจ session, ผู้ใช้ บริษัท โรงงาน สมาชิก บทบาท และโมดูล S/factories/authorization.ts:7–27 กับ modules.ts:88–109,177–239 แยกสิทธิ์ออกจาก config และ operation ที่ผ่านการรับรอง ปัจจุบันยังไม่มีรายการที่พร้อม S/factories/activation.ts:4–18 และ scoped-database.ts:6–7 ยังคงปฏิเสธ S/factories/preview.ts:28 และ management.ts:73,386 จำกัด preview คนละขอบเขต ไม่ใช้สิทธิ์ผู้ดูแลเป็นสิทธิ์อ่านธุรกิจ
- ไม่พบหลักฐาน module ที่มอบสิทธิ์อ่านทั้ง Site, Warehouse และรายการ inactive ทะเบียนที่ค้นจากชื่อ key พบ settings และ inventory ซึ่งไม่ได้ยืนยันสิทธิ์นั้น S/document-number/service.ts:20–21,62–70,159–161 ส่งเฉพาะรหัสและชื่อคลัง active สำหรับเลขเอกสาร ส่วน PR/PO ใช้สำหรับอ้างอิงเอกสารเท่านั้น จึงไม่สร้างหน้า UI หรือ API
- ชุดทดสอบใช้ fixture_master_read และ fixture_reader เฉพาะฐานชั่วคราว ตรวจ configuration ผ่าน Phase 5 โดย key นี้ต้องอยู่นอก allowlist ธุรกิจ ใช้ policy เฉพาะ read ในไฟล์ทดสอบ หลักฐาน readiness เป็นค่าจำลองสำหรับ fixture เท่านั้น ใช้ตัวแทนเฉพาะ identity ภายนอกและอ่านผู้ใช้จริงในฐานทดสอบผ่าน findFactoryUserByUid ไม่รับ role หรือ context จาก browser
- S/factories/master-pilot.ts:14–93 จำกัด NODE_ENV=test และ cluster token เฉพาะรอบ ใช้ resolveFactoryContext และ withFactoryRead ของ S/database/factory-transaction.ts ตรวจซ้ำบน client เดียวทั้ง cluster, loopback, port, database, role, read-only และ transaction-local GUC ทั้งสามก่อนอ่าน ไม่มีเส้นทางใช้ production policy หรือ fallback ไปยัง Legacy ข้อมูลไม่ถูก cache ระหว่างคำขอ การถอนสิทธิ์ตรวจในการเรียกครั้งถัดไป ไม่รับประกันการหยุด query ที่เริ่มไปแล้ว
- listSites, listWarehouses รองรับ active และ search แบบข้อความตรงตัว ส่วน warehouseById และ warehouseByCode ส่ง null เมื่อไม่พบใน scope ใช้ parameterized SQL ระบุ factory_id จาก context ทั้งแถวหลักและ parent JOIN ส่ง DTO เฉพาะ id,kind,code,name,active,version และ parent site ไม่ส่ง payload, personnel หรือผู้ดูแล ไม่มี write/export
- scripts/fixtures/factory-master-pilot.sql:26–61 เป็น candidate เฉพาะ fixture เก็บ payload เดิม, source_ref, version, updated_at ใช้คอลัมน์ generated สำหรับ name, active, parent_id และชนิด parent คงที่ sites พร้อม PK(factory_id,id), UNIQUE(factory_id,kind,id), unique index (factory_id,kind,upper(code)) และ FK (factory_id,parent_kind,parent_id) → (factory_id,kind,id) ค่า parent ว่างแปลงเป็น NULL ตาม MATCH SIMPLE
- FORCE RLS เฉพาะตารางทดลองใหม่ ใช้ fixture_visible จาก scripts/fixtures/factory-isolation.sql และตรวจการผูกบทบาทกับ module ที่เปิดตรงโรงงานซ้ำใน policy ให้ runtime เฉพาะ SELECT บนตารางนี้ GUC ไม่ใช่หลักฐานยืนยันตัวตนโดยลำพัง ยังต้องเชื่อถือ server และป้องกัน SQL injection ชุดทดสอบใช้ฐานชื่อ production เฉพาะในคลัสเตอร์ใหม่ที่ตรวจ data_directory, token, port 59637, owner และ schema ว่างก่อน DDL ชื่อดังกล่าวจำเป็นกับ contract เดิม ไม่ใช้ proxy 5433 ใน runner

## เส้นทางที่ต้องป้องกันก่อนเปิดใช้

| ทางเข้าและหลักฐาน | ก่อน cutover |
|---|---|
| app/api/settings/masters/route.ts:27,40–41 เป็น caller ของ readFactoryMasters, saveFactoryMaster, readFactoryPersonnel ทั้ง GET และ POST | ปิด direct access สำหรับ scoped-only ที่ server ทั้ง URL, API และ action แยก personnel ตามสมาชิกและ operation ก่อนส่ง DTO ห้ามเปิดบัญชี scoped-only ระหว่างยังมีทางเข้าเดิม |
| S/factory-masters.ts:20,50,70 เรียก loadMasters ทั้งก่อนและหลัง save ขณะนี้อ่านทุกแถวและ map versions ด้วย id | เปลี่ยนเป็น query และ lock ตาม owner+kind+id ตรวจ version และ FK ใน transaction เดียว ห้ามกรองหลังอ่าน |
| S/purchasing.ts:226,268 และ S/production-v1.ts:42,382 เป็น caller ภายนอกของ loadMasters | ปรับ /api/purchasing, /api/production-v1 รวม PR, PO, BOM, ใบสั่งผลิตและใบรับยอด ตรวจรหัสและ snapshot ในโรงงานก่อนเขียน ห้าม rewrite snapshot เดิม |
| src/components/factory/use-settings-postgres.ts:37,92,110 และ F/master-data/use-unit-master.ts:7,190 เรียก /api/settings/masters | แยก cache ต่อ user+factory+kind ยกเลิกคำขอเก่า ล้าง state เมื่อสลับ ใช้ private no-store และตรวจซ้ำเมื่อ back/forward |
| app/(factory)/layout.tsx:40–41, F/master-data/master-provider.tsx:17–25, master-select.tsx:24, F/purchasing/purchasing-master-picker.tsx:16 | เลิกโหลด snapshot รวมใน layout สำหรับผู้ใช้ scoped ผูก key ของ provider ต่อบัญชีและโรงงาน ทั้ง search, options, used refs และ alias ต้องอยู่ใน scope |
| S/document-number/service.ts:62, S/finished-goods-orders.ts:63, S/fertilizer-powder-mixing/mixing-service.ts:223 อ่าน SQL ตรง | ป้องกัน /api/document-number, /api/finished-goods-orders, /api/fertilizer-powder-mixing รวม preview เลขเอกสาร การจอง การเลือกสถานที่และหน่วย |
| app/api/stock/_lib/stock-unit-master.ts:147,432 และ stock-customer-materials-unit-master.ts:14 | แยกการอ่านและสร้าง units ผ่าน /api/stock/products, /api/stock/customer-materials, /api/stock/remaining-materials-ff ตรวจทั้ง UI, แผน import และ commit |
| F/material-issues/material-issue-header.tsx:60, raw-material-receiving/receiving-header.tsx:352, packing-summary/packing-summary-workspace.tsx:181, product-production-orders-v1/workspace.tsx:417, production-receipts-v1/production-receipt-v1-workspace.tsx:188, production-receipts-v2/icon-receipt-form.tsx:95, finished-goods-orders/finished-goods-order-workspace.tsx:68 | ตรวจ Site ซ้ำใน service และเส้นทาง material-issues, warehouse-documents, packaging-documents, production-v1, finished-goods-orders รวมสำเนาเอกสารและการพิมพ์ |
| F/raw-material-inspections/raw-material-inspections.tsx:131, production-quality/production-quality-form.tsx:342, repair-requests/repair-ui.tsx:13, purchase-orders/po-workspace.tsx:39–60 และ R:6–68 | ป้องกัน qc-raw-material, production-quality, การเลือกอุปกรณ์ งานซ่อมและตัวเลือกจัดซื้อ ตรวจ masterRefs, ชื่อเดิมและ parent path ไม่ใช้ชื่อเป็นสิทธิ์ |
| Export, download, job, import script และ outbox | ตรวจ operation และ membership ทุกครั้งก่อนอ่านและส่งออก ผูกไฟล์และงานกับ factory_id ตรวจซ้ำเมื่อ worker รับงาน ห้าม default scope ตรวจสคริปต์ที่อ้าง settings_masters ก่อนอนุญาตใช้ ไม่มีการรันงานเหล่านี้ในรอบนี้ |

S/settings-postgres.ts:22,67,85 และ S/purchasing-postgres.ts:377–440 มีทาง development เดิมที่อ้าง inventory_sandbox ไม่ใช่ฐานของ pilot ไม่ได้เชื่อมต่อ ต้องไม่ใช้เป็น fallback ข้อมูล Inventory ที่มาจาก ledgerContext เป็นคนละแหล่งกับ settings_masters จึงไม่ถือเป็น mapping

## แผนที่เสนอสำหรับ 6.1B–6.1D

1. **6.1B อนุมัติ ownership และ permission** กำหนดผู้รับรองรายบริษัทและรายโรงงาน ตรวจ Site ที่ใช้ร่วมกัน กรณีไม่มี parent และสิทธิ์ดู inactive แยกการอ่านรายการกับการเลือกใช้เอกสาร อนุมัติ membership และ operation ก่อน UI
2. **6.1B เลือก schema** แนะนำ scoped storage แยกสำหรับ Site และ Warehouse หากจำเป็นต้องอยู่ร่วมกับ Legacy เพราะ global PK, UNIQUE, lookup และการโหลดทั้งตารางทำให้การเพิ่มแถวใหม่ในตารางเดิมเสี่ยงรั่ว การ expand ตารางเดิมทำได้ต่อเมื่อเปลี่ยนทุก reader/writer, cache และ document lookup ให้ตรวจ owner ได้พร้อมกัน ห้ามยก fixture เป็นตารางถาวรทันที
3. **6.1B เตรียมแบบ** รักษา ID และ version เดิม เก็บหลักฐาน mapping พร้อม source namespace, ref และเวลาตัดยอด ใช้ FK และ unique แบบ pilot เพิ่มการคุมชื่อ/alias ภายใต้ transaction และการตรวจ parent inactive เมื่อเขียน กำหนด RLS จริงโดยอิง permission ที่อนุมัติ ตรวจแยกบริษัท งานเบื้องหลัง และผู้ใช้หลายโรงงาน
4. **6.1B ทดสอบก่อนขออนุมัติ** ทดสอบ conversion บนข้อมูลสังเคราะห์ก่อน แยก conflict ทั้งกลุ่ม ทดสอบ rollback, stale version, การเปลี่ยนผู้ใช้, ชื่อซ้ำ alias และเอกสารประวัติ กำหนดเกณฑ์ยอดตรงทุกโรงงานและไม่มี unresolved record ในชุดที่จะเปิด ประเมินผลกระทบ เลือก migration ID เมื่อยืนยันฐาน, 0032/33, role, history, backup/PITR และ recovery แล้วเท่านั้น
5. **6.1C–D ภายหลัง** ปิด legacy access ทุกทางก่อน onboarding หยุดเขียนเฉพาะกลุ่มในช่วงตัดยอด โอนครั้งเดียวและตรวจ count, checksum และ reference โดยยังไม่มี dual-write สลับ reader และ writer ให้มีแหล่งจริงเดียว เก็บ legacy แบบอ่านเพื่อ reconciliation ที่จำกัดสิทธิ์จนผ่านการตรวจ จึงค่อยเสนอเลิกใช้ storage เดิม หากยังไม่เริ่มเขียนใหม่ให้ย้อน routing หลังตรวจยอด หากเริ่มแล้วให้หยุดเขียนและ forward-fix ตาม delta ที่ตรวจแล้ว ห้ามย้อนทับหรือทิ้งข้อมูล

## หลักฐานคำสั่ง

```powershell
./scripts/test-factory-preview.ps1 -MasterPilot
# selector ภายใน runner เท่านั้น
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-master-pilot.integration.test.mjs
node --test --test-isolation=none --test-name-pattern="all master fixtures|parent/reference types|rename/disable|only exact explicit" scripts/internal-masters.unit.test.mjs
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-master-pilot.json
node_modules/.bin/eslint.cmd src/server/factories/master-pilot.ts scripts/fixtures/master-reconciliation.mjs scripts/factory-master-pilot.integration.test.mjs
git diff --check -- scripts/test-factory-preview.ps1
```

PASS PostgreSQL 15/15 และ Legacy 4/4, scoped tsc และ ESLint ผ่าน git diff --check เตือนเฉพาะ LF/CRLF รอบสุดท้าย backend PID 51376 max=1 อ่านแบบไม่ใส่ predicate เห็นเฉพาะ A จำนวน 5 แถว อ่านคลัง B ได้ 2 รายการ นอก context เห็น 0 ทั้ง commit และ rollback ไม่มีค่า GUC ค้าง ทดสอบ non-owner, ไม่มี superuser/BYPASSRLS, เขียนไม่ได้, permission ถูกถอน, context ปลอม, DB offline และการแยกตาราง Legacy จริงใน disposable ผ่านแล้ว คลัสเตอร์ถูกล้างหลังทดสอบ

รอบแรกพบ CREATE TABLE ที่ไม่ระบุ schema ขณะ search_path เริ่มที่ pg_catalog แก้ด้วยชื่อ schema เต็มแล้วทดสอบซ้ำ การรัน unit แบบแยก process ติด spawn EPERM จึงใช้ selector เดิมพร้อม --test-isolation=none ตาม runner ของโครงการ ไม่มีการลด assertions

BLOCKED UI และ browser เพราะยังไม่อนุมัติสิทธิ์ ไม่มีหลักฐาน Network สำหรับหน้าใหม่ NOT RUN Firebase จริง, production migration/backfill, build, full tests/E2E, lint/typecheck ทั้งโครงการ และ deploy
