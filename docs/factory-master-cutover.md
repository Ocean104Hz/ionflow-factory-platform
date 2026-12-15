# Phase 6.1D — ซ้อมสลับทะเบียน Site และ Warehouse

ตรวจบน codex/factory-core ที่ 391074d เท่านั้น main ที่ 7a907a2 มีงานอีก 12 commit ไม่ได้รวมเข้ามา ข้อค้นพบด้านล่างเป็นหลักฐานจาก source ของ branch นี้และ PostgreSQL 18 ชั่วคราว ไม่ยืนยันว่า release ที่รันจริงมี code ตรงกัน

## Consumer Migration Matrix

บรรทัดอ้างอิงตามไฟล์ใน working tree รอบนี้ L หมายถึงเส้นทาง Legacy ที่ใช้กับแอปจริงได้ตามโค้ด D หมายถึง Development เท่านั้น T หมายถึง Disposable Rehearsal และ UI หมายถึงพบใน presentation หรือ state โดยยังไม่ยืนยันการเขียนจริง M คือ foliar_fertilizer.settings_masters และ S คือ factory_scoped_masters คำว่า global หมายถึง gate เดิมที่ไม่ได้ตรวจ factory_id ห้ามใช้เป็นสิทธิ์ของโรงงาน

| หลักฐาน | Module / Environment / การใช้งาน | แหล่งข้อมูลและกฎปัจจุบัน | ขอบเขตสิทธิ์และสิ่งที่ต้องย้าย | ความพร้อม |
|---|---|---|---|---|
| src/server/auth/server-auth.ts:15–30, src/server/auth/access-repository.ts:85–117, app/(factory)/layout.tsx:36–48 | L Login และ providers R | Firebase session → app_users และ global roles จากนั้น mount providers ร่วม | เพิ่ม approved entitlement ก่อนเข้า layout และทุก handler แยกจาก assigned factory | BLOCKED |
| app/api/settings/masters/route.ts:24–46, src/server/factory-masters.ts:7–70 | L Settings R/W | GET M ทุก kind และ personnel, POST upsert ตาม id ตรวจ version และ master-domain, advisory lock 20261125/1 | GET ใช้ login เดิม POST global admin และ Origin/CSRF ต้องแยก 2 kind ออกจาก snapshot และห้าม direct write รวม | T ทดสอบ guard เท่านั้น |
| src/components/factory/use-settings-postgres.ts:37,92,110, src/features/master-data/master-provider.tsx:17–25, master-select.tsx:24 ในโฟลเดอร์เดียวกัน | L UI R/W | state จาก M รวม personnel, capture/retain reference ด้วย used ref | Legacy อาศัย layout และ API ต้องยกเลิก request เดิมและแยก cache ตาม user/factory/operation | S ใช้ Provider ใหม่เฉพาะ Preview |
| src/server/settings-postgres.ts:26–53,67–88 | D Settings R/W | inventory_sandbox.settings_masters มี name, parent_id และ type_id แยก ตรวจ NODE_ENV/flag/target | ห้ามนำ writer และ lock ของ sandbox ไปใช้กับ M | แยก |
| app/api/settings/branding/route.ts:14–20,35–55, src/components/factory/branding-provider.tsx:29,46 | L Branding R/W | factory_branding singleton เดิม GET ก่อน login, POST admin | รักษา login branding จนออกแบบ public DTO จำกัดข้อมูล ป้องกันการเข้าตรงโดย scoped-only | T ทดสอบปฏิเสธ |
| app/api/admin/access/route.ts:20–27,62–115, src/server/auth/access-repository.ts:173–266, src/components/factory/user-settings.tsx:113,196 | L Access R/W | lookup บัญชี Firebase ที่ยืนยันแล้วโดย email, upsert ด้วย UID, สถานะ, global assignments, reset email, แก้ role/module ที่ไม่ใช่ system ไม่พบการสร้าง Firebase account โดยตรงใน handler | global admin อาจกระทบบัญชี privileged หรือ role ร่วม ต้องตรวจ target ตาม UID จริงและ lock ชุดผู้ใช้/role ที่ได้รับผลกระทบก่อน side effect | T ปฏิเสธทุก mutation |
| app/api/purchasing/route.ts:10–40, src/server/purchasing.ts:47–49,90–103,137–153,201–243, src/features/purchase-requisitions/pr-editor.tsx:57–80,140–148 และ pr-domain.ts:44–51,322–329,367–376 | L PR R/W | M active warehouse code ถ้ามี, submit ต้องมีคลัง, purchasing_documents.payload เก็บ warehouseName และ masterRefs, copy จองเลข | session + global module และ role สำหรับอนุมัติ ต้องตรวจ use ใน transaction ของ save/copy/submit และผูก source PR กับ factory | T reference เท่านั้น |
| src/features/purchase-orders/po-workspace.tsx:39–49, po-form.tsx:32–43, src/server/purchasing.ts:159–167,264–282 | L PO R/W | M active warehouse_code + warehouse_name และ supplier snapshot การอ้าง PR ตรวจ code และ item ID | purchase_orders และ role ตาม action ต้องผูก PR/line/PO กับโรงงานเดียวกัน เพิ่ม stable warehouse ID ก่อนใช้จริง | BLOCKED |
| src/server/purchasing-postgres.ts:316–349,381–396,421–431 | D PR/PO R/W | inventory_sandbox PR draft อาจไม่มี ID ถ้ามีต้องตรง ID/code/name ใต้ active Site ทุกสถานะ นอก draft ต้องมี authoritative refs ส่วน PO ต้องจับคู่ code/name แบบไม่สนตัวพิมพ์และมี active Site | adapter development เท่านั้น ทดสอบกฎ Site กับ stable ID แบบเข้มขึ้น ไม่สรุปเป็นกฎ L | T เฉพาะ reference |
| src/features/master-data/internal-references.ts:6–14, master-domain.ts:182–240, src/features/purchase-requisitions/pr-detail.tsx:64, pr-print.ts:67, src/features/purchase-orders/po-preview.tsx:12 | L/UI ประวัติ พิมพ์ และ export R | document payload และชื่อ/รหัส ณ วันทำรายการ | ตรวจสิทธิ์เอกสารก่อนอ่าน snapshot ห้าม resolve ด้วย code ล่าสุด เอกสารขาด owner หรือ stable ID เข้า unresolved ห้าม copy โดยไม่ตรวจใหม่ | รอ document scope |
| app/api/document-number/route.ts:9–34, src/server/document-number/service.ts:20–21,62–81,130–177,183–189,257–262 | L Numbering R/W | M active code + document_number_* และเลขในเอกสารเดิม | module + role บางชนิด ต้องตรวจสิทธิ์ reserve/consume แยกจาก use | BLOCKED |
| src/features/inventory/inventory-operations-dialog.tsx:95–139, inventory-history.tsx:84,403–425, src/lib/mock-data/inventory-ledger.ts:17–18, src/server/inventory/inventory-repository.ts:9–22, src/server/factory-authorization.ts:68–85 | UI / mock และ adapter สินค้าคงคลัง R/W | code และ siteIds ใน tenant/organization context ยังไม่ยืนยัน adapter Production | รักษา inventory.read และสิทธิ์ movement ตรวจ origin/destination กับ mapping ของ siteIds ห้ามแปลง Site เป็น Factory อัตโนมัติ | รอ Inventory |
| app/api/stock/_lib/stock-unit-master.ts:147,432, src/server/fertilizer-powder-mixing/mixing-service.ts:223, src/server/production-v1.ts:42,382 | L Stock/BOM/Mixing R/W | M units และ materials, BOM รวมข้อมูลจาก loadMasters ไม่พบข้อกำหนดว่าต้องมี Parent Site ใน queries นี้ | แยก query เฉพาะ kind ที่จำเป็น กำหนด owner ของ unit/material ก่อนเปลี่ยน API | รอ module |
| src/features/raw-material-receiving/receiving-header.tsx:352,470–472, src/server/warehouse-documents.ts:61–65, src/features/material-issues/material-issue-header.tsx:60 | L/UI รับเข้าและเบิก R/W | Location กับ warehouseCode ใน header อ้างอิง master/PO | ตรวจคู่ Site, Warehouse, PO ก่อนการบันทึก รับเข้า และเบิก ตรวจ import ซ้ำ ฝั่ง server | BLOCKED |
| src/features/product-production-orders-v1/workspace.tsx:417, src/server/production-v1.ts:291, src/features/production-receipts-v1/production-receipt-v1-workspace.tsx:188, src/features/packing-summary/packing-summary-workspace.tsx:181 | L/UI ผลิต รับผลิต บรรจุ R/W | เลือก sites ด้วย location ตรวจค่าว่างและอ้าง order | บังคับ scoped Site และ composite FK กับ order/receipt ก่อนบันทึกและพิมพ์ | BLOCKED |
| src/server/finished-goods-orders.ts:63–70, src/features/finished-goods-orders/finished-goods-order-workspace.tsx:68 | L Finished Goods R/W | query M ด้วย active Site ID และ unit IDs เก็บ locationName แล้ว consume เลข | ตรวจ scope ของ location ก่อน consume ใน client เดียว แยกหน่วยตาม owner | รอ Numbering |
| src/features/production-quality/production-quality-form.tsx:342, src/features/raw-material-inspections/raw-material-inspections.tsx:131,761, src/features/repair-requests/repair-ui.tsx:13–14 | UI QC/ซ่อม R | productionSite โดยตรง ที่เหลือใช้ shared master provider เช่น equipment/personnel | ตรวจประเภทที่ต้องใช้จริงและสิทธิ์แยกก่อนโหลดเอกสาร/ดาวน์โหลด ไม่สรุปว่าทุกหน้าใช้คลัง | UNVERIFIED ฝั่งจัดเก็บ |
| app/api/internal/hub/v1/[action]/route.ts:12, src/server/sales-hub/outbox.ts:9–16 | L internal job / Integration R/W | hub_events และ envelope ไม่พบการอ่าน M โดยตรงใน worker นี้ | คง Sales Hub contract ตรวจ owner ของ origin document ในระบบก่อน enqueue, ส่งซ้ำ, export และ worker อื่นที่รับ ID ต้องตรวจ scope ของ service principal | UNVERIFIED งานนอก repo |
| src/server/factories/master-reference.ts:1–100, src/features/factory-preview/scoped-provider.tsx:13–70 | T master directory กับ PR selector R | S ผ่าน session, membership, role, module policy และ RLS | ไม่มีการเขียนเอกสารหรือเรียก provider ชุด L | PASS เฉพาะ T |

## ขอบเขตการป้องกัน

เส้นทางจริงของ Settings Masters, Branding และ Admin Access จะเข้าทางซ้อมเฉพาะนอก production เมื่อ TEST_CUTOVER=1 ไม่รับค่าจาก request เพื่อเปิดโหมดนี้ legacy-boundary.ts ตรวจ environment, cluster ต่อรอบ, loopback:59637, database factory_preview, role preview_legacy ที่อ่านอย่างเดียว, UID จาก session, active user และ entitlement ราย operation ก่อนอ่านข้อมูล ไม่ให้ global admin หรือการไม่มีสมาชิกเป็นสิทธิ์ Legacy ผู้มีสองสิทธิ์ยังต้องตรวจแยกทุกคำขอ ทางซ้อม GET ส่งเฉพาะข้อมูล fixture โดยไม่รวม personnel จึงยังไม่ใช่การย้ายสัญญา response ของ provider เดิม

protected_users รวม platform_admins, สมาชิก และผู้ได้รับ entitlement รวมแถวที่อาจกลับมาเปิดใหม่ ตรวจ id, UID, email, assignment IDs, system roles และบทบาทที่มีผู้ใช้ร่วมกันก่อนการดำเนินการ ชุดซ้อมปิดการเขียน Legacy ทั้งหมด รวมกรณีไม่ทราบผลกระทบ จึงไม่ทดสอบการอนุญาตแก้บัญชีจริง การป้องกันนี้ยังไม่ได้เปิดใช้ใน Production และไม่มี API แต่งตั้ง Platform Admin การอนุญาตในอนาคตต้องตรวจ Firebase identity ที่ resolve จาก server, ตรวจ target และบทบาทใหม่และเดิมพร้อม lock ใน transaction, แยกสิทธิ์ reset และบันทึก audit

หน้าทะเบียนใช้ loadPreview อ่าน Site และ Warehouse โดยตรงจาก S เดิม ScopedProvider ใช้ key จาก hash ของ verified UID และ factory เพื่อ reset และยกเลิก fetch เมื่อออกจากหน้า Header x-workspace-view ใช้ตรวจ mismatch ได้อย่างเดียว ไม่ให้สิทธิ์ การเพิกถอนตรวจเมื่อมีคำขอใหม่ ไม่มี push revocation ไปยังหน้า idle การค้นหาใช้ abort และ reset snapshot เมื่อแก้ query ไม่มีการ fallback ไป M

สัญญา reference ใช้ factoryId, id, kind, code, name, value, revision และ site ซึ่งมี id/code/name/active/revision ภายใต้ factory เดียวกัน อนุญาตคลังไม่มี Site ในทะเบียนและ selection เดิม กฎ sandbox-pr และ sandbox-po ใช้เฉพาะ test process คลังต้อง active และมี active Site ใน scope ส่วน PR draft ที่ยังไม่เลือกคลังไม่ต้องเรียก resolver การตรวจ PO อ้าง PR จริงต้องตรวจ allocation และ line ในโรงงานเดียวกันเพิ่ม ก่อนใช้ในเอกสารใหม่ต้อง resolve ใหม่ภายใน transaction ที่เขียนเอกสารเสมอ historicalWarehouse ใช้กับเอกสารที่ผ่านสิทธิ์แล้วเท่านั้น validateCopy เปรียบเทียบ revision และตัวตนของคลังและ Site หลังการ lookup ใหม่ ค่าที่ใช้ต่อมาจาก server เท่านั้น ไม่แก้เอกสารเก่าย้อนหลัง

## Document Numbering

migrations/0016_document_numbers.up.sql:9–39 ใช้ PK counter (document_type,period_key,scope_key) และ FK จาก reservation ไป counter พร้อม unique (document_type,document_no), (document_type,period_key,scope_key,sequence) และ (document_type,used_document_id) ส่วน 0018_document_number_warehouse.up.sql:5–6 เพิ่ม warehouse_code ปัจจุบัน service.ts:167–170 เขียน scope_key เป็นค่าว่าง การใส่รหัสคลังในรูปแบบเลขไม่สร้างขอบเขตสิทธิ์

ต้องอนุมัติว่าประเภทใดใช้เลขร่วมตามกฎหมายหรือสัญญาภายนอกก่อนเปลี่ยน unique key สำหรับเลขแยกโรงงานให้ผูก factory_id กับ settings, counter, reservation, idempotency, used document และ unique ของตารางเอกสารรวม purchasing_documents ที่ยัง unique (kind,lower(document_no)) ตรวจ active warehouse ID ใน factory เมื่อ reserve และ consume ตรวจ expiry, actor, type, period, sequence, prefix และรหัส snapshot ซ้ำ เก็บ scope_key สำหรับมิติเลขที่อนุมัติเท่านั้น ปิดช่องว่างของ copy, retry, เลขค้าง และ historical collision ก่อนเปิด ไม่ได้เรียกบริการจองเลขในรอบนี้
## ผลซ้อมและ Recovery

ใช้ PostgreSQL 18 ที่ 127.0.0.1:59637 ตรวจ temporary data directory, cluster name สุ่ม, owner, schema ว่างและฐานทดสอบก่อนใช้ migration ตามลำดับ 0001 → 0002_factory_settings → 0030_company_factory_foundation → 0031_factory_membership → 0032_factory_management → 0033_factory_module_configuration → 0034_factory_scoped_masters → 0035_factory_master_revisions ชื่อฐานชั่วคราว production เป็นเงื่อนไขของ migration เดิม จากนั้นเปลี่ยนชื่อเป็น factory_preview ก่อนติดตั้ง scripts/fixtures/master-cutover.sql ไม่สร้าง 0036 ไม่มี fixture ใดเป็น Production migration ไม่มี ledger ย้อนหลัง

| ขั้น | หลักฐานจาก scripts/factory-cutover.cases.mjs |
|---|---|
| ก่อนย้าย | M ใช้ DDL จริง 0002 มี 3 Site และ 5 Warehouse และอีก 13 kind อย่างละหนึ่งแถว จัดรหัส B ให้ไม่ขัด UNIQUE(kind,code) ของ M สร้างคลัง MAIN ซ้ำข้ามโรงงานหลัง cutover เท่านั้น |
| ตรวจ mapping | ใช้ snapshotIdentity และ reconcileApproved กับคอลัมน์ใน master-ownership-template.csv เทียบ version แบบ string, SHA-256, company และ owner ที่อนุมัติ พบกรณี missing, unmapped, wrong owner, เปลี่ยน payload, เปลี่ยน version, code ซ้ำ 2 และ parent ผิด 3 ใน negative fixtures ไม่มี default owner |
| Restart | ตัด connection ของ importer หลัง insert 3 Site ก่อน Warehouse เห็น target 0 จาก connection อื่น จากนั้น restart การนำเข้า 8 และรันซ้ำเพิ่ม 0 เป็นการทดสอบ process/connection interruption ไม่ได้ restart PostgreSQL ทั้ง instance |
| Validate | เปรียบเทียบ source_ref, id, factory, kind, code, JSONB, source version, timestamp ละเอียดถึงไมโครวินาทีและ revision 1 ครบสองทิศทาง Missing / unexpected / conflict = 0 / 0 / 0 แถวที่มีการแก้ใหม่กว่าไม่ถูกเขียนทับ |
| ก่อนสลับ | scoped reader และ writer ยังปิด ทดสอบ source drift ก่อน final และพบ conflict ยกเลิก transaction ระหว่างเปลี่ยน state แล้วยังเป็น legacy ทดสอบสลับกลับได้เมื่อไม่มี target mutation และ reconciliation ยังตรง |
| Fence | LOCK TABLE แบบ SHARE ROW EXCLUSIVE บน M, S, audit และ SHARE บน registry ขณะตรวจรอบสุดท้าย พร้อม state row FOR UPDATE พบคำสั่ง UPDATE ของ foliar_fertilizer_app รอจริงใน pg_locks เมื่อ commit trigger ตรวจ state ด้วย FOR SHARE แล้วปฏิเสธ SQLSTATE 42501 ป้องกันเปลี่ยนชนิดทั้งขาเข้าและขาออก Runtime ไม่มี TRUNCATE ส่วน UPDATE อีก 13 kind ผ่าน 13 แถว |
| หลังสลับ | scoped reads ต้องผ่าน restrictive policy และ guard ตาม state ตาราง M ยังอยู่แต่ legacy adapter ส่งกลับ 13 แถว ห้าม scoped-only เข้าตรง ทดสอบ PR/PO และตรวจ purchasing_documents ว่าง |
| หลังเขียน | เพิ่มคลัง B หนึ่งรายการ แก้ชื่อและปิด w1 ใน A ถึง revision 3 ประวัติ A มี 2 events และ snapshot เดิมยังเป็น Rice ตรวจพบ conflict 1 กับ unexpected 1 ห้าม recovery กลับ M และห้าม replay backfill S ยังคงเป็นแหล่งเขียน |

ขอบเขตของ fence ครอบคลุม DML ในตาราง fixture ภายใต้สิทธิ์ที่ทดสอบ ไม่ครอบคลุมเจ้าของที่ปิด trigger ได้, replication, งานภายนอก หรือ operator ที่เปลี่ยน DDL ไม่มีการใช้ advisory lock ฝั่งแอปอย่างเดียว ไม่ได้ปิด direct SQL SELECT ของ role เดิมบน M และไม่ได้ย้าย consumer ทุกตัว จึงยังห้ามเปิด Production

ถ้าล้มเหลวก่อน commit ให้ยกเลิกทั้ง transaction ตรวจสถานะจาก connection ใหม่ แยกแถว conflict และขออนุมัติ manifest ใหม่ก่อน retry ห้ามลบเป้าหมายเพื่อให้ผ่าน ถ้าสลับแล้วและไม่มี target mutation ให้ปิดทางเข้า ล็อกใหม่และตรวจเทียบสองทิศทางพร้อม audit ก่อนกลับ ถ้าเขียน S แล้วให้หยุด writer ที่เกี่ยวข้อง รักษา S กับ audit เป็นหลัก ทำ forward-fix พร้อมตรวจ diff และทดสอบใหม่ การย้อนข้อมูลต้องมีแผน reverse reconciliation ที่อนุมัติและแก้ปัญหารหัสซ้ำข้ามโรงงานก่อนเสมอ

## Production readiness สำหรับ ionflow-data-prod / asia-southeast3 / ionflow-central-postgres / production / foliar_fertilizer

| รายการ | สถานะ | หลักฐานที่ยังต้องมี |
|---|---|---|
| Canonical Company และ Factory | BLOCKED | รหัส ชื่อ UUID และผู้รับรองของทั้งสองระดับ |
| Platform Admin | BLOCKED | บัญชีที่อนุมัติและวิธี bootstrap ที่ตรวจสอบได้ |
| Legacy entitlement / scoped membership | BLOCKED | ตารางผู้ใช้จริงแยกสิทธิ์สองเส้นทาง รวมบัญชีที่มีทั้งคู่ |
| Site / Warehouse ownership | BLOCKED | source manifest จริงที่อนุมัติและผล reconcile รวม unresolved documents |
| 0032–0035 | PREPARED ONLY | 0032 เคยถูกปฏิเสธ ต้องได้รับอนุมัติใหม่ตามขั้นตอนและตรวจ dependency ก่อน apply แต่ละไฟล์ |
| Ledger และ branch history | UNVERIFIED | main มี 0030_stock_products_bio_access และ 0031_finished_goods_orders_manage เลขซ้ำกับ branch นี้ ตรวจชื่อเต็ม SHA-256 ของ artifact และสถานะจริง อย่า renumber ไฟล์เก่าหรือสมมติ applied จากเลขลำดับ ตรวจ LF/CRLF ก่อนเทียบ |
| Runtime write grants และ RLS write policies | BLOCKED | ออกแบบ role ที่ไม่มี owner/bypass แยกสิทธิ์ตาม operation ตรวจ table และ column grants, audit append-only และ pool reuse ก่อนเปิด |
| Legacy writer / identity protection | BLOCKED | ต้องครอบคลุม admin, reset, raw SQL, jobs, replication, direct handlers และทุก writer ที่มีสิทธิ์จริง |
| Consumer migration และ activation | BLOCKED | matrix ด้านบน รวม API, Server Actions, print/download, attachment, export และ worker ที่ยัง unscoped ต้องปิดหรือย้ายพร้อม negative tests |
| Backup/PITR, restore และ recovery | UNVERIFIED | ตรวจเวลา backup และ log coverage ซ้อม restore บนเป้าหมายที่อนุมัติ วัด RTO/RPO |
| Firebase login / release | UNVERIFIED | ทดสอบบัญชีจริงที่ได้รับอนุญาต ตรวจ cookie และ revocation ทั้งสองเส้นทาง ตรวจ release artifact และ rollback ภายหลัง |

## คำสั่งและผลรอบสุดท้าย

```powershell
./scripts/test-factory-preview.ps1 -Cutover -Browser
./scripts/test-factory-preview.ps1 -MasterActions -Browser
./scripts/test-factory-preview.ps1 -MasterWorkspace -Browser
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-master-pilot.json
node_modules/.bin/eslint.cmd src/server/factories/legacy-boundary.ts src/server/factories/legacy-rehearsal.ts src/server/factories/master-reference.ts src/server/factories/master-actions.ts src/server/factories/preview.ts src/features/factory-preview/scoped-provider.tsx src/features/factory-preview/master-editor.tsx src/features/factory-preview/workspace.tsx src/features/factory-preview/warehouse-reference.tsx scripts/factory-preview.integration.test.mjs scripts/factory-preview.browser.mjs scripts/factory-cutover.cases.mjs scripts/factory-cutover.browser.mjs scripts/fixtures/master-cutover.mjs "app/api/factory-workspace/[factoryId]/[...path]/route.ts" app/api/settings/masters/route.ts app/api/settings/branding/route.ts app/api/admin/access/route.ts
git diff --check
```

แต่ละ selector ใช้ node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.integration.test.mjs ผ่าน PowerShell เท่านั้น ต้องใช้ fixture ที่ตรวจแล้ว

| Selector | ผ่าน | ส่วนประกอบ |
|---|---:|---|
| Cutover | 13 | 4 เดิม + 8 integration ใหม่ + 1 browser scenario ใหม่ |
| MasterActions | 18 | 4 เดิม + 6 read + 7 actions + 1 browser |
| MasterWorkspace | 11 | 4 เดิม + 6 read + 1 browser |

รวม 42 executions ในสามรอบสุดท้าย 0 fail / 0 skip มี 14 executions ที่ซ้ำของ 4 base และ 6 read นับ browser แยกตาม scenario ได้ 28 กรณี รวม 9 กรณีใหม่ โดย browser ใช้ชื่อ test wrapper เดียวกันทั้งสามโหมด ไม่รวมรอบระหว่างพัฒนา TypeScript ใช้ config ที่ extends จาก tsconfig.json, ESLint เฉพาะไฟล์และ diff check ผ่าน มีคำเตือน LF/CRLF

Chrome Headless 158.0.8127.109 ตรวจผ่าน temporary Next app และ Firebase verifier double เฉพาะสำเนาทดสอบ ใช้ SQL จริง GET/POST masters และ branding ที่ไม่มีสิทธิ์ได้ 403 ผู้ได้รับ approved legacy read ได้ 200 หลัง cutover ตรวจ admin POST 403 ทั้งสาม action ทดสอบ delayed response ของ OPEN มาทีหลัง HIST, สลับ A ไป B, unauthorized direct URL, reload หลัง revoke, keyboard และ mobile 375px ภาพอยู่ใน .next/phase3-evidence/cutover-reference.png และ cutover-mobile.png ไม่มี legacy requests จาก UI และไม่มี unexpected console/page errors การยิง API โดยตรงจาก test เป็นคนละชุดกับ network ของหน้าเว็บ

## แผน 6.2 ที่ยังไม่เริ่ม

1. ตรวจความต่างกับ main และแก้ข้อขัดแย้งของ migration runner ด้วย manifest ที่อนุมัติ ยืนยัน mapping ทุกระดับและวิธีคุ้มครอง identity ก่อนเพิ่มบัญชี
2. วาง guard ให้ครบเส้นทางและปิด direct SQL ของข้อมูลที่ย้าย วาง rollout และ restore drill ก่อนทดสอบการเปลี่ยนแหล่งเขียนจริง
3. แยกเลขเอกสารและ owner ของเอกสาร PR/PO ก่อนย้าย save, copy, submit, approve และ allocation ใช้ stable FK และตรวจซ้ำพร้อม mutation ใน transaction เดียว หยุดเมื่อพบ owner ไม่ทราบหรือ historical mismatch
4. ทยอยย้ายรับเข้า/เบิกและ Inventory ตามด้วย Production, Finished Goods, QC และรายงาน ตรวจ API, export, jobs และการรั่วข้าม scope ต่อโมดูลก่อนอนุมัติ readiness แยกทีละ operation

