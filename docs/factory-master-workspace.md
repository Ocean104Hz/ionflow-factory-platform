# Phase 6.1B · ทะเบียนสถานที่และคลัง

## ขอบเขตและการตัดสินสิทธิ์

หน้า /factory-workspace/[factoryId]/masters อยู่ในกลุ่ม factory-preview ลิงก์ปรากฏเฉพาะผู้ผ่านการตรวจที่โรงงานปัจจุบัน เมื่อไม่มีสิทธิ์จะไม่ส่งข้อมูลทะเบียน การสลับจากหน้าทะเบียนไปโรงงานที่ไม่มีสิทธิ์อ่านจะถูกปฏิเสธ เลือกโรงงานใหม่จาก /select-factory ได้ ไม่มี endpoint เขียนหรือ export

- src/features/factory-preview/page.tsx อ่าน session cookie ผ่าน Firebase verifier และส่งเฉพาะ selector กับ operation ที่กำหนดจากฝั่งเซิร์ฟเวอร์
- src/server/factories/preview.ts:31–86 ตรวจ dev/test, ไม่มี K_SERVICE, flag, cluster แบบสุ่มต่อรอบ, password, loopback:59637, factory_preview และ runtime จำกัดสิทธิ์ ใช้ client เดิมของ Preview ใน REPEATABLE READ READ ONLY ตลอดคำขอ ไม่สร้าง pool ของแอปเพิ่ม
- ใช้ prerequisite เดิมของ login ที่ต้องมี global role active แต่สิทธิ์ site_warehouse_master.read มาจาก factory_admin ที่เป็น system role และ active ใน user_factory_roles ของโรงงานที่เลือกเท่านั้น ไม่ได้กำหนด permission ผ่าน app_modules, app_role_modules หรือ app_user_roles ไม่ให้สิทธิ์จาก PR/PO, inventory, settings หรือ platform_admins ไม่ให้ use / manage
- preview.ts:136–209 ตรวจ RLS และ grants แล้วเรียก requireScopedFactoryRole ตรวจ user, company, factory, membership และ role ใหม่ใน transaction เดียวกันก่อนติดตั้ง ionflow.factory_id, ionflow.company_id, ionflow.user_id แบบ local ใช้ selectMasters จาก master-pilot.ts พร้อม scoped SQL, parameterized ID/code/filter และ parent join ที่ระบุโรงงาน ไม่มีข้อมูล personnel ใน DTO หน้าจอกรองเฉพาะรายการของโรงงานที่ผ่านสิทธิ์แล้ว การสลับโหลดเอกสารใหม่และซ่อนเอกสารเดิมก่อนเก็บประวัติ pageshow จาก bfcache จะ reload สิทธิ์ที่ถูกถอนมีผลเมื่อส่งคำขอถัดไป
- ใช้ transaction ของ Preview เพราะ factory-transaction.ts สำหรับ business operations ผูกชื่อฐาน production และ role → module ไว้ การเพิ่ม business policy ให้ settings จะขัดกับการแยกสิทธิ์ ไม่ได้เปลี่ยน factory-transaction.ts, scoped-database.ts, activation.ts หรือ readiness ของ Phase 5 ค่า GUC เป็นบริบท SQL เท่านั้น ผู้มีสิทธิ์รัน arbitrary SQL ยังอาจเปลี่ยน GUC ได้ ต้องรักษา session guard และป้องกัน SQL injection
- ความเสี่ยงก่อน Production อยู่ที่ app/api/admin/access/route.ts:71–105 และ src/server/auth/access-repository.ts:178–225,250–266 ระบบเดิมเปลี่ยนสถานะบัญชีและบทบาทส่วนกลาง ส่งอีเมลตั้งรหัสผ่าน และแก้บทบาทที่ไม่ใช่ system ได้ ไม่พบการให้ scoped admin โดยตรงจากเส้นทางนี้ แต่ต้องจำกัดการจัดการบัญชีข้ามโรงงาน การกู้บัญชี การให้สิทธิ์ global และปิด direct access ของบัญชี scoped-only ก่อนเปิดจริง

## Migration

ตรวจ working tree main ที่ 0cd41ae54a804fa04b1e8d73df2e72b5750b0b18 รักษางานเดิม ตรวจ hash 0030–33 ตรงกับเอกสาร Phase 6.1A ไม่พบเลขชนกับ 0034 ในไฟล์หรือชื่อ object ที่ตรวจ ไม่มี ledger ที่ยืนยันประวัติย้อนหลังได้ครบ

- Production PREPARED ONLY ตรวจ proxy สำหรับ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ที่พอร์ต 5433 ด้วย transaction_read_only=on พบ production, foliar_fertilizer_app และ 63 ตารางใน foliar_fertilizer พบ registry กับ membership จาก 0030–31 ยังไม่พบ platform_admins, factory_modules หรือ factory_scoped_masters ห้าม apply 0032 และ 0033 จนได้รับอนุมัติและตรวจรับตามลำดับ ไม่มี production seed, grant, DDL, DML หรือ backfill
- migrations/0034_factory_scoped_masters.up.sql SHA-256 9EF9939D655F714B90208E7FB8A68501C68A542BB4825FB040AB65ED20A3028D ใช้ BEGIN, advisory lock, ตรวจ owner และ dependencies ก่อนสร้างตาราง เฉพาะ sites และ warehouses เก็บ stable id, source_ref ที่ไม่ซ้ำ, version bigint ของต้นทาง, updated_at ต้นทาง, created_at ตอนนำเข้าและ JSONB เดิม ตรวจ id,kind,code,typeId ให้ตรงและสร้าง name,active,parent_id จาก payload ป้องกันการเปลี่ยน factory_id, id, kind, source_ref ด้วย trigger
- PK(factory_id,id), unique(factory_id,kind,id), unique index(factory_id,kind,upper(code)), FK(factory_id,parent_kind,parent_id) → (factory_id,kind,id) บังคับ parent_kind=sites เฉพาะกรณีมี parent เครื่องหมายว่างใน payload เป็น NULL ใน FK ระบบอ่านประวัติ Site ที่ปิดไว้ได้ ไม่มี write policy ใช้ ENABLE และ FORCE RLS ตรวจ active status กับ scoped system role ซ้ำ เฉพาะ SELECT ของ foliar_fertilizer_app ไม่มี PUBLIC grants
- Disposable PASS ตรวจตำแหน่ง data_directory, cluster_name และ schema ว่างบน PostgreSQL 18 ในเครื่อง สร้างฐานชั่วคราวชื่อ production สำหรับข้อกำหนดเดิมของ migration ลำดับ 0001 → 0030 → 0031 → 0032 → 0033 → 0034 แล้วเปลี่ยนชื่อเป็น factory_preview ก่อนใช้งาน UI บัญชี owner จัดการ fixture เท่านั้น ใช้ fixture เดิมของ Phase 4 เป็นกรณีลบสำหรับ global admin และ platform admin การเปิดสิทธิ์ทดสอบใช้เฉพาะ scoped assignment ฐานชั่วคราวถูกล้างแล้ว
- ก่อนดำเนินการจริงในอนาคตต้องตรวจ project, instance, environment, database, schema owner, runtime grants, migration history และ conflict, ขอบเขตข้อมูล, backup/PITR และแผนกู้คืนใหม่ พร้อมอนุมัติ 0034 ต่างหาก

## แบบยืนยันเจ้าของและผลกระทบยอด

ใช้ [master-ownership-template.csv](master-ownership-template.csv) หนึ่งแถวต่อ source_ref ที่ใช้ข้ามรอบได้ อ้างแหล่งข้อมูลพร้อมรหัสถาวร ห้ามใช้ชื่อ prefix หรือรหัส integration เป็นหลักฐาน รักษา ID/Code/Version เป็นข้อความ ป้องกันเลขใหญ่สูญเสีย precision

1. สร้าง snapshot ด้วย snapshotIdentity จาก scripts/fixtures/master-reconciliation.mjs เก็บ ref, sourceId, sourceKind, sourceCode, sourceVersion, parentSiteId และ SHA-256 ของ JSON ที่จัดลำดับ key รวม payload และเวลา ต้องใช้รูปแบบข้อมูลต้นทางเดียวกันตลอด ห้ามสร้างค่าอนุมัติใหม่จากข้อมูลล่าสุดระหว่าง import
2. ผู้ตรวจระบุ company และ factory เป็น UUID, approved, reviewer, reviewedAt แบบ ISO และ proof อ้างอิงหลักฐานอนุมัติที่ตรวจย้อนหลังได้ ต้องยืนยันตัวผู้อนุมัติและความถูกต้องของหลักฐานภายนอกด้วย Template เป็นแบบรวบรวมข้อมูล ไม่ใช่กลไกอนุมัติหรือ endpoint นำเข้า
3. แปลง approved เป็น boolean จากค่า true ที่ยืนยันแล้ว เรียก reconcileApproved(db,source,approvals) ด้วยรายการอนุมัติจากแหล่งที่เชื่อถือได้ ตรวจ registry จริง, parent ภายในโรงงาน, ชนิด, ชื่อ/alias, รหัส, version, hash และรายการหายไป พักรายการที่ไม่ผ่าน ห้ามกำหนด default factory ห้ามถือว่าค่า proof ที่กรอกเพียงอย่างเดียวพิสูจน์เจ้าของ
4. Fixture 15 แถว ผ่าน 8 แถว ไม่ทราบเจ้าของ 1 รหัสชนกัน 2 อ้างอิงผิด 3 payload ผิด 1 ตรวจซ้ำได้รายงานเดียวและฐานมี 8 แถว ทดสอบแยกแก้ version และ payload ตรวจพบ changed 2 รายการ ลบจาก snapshot พบ missingSource 1 และเมื่อ Site ไม่ผ่าน Warehouse ที่อ้างถึงจะไม่ผ่านด้วย ไม่อ่านข้อมูลธุรกิจ Production

## แผนย้ายและการกู้คืน

| ขั้น | เงื่อนไข |
|---|---|
| Expand | หลังอนุมัติสร้าง storage โดยยังให้ settings_masters เป็น System of Record เดียว ตรวจ RLS, FK, สิทธิ์ runtime และการปิด Legacy ที่กำหนดไว้ |
| Backfill | หลังยืนยันบริษัท โรงงาน สมาชิก และหลักฐานรายแถวแล้ว ใช้ snapshot ที่อนุมัติ เรียง Site ก่อน Warehouse เก็บ manifest, mapping และ hash แยกจากระบบเขียน ห้ามให้สองฝั่งแก้ไขพร้อมกัน ไม่มี dual-write |
| Validate | ตรวจ count แยก factory/kind/active และเปรียบเทียบสองทิศทางด้วย source_ref, stable ID, version, code, parent, payload hash, วันที่ และ reference snapshots ต้องไม่มี conflict ค้างในชุดที่จะเปิด ตรวจสิทธิ์ข้ามโรงงาน RLS และ transaction ซ้ำ |
| Cutover | หยุดเขียนเฉพาะชุดนี้ชั่วคราว อ่าน snapshot ใหม่เทียบกับ manifest รวมแถวใหม่ เปลี่ยน หายหรือ owner เปลี่ยน หยุดสลับเมื่อพบส่วนต่าง ให้ผู้ดูแลอนุมัติ delta และตรวจซ้ำจนตรง ปิดทุกทางอ่านเขียนเดิมก่อนเปิดโรงงานใหม่ เปิด scoped storage เป็นแหล่งจริงเฉพาะชุดที่ผ่านแล้ว |
| Contract | ปิด legacy writer ของสอง kind และงานซิงก์ที่เกี่ยวข้อง เก็บข้อมูลเดิมเพื่อ audit ตามนโยบาย ไม่ลบอัตโนมัติ ตรวจ log และจำนวนหลังสลับ |

ก่อน commit ใช้ rollback หาก expand เสร็จแล้วและยังไม่เปิดเขียน ให้ปิด gate และคงเส้นทางเดิมหลังตรวจความตรงกัน หากเริ่มเขียนฝั่งใหม่แล้วให้หยุดเขียน เก็บ delta และ forward-fix ด้วย migration ที่อนุมัติ ตรวจ restore/PITR แบบแยกก่อนตัดสินใจกู้ ห้ามย้อนทับข้อมูลใหม่หรือ reset

## Caller ที่ต้องย้ายหรือปิด

| Caller | Read path | Write path และ Authorization |
|---|---|---|
| app/api/settings/masters/route.ts:26–41 และ src/server/factory-masters.ts:7–70 | เลิกอ่านทุก kind และ personnel รวม แยกผู้ใช้ตามสมาชิก | ปิด GET/POST เดิมสำหรับ scoped-only ตรวจ manage, version และ owner ตอนเขียน |
| src/components/factory/use-settings-postgres.ts:37,92,110 และ src/features/master-data/master-provider.tsx:17–25 | แยก cache ตามผู้ใช้ โรงงาน kind และ operation ยกเลิก stale requests | เลิก save ผ่าน global snapshot ผูกสิทธิ์กับ server และ remount ตอนสลับ |
| src/server/document-number/service.ts:62–70,159–161 | อ่านเฉพาะคลังที่ใช้ได้ใน scope ของเอกสาร | ตรวจ use ตอนจองและ consume เลข ผูกเลขและช่วงเวลาเข้ากับโรงงาน |
| src/server/purchasing.ts:137,162,226,268,275 | PR/PO เลิก loadMasters ทั้งชุด ตรวจคลังและ PR ต้นทางในโรงงาน | ตรวจ use และ FK ของใบอ้างอิงตอน copy, save, approve โดยใช้ transaction เดียว |
| src/features/inventory/inventory-operations-provider.tsx และ app/api/stock/_lib/stock-unit-master.ts:147,432 | แยก ledger จำลองออกจากรหัสคลังจริง ตรวจรายการต่อโรงงาน | ตรวจการเคลื่อนไหวทั้งต้นทางและปลายทาง แยกทางสร้าง units ตรวจ import/export และไฟล์ |
| src/server/production-v1.ts:42,382 และ src/features/product-production-orders-v1/workspace.tsx:417 | ตรวจสถานที่ BOM และตัวเลือกใน scope เดียวกัน | ตรวจ use ซ้ำตอนสั่งผลิตและรับยอด ห้ามเชื่อชื่อที่ส่งจาก UI |
| src/server/finished-goods-orders.ts:63–66 | แทน direct SQL ด้วย scoped location lookup พร้อม scope ของหน่วยตามเจ้าของ | ตรวจ Site เมื่อบันทึกและเก็บ snapshot เดิม |
| src/features/master-data/master-domain.ts:182–240 และ internal-references.ts | ค้น ID/alias ภายใน owner เท่านั้น รวมหน้าพิมพ์และ export | รักษาชื่อในเอกสารเก่า ตรวจการเปลี่ยน reference ใหม่และ active status ไม่แก้ประวัติ |
| รับวัตถุดิบ เบิก QC บรรจุ และซ่อมบำรุง | ตรวจจุดเรียกเพิ่มตาม [รายการ Phase 6.1A](factory-master-pilot.md) | ปิด direct URL/API, action, job และ download ที่ยังไม่ตรวจสิทธิ์ตามโรงงานก่อนเปิดจริง |

## การทดสอบและวิธีทดลอง

```powershell
./scripts/test-factory-preview.ps1 -MasterWorkspace -Browser
./scripts/test-factory-preview.ps1 -MasterPilot
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.unit.test.mjs
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-master-pilot.json
node_modules/.bin/eslint.cmd src/server/factories/master-pilot.ts src/server/factories/preview.ts src/features/factory-preview/master-directory.tsx src/features/factory-preview/page.tsx src/features/factory-preview/workspace.tsx scripts/factory-master-workspace.browser.mjs scripts/factory-master-workspace.cases.mjs scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs scripts/fixtures/master-reconciliation.mjs "app/(factory-preview)/factory-workspace/[factoryId]/masters/page.tsx"
git diff --check -- scripts/test-factory-preview.ps1 scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs src/features/factory-preview/page.tsx src/features/factory-preview/workspace.tsx src/server/factories/preview.ts
```

Runner ใช้ node --conditions=react-server --experimental-transform-types --test --test-isolation=none ตามด้วย scripts/factory-preview.integration.test.mjs หรือ scripts/factory-master-pilot.integration.test.mjs ตาม switch ห้ามรัน integration โดยไม่มีคลัสเตอร์ชั่วคราว

PASS 11/11 ใน MasterWorkspace รวม compatibility 4, scoped master 6 และ browser 1 ข้อ อีก 15/15 ใน MasterPilot เดิม และ preview unit 2/2 รวม 28/28 ไม่มี skip TypeScript และ ESLint เฉพาะส่วนผ่าน git เตือน LF/CRLF เท่านั้น ในการตรวจครั้งแรกคำสั่งเขียนที่คาดว่าจะถูกปฏิเสธทำให้ pg.Pool ปลด connection จึงย้ายการทดสอบคำสั่งเขียนไปหลังตรวจ PID โดยคง assertion ทั้งหมด รอบสุดท้าย backend 45244 คงที่ผ่าน commit และ rollback และนอก transaction เห็น 0 แถว

Chrome Headless 158.0.8127.109 ใช้ Firebase verifier จำลองในสำเนาแอปทดสอบเท่านั้น ข้อมูลจาก PostgreSQL จริง ตรวจโรงงาน A และ B รหัส MAIN ได้ Rice และ Barley ตามลำดับ ค้น Barley ใน A ไม่พบ ตรวจแป้นพิมพ์ ตัวกรอง inactive โรงงานว่าง และถอนสิทธิ์ก่อน back/direct URL ไม่พบ Legacy API หรือ console/page error ภาพใน .next/phase3-evidence/master-sites.png, master-warehouses.png และ master-mobile.png

ตรวจชื่อพารามิเตอร์จาก Get-Command แล้ว ทดลองด้วยคำสั่งด้านล่างบนเครื่องที่มี PostgreSQL 18, Chrome และ Playwright ตาม harness เมื่อการทดสอบจบจะกลับไปหน้าเลือกโรงงาน เลือก A หรือ B แล้วเปิดทะเบียนสถานที่และคลัง ปิดหน้าต่างเมื่อเสร็จหรือรอเวลาทดลองสูงสุด 10 นาที

```powershell
./scripts/test-factory-preview.ps1 -MasterWorkspace -Interactive
```

NOT RUN โหมด Interactive แบบมีหน้าต่าง, Firebase จริง, full build/test/E2E, ตรวจทั้งโครงการ, restore และ deploy ไม่เปลี่ยน Production หรือเริ่ม 6.1C
