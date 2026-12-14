# Phase 6.1C · ทะเบียนสถานที่ คลัง และการอ้างอิง PR

## ทดลองบนเครื่อง

ใช้ PostgreSQL 18, Chrome และ Playwright ตาม scripts/test-factory-preview.ps1 จากรากโครงการ ปิดหน้าต่างเมื่อเสร็จ หรือรอได้สูงสุด 10 นาทีหลังจบการตรวจอัตโนมัติ

```powershell
./scripts/test-factory-preview.ps1 -MasterActions -Interactive
```

เลือกโรงงาน A เพื่อเปิดทะเบียนที่ /factory-workspace/[factoryId]/masters หรือทดลองเลือกคลังในหน้าพื้นที่ทำงาน เลือก B เพื่อทดลองเฉพาะ PR ผู้ทดสอบมี Platform Assignment แต่ไม่มี scoped admin ใน B ใช้ MAIN เพื่อเปรียบเทียบ Rice กับ Barley ปิดคลังแล้วลองตรวจซ้ำจากอีกแท็บได้ การแสดงผลเป็น snapshot ณ เวลาตรวจครั้งล่าสุด ไม่มีการจองเลข สร้างใบ PR หรือสต็อก

## ขอบเขตสิทธิ์

- read ใช้ guard และ RLS จาก 0034 บน connection อ่านอย่างเดียวตามเดิม
- manage ใช้ system factory_admin ที่ active จาก user_factory_roles ของโรงงานนั้น ตรวจสมาชิก ผู้ใช้ บริษัทและโรงงานทุกคำขอ GET masters/history คืนประวัติ 50 รายการล่าสุด POST masters รับ kind, code, name, active, parentId ส่วน PATCH masters/[masterId] รับ revision แบบสตริง, name, active, parentId ทุก mutation ตรวจ Origin และ CSRF ตาม auth-http และปฏิเสธ field ส่วนเกิน ไม่มี DELETE
- use ใช้เฉพาะ GET pr-warehouses ที่ /api/factory-workspace/[factoryId] ตัวกรอง search คืน id/code/name ของคลัง active ส่วน factoryId + id ต้องตรงกับ scope และค้นซ้ำเพื่อสร้าง snapshot จากฐาน ตรวจ PR ผ่านบทบาทรายโรงงานและ factory_modules ห้ามใช้ผลตรวจนี้แทนสิทธิ์สร้าง PR หรือตรวจคลังตอนบันทึกจริง
- ทั้งหมดใช้ session เดิมและเงื่อนไข global role ของ login เท่านั้น ทุก operation ตรวจสิทธิ์ใหม่ ไม่มี global fallback การถอนมีผลในการตรวจครั้งต่อไป ไม่มีการรับประกันตัดสิทธิ์กลาง transaction ตัวจำลอง Firebase อยู่ในสำเนาแอปทดสอบเท่านั้น
- factory-transaction.ts ผูก business policy กับฐาน production และ module grant จึงใช้ส่วนติดตั้ง context ร่วมกันใน transaction-context.ts โดย master-actions.ts คุมวงจร transaction บน client ทดสอบเฉพาะคำขอ ตรวจ cluster สุ่ม ชื่อฐาน loopback role และ RLS ก่อนเริ่มและใน transaction เดียวกัน ปิด connection ทุกเส้นทาง ไม่มีการเปิด business policy หรือเพิ่ม pool ค่า GUC อาศัย trusted server และ parameterized SQL เสมอ
- READ COMMITTED พร้อม advisory lock ตามโรงงานก่อนตรวจ parent และ revision ทำให้การปิด Site กับการเลือกใหม่เรียงลำดับกันภายใน service นี้ คำขอใช้ revision เก่าได้ 409 กฎ active parent ใช้กับการเลือกใหม่เท่านั้น การแก้โดยตรงนอก service ไม่อยู่ในข้อตกลง lock นี้
- ใช้ master-domain ตรวจค่ากับข้อมูลโรงงานเดียวกัน สร้าง payload ฝั่ง server คงชื่อเดิมใน aliases รหัสคงที่ทั้งใน UI และ trigger คลังไม่มี Site ได้ ปิด Site ไม่แก้ลูก ยึด version, updated_at และ source_ref เป็นข้อมูลต้นทาง รายการใหม่ใช้ preview:<factory>:<id> และ version 1 ใช้ revision กับ revised_at ติดตามการแก้เฉพาะที่ เก็บ actor, scope, stable id, kind, action, เวลา และค่าก่อนหลังที่จำเป็นใน factory_master_audit แยกจากประวัติ Platform เมื่อ audit ผิดพลาด rollback ทั้งคู่ ไม่บันทึก token หรือ session
- ฟอร์มตรวจรหัสและชื่อ สถานะ และสถานที่เฉพาะคลัง ตั้งรหัสได้เมื่อเพิ่มเท่านั้น ยืนยันก่อนปิด ไม่เพิ่มช่องเลขเอกสารหรือหน้าพิมพ์ ไม่มีการแก้ไข PR เดิม

## ฐานทดสอบและ Recovery

ตรวจ data_directory, cluster_name และ schema ว่างของคลัสเตอร์ทดสอบที่ 127.0.0.1:59637 ก่อนใช้ 0001 → 0030 → 0031 → 0032 → 0033 → 0034 → 0035 ชื่อฐานชั่วคราว production ตาม guard เดิม เปลี่ยนชื่อเป็น factory_preview ก่อนใช้ UI เจ้าของใช้เตรียมและตรวจ fixture เท่านั้น บัญชี foliar_fertilizer_app ยังอ่านทะเบียนอย่างเดียว ส่วน scripts/fixtures/master-write.sql จำกัด preview_master ให้แก้ payload/revision กับเพิ่มแถวและเพิ่มประวัติเท่านั้น อ่านประวัติได้ตาม scope ส่วน preview_reference อ่านเฉพาะคอลัมน์ที่จำเป็นของคลังที่ใช้งาน อ่านสิทธิ์ประกอบได้ทั้งสองบัญชี ห้ามใช้ fixture เป็น Production migration

หาก migration ล้มเหลวให้ rollback transaction และหยุด preview ใช้ fixture ใหม่จาก runner สำหรับการทดสอบครั้งต่อไป ไม่มีการ reset ฐานเดิม Production ยังใช้ settings_masters ไม่มี dual-write การอนุมัติ 0032–0035 และ backfill ต้องแยกจากการทดสอบนี้ หากเปิดจริงภายหลังให้ตรวจ project, instance, region, database, owner, grants, migration hash, backup/PITR และทดสอบ restore ก่อน เมื่อพบข้อมูลไม่ตรงให้หยุด writer เก็บ manifest และ audit แก้ด้วย forward migration ที่อนุมัติ ห้ามเขียนย้อนหรือลบข้อมูลอัตโนมัติ

## แผน 6.1D ที่ยังไม่เริ่ม

1. ยืนยัน company/factory และ mapping รายคนกับเจ้าของ Site/Warehouse ตาม master-ownership-template.csv ปิดความเสี่ยงจากการเปลี่ยนบัญชี กู้รหัส และแก้ role ผ่าน legacy access administration ก่อนอนุญาตบัญชี scoped-only
2. ทบทวน [ตารางผู้เรียกเดิม](factory-master-workspace.md) โดยเริ่มจาก app/api/settings/masters, factory-masters.ts และ MasterDataProvider/SettingsPostgresProvider ปิด GET/POST แบบรวมสำหรับบัญชีใหม่ ย้าย read/manage และแยก cache ตามผู้ใช้ โรงงาน และ operation ทดสอบ stale response, back, export, import, jobs และ URL ตรง
3. ตรวจ pr-editor.tsx, pr-domain.ts, pr-provider.tsx และ purchasing.ts ให้ PR/PO ผูก stable ID และ factory_id กับ masterRefs ตรวจ use และสิทธิ์ operation จริงใน transaction ตอนสร้าง คัดลอก และอนุมัติ เก็บชื่อและรหัสเก่าใน snapshot ทบทวนการแก้ code ก่อนตัดสินใจ Document Number ต้องตรวจ owner ตอน reserve และ consume แยก unique key ตาม scope
4. ตรวจ inventory ต้นทางและปลายทาง รวม production-v1 และ finished-goods-orders ให้ lookup และ FK เชื่อมในโรงงานเดียวกัน ตรวจรับวัตถุดิบ เบิก QC บรรจุ ซ่อมบำรุง และไฟล์แนบ ปิดทางที่ยังอ้างอิงนอก scope
5. หลังได้รับอนุมัติจึงซ้อม backfill จาก snapshot เรียง Site ก่อน Warehouse ตรวจสองทางตาม scope, จำนวน, active, parent, source_ref, version, hash และเอกสารที่อ้างถึง หยุดเมื่อมีแถวไม่ทราบเจ้าของหรือ conflict หยุด writer ชั่วคราวและเทียบ delta รอบสุดท้าย ทดสอบ race, RLS, pool reuse และกู้คืน ก่อนขออนุมัติเปลี่ยนแหล่งจริงทีละกลุ่ม ปิด legacy writers ก่อนเปิด scoped writers เก็บข้อมูลเดิมเพื่อการตรวจสอบ

## ผลตรวจและรายการไฟล์

- MasterActions 18/18 รวม 10 compatibility, 7 integration ใหม่ และ browser 1 รอบ MasterWorkspace แบบอ่านอย่างเดียว 11/11 มี 10 เคสเดิมซ้ำ MasterPilot 15/15 และ preview unit 2/2 ไม่ข้ามการทดสอบ Scoped TypeScript, ESLint และ diff check ผ่าน มีคำเตือน line endings
- Chrome headless 158.0.8127.109 บน Next dev ตรวจ Desktop และ 375px, Keyboard, เปิดฟอร์ม กรอกรหัส ชื่อ สถานะ Parent Site แก้ชื่อหลังเพิ่ม โหลดซ้ำ ตรวจรหัสซ้ำและปิดใช้งานพร้อมยืนยัน PostgreSQL พบ WEBWH ชื่อ Web edited มี WEBST เป็น parent, active false, revision 3 ประวัติ create/update/deactivate โดย alice คำขอ PATCH revision เก่าและ POST รหัสซ้ำได้ 409 ทั้งคู่ ตรวจสลับโรงงาน A/B แล้ว w1 ที่ B ได้ 404 ไม่พบ legacy requests หรือ console/page errors ที่ไม่คาดหมาย ตรวจเปลี่ยน parent, เปิดสถานะอีกครั้ง และ concurrent writes ในระดับ service ส่วน UI ไม่ได้ทดสอบทุกลำดับของการเปลี่ยนสถานะหรือ stale dialog ด้วยมือ
- ภาพ .next/phase3-evidence/ ชื่อ master-create.png, master-manage.png, master-edit-mobile.png, master-history.png, pr-reference.png และ pr-reference-mobile.png เป็นไฟล์ท้องถิ่นชั่วคราว
- เพิ่ม migrations/0035_factory_master_revisions.up.sql, scripts/fixtures/master-write.sql, src/server/database/transaction-context.ts, src/server/factories/master-actions.ts, app/api/factory-workspace/[factoryId]/[...path]/route.ts, src/features/factory-preview/{master-editor,warehouse-reference}.tsx, scripts/factory-master-actions.{cases,browser}.mjs และ docs/factory-master-actions.md
- แก้ src/server/database/factory-transaction.ts, src/server/factories/{preview,master-pilot}.ts, src/features/factory-preview/{master-directory,workspace}.tsx, scripts/factory-preview.{browser,integration.test}.mjs, scripts/test-factory-preview.ps1 และ scripts/tsconfig.factory-master-pilot.json
- NOT RUN Interactive, Firebase จริง, full suite, build, repository-wide lint/typecheck, full E2E, production migration, backfill, restore และ deployment

## คำสั่งตรวจเฉพาะส่วน

```powershell
./scripts/test-factory-preview.ps1 -MasterActions -Browser
./scripts/test-factory-preview.ps1 -MasterWorkspace -Browser
./scripts/test-factory-preview.ps1 -MasterPilot
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.unit.test.mjs
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-master-pilot.json
node_modules/.bin/eslint.cmd src/server/database/transaction-context.ts src/server/factories/master-actions.ts src/server/factories/master-pilot.ts src/server/factories/preview.ts src/features/factory-preview/master-directory.tsx src/features/factory-preview/master-editor.tsx src/features/factory-preview/warehouse-reference.tsx src/features/factory-preview/workspace.tsx scripts/factory-master-actions.browser.mjs scripts/factory-master-actions.cases.mjs scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs "app/api/factory-workspace/[factoryId]/[...path]/route.ts" src/server/database/factory-transaction.ts
git diff --check -- src/server/database/transaction-context.ts src/server/factories/master-actions.ts src/server/factories/master-pilot.ts src/server/factories/preview.ts src/features/factory-preview/master-directory.tsx src/features/factory-preview/master-editor.tsx src/features/factory-preview/warehouse-reference.tsx src/features/factory-preview/workspace.tsx scripts/factory-master-actions.browser.mjs scripts/factory-master-actions.cases.mjs scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs "app/api/factory-workspace/[factoryId]/[...path]/route.ts" src/server/database/factory-transaction.ts scripts/test-factory-preview.ps1 scripts/tsconfig.factory-master-pilot.json
```
