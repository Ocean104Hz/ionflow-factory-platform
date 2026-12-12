# Phase 2B • PostgreSQL และขอบเขตข้อมูลโรงงาน

ตรวจเฉพาะ ionflow-factory-platform บน main ฐาน HEAD 54d14eeebe15509c56247eb534488fcf07c6715c รวมงานที่ยังไม่ commit ทั้ง Phase 1 และ 2A วันที่ 12 ธันวาคม 2569

## สถานะ

**ปิดใช้กับงานธุรกิจจริง** ไม่มี migration 0032 และไม่มี DDL หรือ DML ในฐานกลาง การพิสูจน์ RLS ใช้ฐานทดสอบเท่านั้น ข้อมูล 63 ตารางจริงยังไม่ถูกแยกด้วยกลไกนี้

ตรวจ process และ listener ที่ 127.0.0.1:5433 ตรงกับ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ตรวจค่า runtime ด้วย runners ของ 0030 และ 0031 เฉพาะ --check ยืนยัน production / foliar_fertilizer, foliar_fertilizer_owner และ foliar_fertilizer_app อ่าน catalog ใน BEGIN READ ONLY ตรวจ pg_class, pg_attribute, pg_constraint, pg_indexes, pg_index และ pg_policies ได้ 63 ตาราง 512 คอลัมน์ 169 PK/FK/UNIQUE constraints 154 indexes ไม่มี RLS policy และไม่มีตารางเปิด RLS ไม่อ่านข้อมูลธุรกิจหรือยืนยันจำนวนแถวทะเบียนซ้ำใน Phase นี้ ไม่มี ledger สำหรับพิสูจน์ checksum ณ เวลาที่ฐานเคย apply จึงเทียบ hash ไฟล์ปัจจุบันกับรายงานตอน apply และตรวจวัตถุจริงประกอบ

- 0030 SHA-256 `c75bb56983e8233676b7899952c44367b9ff51eebf61fffb20fe659a8cbbcec8`
- 0031 SHA-256 `c3f183c834e0ac2774ad5ca9529b0dbb82c2f3f10225233a9686810c2ae30602`

## การตรวจ dependency

- src/server/factories/repository.ts เป็น read-only registry ไม่มีการมอบสิทธิ์จากการอ่านรายการบริษัท
- src/server/factories/authorization.ts ผูก createMembershipGuards กับ readCurrentFactoryUser จาก server-auth.ts ที่ตรวจ Firebase session และค้น UID ด้วยฐานข้อมูล Global role ยังคงเป็นเงื่อนไขของ login เดิม แต่ไม่ได้ใช้เป็นสิทธิ์โรงงาน
- src/server/factories/membership.ts ตรวจ UUID, active user, company, factory, membership, role และ active modules ใน SQL ผลลัพธ์เป็น frozen snapshot การ freeze เพียงอย่างเดียวไม่พิสูจน์ provenance เดิม guard ไม่เคยรับ snapshot กลับมาเป็น authority จึงไม่แก้ไฟล์เดิม
- src/server/factory-authorization.ts ออก capability สำหรับ inventory.read / inventory.post โดยตรวจ issuer, tenant, organization, site และ WeakSet คงสัญญาเดิมไว้ ไม่ใช้ FactoryContext แทน inventory capability
- ไม่พบ namespace ionflow.factory_id, ionflow.company_id หรือ ionflow.user_id ในเส้นทาง DB เดิม

## Connection Pool Matrix

รหัส app ในตารางคือ foliar_fertilizer_app ตาม readDatabaseConfig และการตรวจจริง ไม่อนุมานว่า constructor ทุกตัวมี pool ทำงานใน production

| กลุ่มและไฟล์ | ผู้ดูแล / role | search_path และ transaction | Release / readiness |
| --- | --- | --- | --- |
| A • src/server/auth/access-repository.ts:39–81 | getFactoryDatabasePool, app, shared pg.Pool | pg_catalog, ค่าอ่านเขียนปกติ มีทั้ง pool.query และผู้เรียก checkout เอง | withClient release ใน finally ขอบเขต transaction ขึ้นกับ service ไม่ตั้งค่าโรงงานเอง |
| D • src/server/database/database.ts:99–259 | getDevelopmentDatabase, app | default_transaction_read_only=on, BEGIN READ ONLY ใช้ pg_catalog, foliar_fertilizer และ WRITE ใช้ pg_catalog พร้อม verifyWriteClient | active guard และ release(destroy) เมื่อ rollback ไม่สำเร็จ ยังไม่มี factory predicate |
| M • src/server/material-issues/material-issue-database.ts:33–59,225–385 | material issue adapter, app | pg_catalog, read-only default มีเส้นทาง write และตรวจ identity แยก | release(destroy) มี helper เฉพาะ ยังไม่มี context |
| S • app/api/stock/_lib/stock-write-database.ts:45–59,140 | getStockWritePool, app | pg_catalog, runStockWriteTransaction บน client เดียว | release(discard) เมื่อคืนสถานะไม่ได้ ต้องผูก scope เข้าการล็อกงวดและ import ทั้งชุด |
| L • src/server/settings-postgres.ts:24–64 | factory_settings_writer ตาม guard ใน development | pg_catalog, BEGIN หรือ READ ONLY | release(broken) • ตรวจข้อจำกัด config ด้านล่าง |
| L • src/server/purchasing-postgres.ts:315–340 | factory_purchasing_writer ตาม guard | pg_catalog, serializable write / repeatable read read-only | release(broken) • legacy local |
| L • src/server/production-orders-postgres.ts:19–49 | factory_production_writer ตาม guard | pg_catalog, transaction แยก | release(broken) • legacy local |
| L • src/server/bulk-production-postgres.ts:47–73 | factory_bulk_writer ตาม guard | pg_catalog, BEGIN หรือ repeatable read read-only | release(broken) • legacy local |
| F • src/server/database/factory-transaction.ts | reuse A, app เท่านั้น | ตรวจ idle/clean → BEGIN READ ONLY หรือ READ WRITE → SET LOCAL search_path TO pg_catalog → recheck grant → set_config local → callback | ตรวจผล COMMIT, ROLLBACK และสถานะ idle/clean ทิ้ง connection หากไม่ปลอดภัย ผูก gate ปิดสำหรับ production |

ตัว L ต้องการ dedicated role ตามเงื่อนไขเดิม แต่ src/server/database/config.ts ตรวจ user เป็น foliar_fertilizer_app และ endpoint local เฉพาะ จึงไม่ถือว่าตัว L ใช้งานได้จริง ไม่พยายามเปิด config หรือเชื่อม schema อื่น

เลือกขยายด้วย wrapper บน A เพราะเป็น pool ของ membership และ service หลัก มี client.release(discard) และตรวจ session ก่อน checkout ได้ ไม่รวม pool เดิมและไม่เปลี่ยน readOnly()/write() ของ D หรือเส้นทาง stock เดิม เฉพาะ tests สร้าง pool ใหม่ในเครื่อง

### จุดใช้งาน SQL และงานเบื้องหลัง

ตารางนี้มาจากการค้นข้อความ .query และจุด checkout/transaction ใน src/server และ app/api ระบุจำนวนตำแหน่งในไฟล์กับตัวอย่างบรรทัด ไม่ใช่จำนวนครั้ง runtime และไม่ครอบคลุม SQL ที่สร้างแบบ dynamic ทั้งหมด

| Path | Pool หรือ caller | Query sites | จุดควบคุมที่พบ |
| --- | --- | --- | --- |
| app/api/sample-submission-log/attachments/route.ts | A | ส่งต่อ dependency | getFactoryDatabasePool 5,58 |
| app/api/settings/branding/route.ts | A | getFactoryDatabasePool().query ×2 @ 16,53 | getFactoryDatabasePool 2,16 |
| app/api/stock/customer-materials/route.ts | S | db.query ×18 @ 590,668,677 | withStockWriteTransaction 42,1471 |
| app/api/stock/products/route.ts | S | db.query ×33 @ 360,373,389 | withStockWriteTransaction 40,960 |
| app/api/stock/raw-material-codes/route.ts | S | db.query ×13 @ 262,272,286 | withStockWriteTransaction 35,394 |
| app/api/stock/remaining-materials-ff/route.ts | S | db.query ×22 @ 240,506,611 | withStockWriteTransaction 42,1159 |
| app/api/stock/rm-ff/route.ts | S | db.query ×22 @ 420,517,526 | withStockWriteTransaction 40,1108 |
| app/api/stock/wip-ff/route.ts | S | db.query ×13 @ 436,531,540 | withStockWriteTransaction 36,1048 |
| app/api/stock/_lib/stock-unit-master.ts | S | db.query ×3 @ 145,308,431 | รับจาก caller |
| app/api/stock/_lib/stock-write-database.ts | S | client.query ×4 @ 90,102,118 | new Pool 45<br>runStockWriteTransaction 72,147<br>.connect 79<br>BEGIN 90<br>COMMIT 118,124<br>ROLLBACK 128<br>.release 140<br>withStockWriteTransaction 144 |
| src/server/bulk-production-postgres.ts | L | client.query ×9 @ 57,58,66 | new Pool 47<br>.connect 54<br>BEGIN 57,57<br>COMMIT 67<br>ROLLBACK 69<br>.release 73 |
| src/server/factory-masters.ts | A | client.query ×6 @ 8,48,49<br>getFactoryDatabasePool().query ×1 @ 27 | getFactoryDatabasePool 4,18<br>.connect 18,40<br>.release 22,77<br>BEGIN 48<br>COMMIT 71<br>ROLLBACK 74 |
| src/server/finished-goods-orders.ts | A | client.query ×6 @ 60,61,63 | getFactoryDatabasePool 4,49<br>.connect 52<br>BEGIN 60<br>COMMIT 72<br>ROLLBACK 75<br>.release 77 |
| src/server/organic-documents.ts | A | db.query ×1 @ 108<br>database.query ×1 @ 136<br>client.query ×8 @ 171,172,175 | getFactoryDatabasePool 4,106<br>.connect 149<br>BEGIN 171<br>COMMIT 191,236<br>ROLLBACK 239<br>.release 243 |
| src/server/organic-rm.ts | A | client.query ×3 @ 96,102,130 | รับจาก caller |
| src/server/packaging-documents.ts | A | db.query ×2 @ 92,98<br>client.query ×15 @ 123,127,129 | getFactoryDatabasePool 3,89<br>.connect 205<br>BEGIN 213<br>COMMIT 218<br>ROLLBACK 221<br>.release 223 |
| src/server/production-orders-postgres.ts | L | client.query ×13 @ 31,32,40 | new Pool 19<br>.connect 28<br>BEGIN 31,31<br>COMMIT 42<br>ROLLBACK 45<br>.release 49 |
| src/server/production-v1.ts | A | client.query ×17 @ 37,57,58 | getFactoryDatabasePool 3,53<br>.connect 53<br>BEGIN 57,57<br>COMMIT 60<br>ROLLBACK 63<br>.release 65 |
| src/server/purchasing-postgres.ts | L | client.query ×30 @ 326,327,335 | .write 51,86<br>new Pool 315<br>.connect 325<br>BEGIN 326,326<br>COMMIT 336<br>ROLLBACK 337<br>.release 340 |
| src/server/purchasing.ts | A | client.query ×9 @ 58,63,74 | getFactoryDatabasePool 3,112<br>.connect 112,201<br>.release 113,321<br>BEGIN 213<br>COMMIT 310<br>ROLLBACK 313 |
| src/server/qc-documents.ts | A | database.query ×2 @ 108,214<br>client.query ×8 @ 150,151,185 | getFactoryDatabasePool 14,114<br>.connect 133<br>BEGIN 150<br>COMMIT 203<br>ROLLBACK 206<br>.release 209 |
| src/server/sample-log-attachments.ts | A | client.query ×3 @ 59,93,95<br>database.query ×1 @ 99 | รับจาก caller |
| src/server/settings-postgres.ts | L | client.query ×7 @ 42,43,53 | new Pool 24<br>.connect 39<br>BEGIN 42,42<br>COMMIT 55<br>ROLLBACK 58<br>.release 64 |
| src/server/warehouse-documents.ts | A | client.query ×14 @ 51,53,56<br>database.query ×4 @ 87,98,109 | getFactoryDatabasePool 5,47<br>.connect 47<br>BEGIN 51<br>COMMIT 53<br>ROLLBACK 56<br>.release 58 |
| src/server/auth/access-repository.ts | A | client.query ×24 @ 90,108,134 | new Pool 41<br>getFactoryDatabasePool 60,71<br>.connect 71<br>.release 81<br>BEGIN 181,240<br>COMMIT 224,266<br>ROLLBACK 226,268 |
| src/server/database/database.ts | D | client.query ×11 @ 42,156,157<br>q.query ×1 @ 256 | new Pool 102<br>.connect 148,196<br>BEGIN 156,206<br>COMMIT 169,231<br>ROLLBACK 173,238<br>.release 184,250<br>getDevelopmentDatabase 270 |
| src/server/database/diagnostic.ts | D | tx.query ×1 @ 14 | getDevelopmentDatabase 4,12<br>.readOnly 13 |
| src/server/database/factory-transaction.ts | F | client.query ×10 @ 33,51,65 | getFactoryDatabasePool 3,57<br>.connect 57<br>BEGIN 66,66<br>COMMIT 95,97<br>ROLLBACK 106,107<br>.release 114 |
| src/server/document-number/service.ts | A | client.query ×36 @ 37,38,39<br>database.query ×1 @ 216<br>tx.query ×10 @ 232,234,236 | getFactoryDatabasePool 4,156<br>.connect 193<br>BEGIN 198<br>COMMIT 204<br>ROLLBACK 206<br>.release 207 |
| src/server/factories/membership.ts | A | getFactoryDatabasePool().query ×1 @ 60 | getFactoryDatabasePool 2,60 |
| src/server/factories/repository.ts | A | db.query ×2 @ 40,50 | getFactoryDatabasePool 3,38 |
| src/server/fertilizer-powder-mixing/mixing-repository.ts | D | q.query ×2 @ 126,185<br>tx.query ×9 @ 147,155,166 | getDevelopmentDatabase 7,241<br>.readOnly 185,189<br>.write 192,208 |
| src/server/fertilizer-powder-mixing/mixing-service.ts | D | queries.query ×1 @ 222 | getDevelopmentDatabase 11,221<br>.readOnly 221 |
| src/server/material-issues/material-issue-database.ts | M | client.query ×16 @ 101,103,213 | new Pool 59<br>.connect 93,264<br>BEGIN 101,273<br>COMMIT 213,332<br>ROLLBACK 216,339<br>.release 225,353 |
| src/server/material-issues/material-issue-repository.ts | M | queries.query ×12 @ 108,132,183 | รับจาก caller |
| src/server/production-quality/quality-repository.ts | D | q.query ×12 @ 110,117,125 | getDevelopmentDatabase 6,176<br>.readOnly 142,143<br>.write 144,154 |
| src/server/raw-material-inspections/paper-repository.ts | D | tx.query ×9 @ 20,25,29 | getDevelopmentDatabase 5,25<br>.readOnly 25<br>.write 36,52 |
| src/server/raw-material-inspections/raw-material-inspection-repository.ts | D | tx.query ×11 @ 122,165,193 | getDevelopmentDatabase 6,119<br>.readOnly 121<br>.write 251,321 |
| src/server/sales-hub/delivery.ts | A | client.query ×4 @ 53,59,69<br>getFactoryDatabasePool().query ×1 @ 85 | getFactoryDatabasePool 4,85 |
| src/server/sales-hub/documents.ts | A | getFactoryDatabasePool().query ×2 @ 21,132<br>client.query ×7 @ 37,67,69<br>db.query ×1 @ 49 | getFactoryDatabasePool 4,21 |
| src/server/sales-hub/outbox.ts | A | db.query ×3 @ 13,17,44 | getFactoryDatabasePool 3,12 |
| src/server/sales-hub/production.ts | A | getFactoryDatabasePool().query ×1 @ 20<br>client.query ×2 @ 38,63 | getFactoryDatabasePool 3,20 |
| src/server/sales-hub/repository.ts | A | client.query ×13 @ 25,26,28 | getFactoryDatabasePool 4,21<br>.connect 21<br>BEGIN 25<br>COMMIT 28<br>ROLLBACK 31<br>.release 33 |

app/api/internal/hub/v1/[action]/route.ts:11–12 ตรวจ caller ของ scheduler แยกจาก browser และเรียก src/server/sales-hub/outbox.ts:12–34 ผ่าน pool.query แยกคำสั่งเพื่อ claim ด้วย SKIP LOCKED ส่ง และ retry งานในอนาคตต้องผูก trusted mapping กับ event ก่อน claim/lease และตรวจซ้ำก่อนส่งหรือโหลดไฟล์ ห้ามถือว่ามี browser session ของผู้ใช้ ห้ามใช้ GUC ที่คิดว่าจะติดจาก pool.query ก่อนหน้า คง contract v5 และ W1-FF เดิม ไม่มีการเปิด worker ใหม่

## Ownership Matrix • 63 ตาราง

เป็น proposed scope สำหรับการออกแบบ ไม่ใช่หลักฐานเจ้าของข้อมูลในแต่ละแถว เครื่องหมาย * ต้องยืนยันก่อน backfill ชื่อ scope แบ่งเป็น Platform-level, Company-level, Factory-level, Shared Reference Data และ External Integration Data แสดง FK ที่ประกาศจริงและ PK/Unique รวม partial และ expression indexes คอลัมน์อ้างอิงแสดงเลขบรรทัดตัวอย่างจาก source ปัจจุบัน การไม่พบ FK ไม่ได้แปลว่าไม่มีความสัมพันธ์ผ่าน JSON หรือ trigger

| Table | Scope | Parent / FK | PK และ uniqueness เดิม | SQL ตรงที่พบ | งานก่อนย้าย |
| --- | --- | --- | --- | --- | --- |
| app_modules | Shared | — | PRIMARY KEY (module_key); UNIQUE (href); UNIQUE (sort_order) | src/server/auth/access-repository.ts:98,142<br>src/server/database/factory-transaction.ts:41<br>src/server/factories/membership.ts:37 | คง definition กลาง แยกการแก้ catalog และผูก availability ตามโรงงานใน Phase 5 |
| app_role_modules | Shared | FOREIGN KEY (module_key) REFERENCES foliar_fertilizer.app_modules(module_key); FOREIGN KEY (role_id) REFERENCES foliar_fertilizer.app_roles(id) | PRIMARY KEY (role_id, module_key) | src/server/auth/access-repository.ts:97,140<br>src/server/database/factory-transaction.ts:40<br>src/server/factories/membership.ts:36 | คง definition กลาง แยกการแก้ catalog และผูก availability ตามโรงงานใน Phase 5 |
| app_roles | Shared | — | PRIMARY KEY (id); UNIQUE (code) | src/server/factory-masters.ts:30<br>src/server/purchasing.ts:131<br>src/server/auth/access-repository.ts:96,140<br>src/server/database/factory-transaction.ts:39<br>src/server/factories/membership.ts:35 | คง definition กลาง แยกการแก้ catalog และผูก availability ตามโรงงานใน Phase 5 |
| app_user_roles | Platform | FOREIGN KEY (role_id) REFERENCES foliar_fertilizer.app_roles(id); FOREIGN KEY (user_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (user_id, role_id) | src/server/factory-masters.ts:29<br>src/server/purchasing.ts:130<br>src/server/auth/access-repository.ts:95,136 | ใช้เฉพาะ legacy ห้ามขยายสิทธิ์โดยปริยาย แยกการดูแลสิทธิ์ส่วนกลาง |
| app_users | Platform | — | PRIMARY KEY (id); UNIQUE (email); UNIQUE (firebase_uid) | src/server/factory-masters.ts:32<br>src/server/purchasing.ts:129<br>src/server/auth/access-repository.ts:94,109<br>src/server/database/factory-transaction.ts:34<br>src/server/factories/membership.ts:30 | คง UID และ email กลาง ตรวจ user active ก่อน membership |
| companies | Platform | — | PRIMARY KEY (id); UNIQUE (code) | src/server/database/factory-transaction.ts:37<br>src/server/factories/membership.ts:33<br>src/server/factories/repository.ts:34 | ทะเบียนบริษัทกลาง ห้ามเลือกบริษัทจาก sourceCompany ภายนอก |
| document_number_counters | Factory* | FOREIGN KEY (document_type) REFERENCES foliar_fertilizer.document_number_settings(document_type) | PRIMARY KEY (document_type, period_key, scope_key) | src/server/document-number/service.ts:81,167 | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| document_number_reservations | Factory* | FOREIGN KEY (document_type, period_key, scope_key) REFERENCES foliar_fertilizer.document_number_counters(document_type, period_key, scope_key); FOREIGN KEY (reserved_by) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); UNIQUE (document_type, document_no); UNIQUE (document_type, period_key, scope_key, sequence); UNIQUE (document_type, used_document_id) | src/server/production-v1.ts:165,195<br>src/server/warehouse-documents.ts:90,93<br>src/server/document-number/service.ts:74,131 | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| document_number_settings | Factory* | FOREIGN KEY (document_type) REFERENCES foliar_fertilizer.app_modules(module_key); FOREIGN KEY (updated_by) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (document_type) | src/server/document-number/service.ts:45,216 | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| factories | Company | FOREIGN KEY (company_id) REFERENCES foliar_fertilizer.companies(id) | PRIMARY KEY (id); UNIQUE (code) | src/server/database/factory-transaction.ts:36<br>src/server/factories/membership.ts:32<br>src/server/factories/repository.ts:35 | คง code unique ทั่ว registry เพิ่ม UNIQUE(company_id,id) เมื่อใช้ FK คู่ |
| factory_branding | Factory | — | PRIMARY KEY (id) | app/api/settings/branding/route.ts:16,54 | แยก branding หน้า login กลางกับ override ตาม factory เปลี่ยน boolean singleton เป็น PK factory_id และ version ต่อโรงงาน |
| finished_goods_orders | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); UNIQUE (document_no) | src/server/finished-goods-orders.ts:49,71<br>src/server/document-number/service.ts:123,289 | ตรวจเลขและคลังใน snapshot ตามโรงงาน |
| hub_commands | External | — | PRIMARY KEY (id); UNIQUE (key_hash) | src/server/sales-hub/repository.ts:111,169 | คงเลข, event order, route และ idempotency ภายนอก ผูก trusted mapping จากคำสั่งถึง worker และ retry |
| hub_delivery_evidence | External | FOREIGN KEY (delivery_id) REFERENCES foliar_fertilizer.hub_documents(id) | PRIMARY KEY (id); UNIQUE (delivery_id, category) | src/server/sales-hub/delivery.ts:69,86 | ตรวจเจ้าของ delivery ก่อนโหลดไฟล์และ signed URL |
| hub_documents | External | FOREIGN KEY (order_id) REFERENCES foliar_fertilizer.hub_orders(id) | PRIMARY KEY (id); UNIQUE (kind, period, counter); UNIQUE (number); UNIQUE (order_id, kind) | src/server/sales-hub/delivery.ts:54,72<br>src/server/sales-hub/documents.ts:56,70 | คงเลข, event order, route และ idempotency ภายนอก ผูก trusted mapping จากคำสั่งถึง worker และ retry |
| hub_events | External | FOREIGN KEY (order_id) REFERENCES foliar_fertilizer.hub_orders(id) | PRIMARY KEY (id); UNIQUE (order_id, sequence) | src/server/sales-hub/documents.ts:54<br>src/server/sales-hub/outbox.ts:13,18<br>src/server/sales-hub/production.ts:21<br>src/server/sales-hub/repository.ts:39,40 | คงเลข, event order, route และ idempotency ภายนอก ผูก trusted mapping จากคำสั่งถึง worker และ retry |
| hub_orders | External | — | PRIMARY KEY (id); UNIQUE (hub_order_id); UNIQUE (route_id) | src/server/sales-hub/delivery.ts:59,88<br>src/server/sales-hub/documents.ts:56,67<br>src/server/sales-hub/production.ts:21,38<br>src/server/sales-hub/repository.ts:47,120 | คงเลข, event order, route และ idempotency ภายนอก ผูก trusted mapping จากคำสั่งถึง worker และ retry |
| hub_product_prices | External | FOREIGN KEY (company_id, hub_product_id) REFERENCES foliar_fertilizer.hub_products(company_id, hub_product_id) | PRIMARY KEY (company_id, hub_product_id) | src/server/sales-hub/documents.ts:26,37 | company_id ต้นทาง ไม่ใช่ ERP owner ผูก mapping ก่อนแสดงสินค้าและราคา |
| hub_products | External | — | PRIMARY KEY (company_id, hub_product_id) | src/server/sales-hub/documents.ts:26,38<br>src/server/sales-hub/repository.ts:64,76 | company_id ต้นทาง ไม่ใช่ ERP owner ผูก mapping ก่อนแสดงสินค้าและราคา |
| m_fertilizer_powder_mixing | Factory | — | PRIMARY KEY (id); btree (lower(btrim(document_number))) | src/server/document-number/service.ts:114,283<br>src/server/fertilizer-powder-mixing/mixing-repository.ts:35 | ตรวจ warehouse, วัตถุดิบ, เลขเอกสารและ actor ต่อโรงงาน กำหนด FK คู่กับลูก |
| m_material_issues | Factory | — | PRIMARY KEY (id); btree (lower(document_number)) | src/server/document-number/service.ts:93,269<br>src/server/material-issues/material-issue-repository.ts:138,189 | ตรวจ warehouse, วัตถุดิบ, เลขเอกสารและ actor ต่อโรงงาน กำหนด FK คู่กับลูก |
| m_production_quality | Factory | — | PRIMARY KEY (id); btree (profile_id, lower(btrim(document_number))) WHERE (length(btrim(document_number)) > 0); btree (lower(btrim(document_number))) WHERE (btrim(document_number) <> ''::text) | src/server/document-number/service.ts:117,285<br>src/server/production-quality/quality-repository.ts:16 | ผูกกับแหล่งรับ/ผลิต ตรวจเลขเอกสารและ JSON ตาม owner ก่อน lookup และแก้ไข |
| m_qc_raw_material | Factory | — | PRIMARY KEY (id); btree (lower(btrim(document_number))) | src/server/document-number/service.ts:87,265<br>src/server/raw-material-inspections/raw-material-inspection-repository.ts:28 | ผูกกับแหล่งรับ/ผลิต ตรวจเลขเอกสารและ JSON ตาม owner ก่อน lookup และแก้ไข |
| m_qc_receiving_sheet | Factory | — | PRIMARY KEY (id); btree (lower(btrim(document_number))) | src/server/document-number/service.ts:85,265<br>src/server/raw-material-inspections/paper-repository.ts:8 | ผูกกับแหล่งรับ/ผลิต ตรวจเลขเอกสารและ JSON ตาม owner ก่อน lookup และแก้ไข |
| m_stock_customers | Company* | — | PRIMARY KEY (id); UNIQUE (customer_code) | ไม่พบ SQL ตรงแบบระบุ schema ใน app/api และ src/server • ดู FK จาก stock | ยืนยันการแชร์ในบริษัท ใช้ company+code และ binding ต่อโรงงานหากจำกัดสิทธิ์ ห้ามแชร์จาก code อย่างเดียว |
| m_stock_documents | Factory | FOREIGN KEY (customer_id) REFERENCES foliar_fertilizer.m_stock_customers(id); FOREIGN KEY (reference_document_id) REFERENCES foliar_fertilizer.m_stock_documents(id) | PRIMARY KEY (id) | app/api/stock/customer-materials/route.ts:602,669<br>app/api/stock/products/route.ts:390,585<br>app/api/stock/remaining-materials-ff/route.ts:520,621<br>app/api/stock/rm-ff/route.ts:433,527<br>app/api/stock/wip-ff/route.ts:447,541<br>src/server/organic-rm.ts:104 | ล็อก factory+period กรอง import/export, references, location, item และ source line ตรวจ owner ลูกด้วย FK คู่ |
| m_stock_items | Factory | — | PRIMARY KEY (id) | app/api/stock/products/route.ts:374,577<br>app/api/stock/remaining-materials-ff/route.ts:522,612<br>app/api/stock/rm-ff/route.ts:435,518<br>app/api/stock/wip-ff/route.ts:449,532<br>src/server/organic-rm.ts:106 | แยก master snapshot ตามงวด ตรวจความสัมพันธ์ item กับเอกสาร ห้ามถือ code unique ตลอดทุกงวด |
| m_stock_locations | Factory | — | PRIMARY KEY (id); UNIQUE (location_code) | ไม่พบ SQL ตรงแบบระบุ schema ใน app/api และ src/server • ดู FK จาก stock | ตรวจ warehouse mapping กับ settings ก่อน แยก location_code ตาม owner |
| m_stock_raw_material_codes | Company* | — | PRIMARY KEY (code) | app/api/stock/raw-material-codes/route.ts:62<br>src/server/organic-documents.ts:109 | ยืนยันการแชร์ในบริษัท ใช้ company+code และ binding ต่อโรงงานหากจำกัดสิทธิ์ ห้ามแชร์จาก code อย่างเดียว |
| organic_documents | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); btree (kind, document_date) WHERE ((deleted_at IS NULL) AND (kind = ANY (ARRAY['wip_receiving_issuing'::text, 'organic_raw_material_receiving'::text]))) | src/server/organic-documents.ts:137,176<br>src/server/document-number/service.ts:96,271 | ตรวจ kind, วัน, รหัสและการย้อนยอด Stock RM ใน transaction และโรงงานเดียวกัน |
| packaging_reports | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); btree (profile_id, lower(document_no)) WHERE ((deleted_at IS NULL) AND (document_no <> ''::text)); btree (lower(btrim(document_no))) WHERE (btrim(document_no) <> ''::text) | src/server/packaging-documents.ts:93,105<br>src/server/document-number/service.ts:120,287 | บังคับ report ↔ summary ผ่าน scope เดียวกัน ยืนยันเลขและอ้างอิงผลิต |
| packing_summaries | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); UNIQUE (document_no); btree (lower(btrim(document_no))) | src/server/packaging-documents.ts:100,167<br>src/server/document-number/service.ts:126,291 | บังคับ report ↔ summary ผ่าน scope เดียวกัน ยืนยันเลขและอ้างอิงผลิต |
| packing_summary_reports | Factory | FOREIGN KEY (report_id) REFERENCES foliar_fertilizer.packaging_reports(id); FOREIGN KEY (summary_id) REFERENCES foliar_fertilizer.packing_summaries(id) | PRIMARY KEY (report_id) | src/server/packaging-documents.ts:105,127 | บังคับ report ↔ summary ผ่าน scope เดียวกัน ยืนยันเลขและอ้างอิงผลิต |
| production_bom | Factory | — | PRIMARY KEY (id) | src/server/production-v1.ts:37,146 | ย้าย singleton เป็นชุดต่อโรงงาน แยก version สูตรและ snapshot ของ order ตรวจ owner ใน JSON |
| production_order_doc_no_counters | Factory* | — | PRIMARY KEY (prefix, yy, mm) | src/server/production-v1.ts:201,219<br>src/server/document-number/service.ts:146 | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| production_order_doc_no_reservations | Factory* | FOREIGN KEY (prefix, yy, mm) REFERENCES foliar_fertilizer.production_order_doc_no_counters(prefix, yy, mm); FOREIGN KEY (production_order_id) REFERENCES foliar_fertilizer.production_v1_documents(id); FOREIGN KEY (reserved_by) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); UNIQUE (doc_no); UNIQUE (prefix, yy, mm, seq); UNIQUE (production_order_id) | src/server/production-v1.ts:191,202<br>src/server/document-number/service.ts:133,147 | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| production_v1_documents | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id); FOREIGN KEY (order_id) REFERENCES foliar_fertilizer.production_v1_documents(id) | PRIMARY KEY (id); UNIQUE (kind, document_no); btree (order_id) WHERE (kind = 'report'::text) | src/server/production-v1.ts:154,164<br>src/server/document-number/service.ts:99,102 | แยก order/report/receipt ตาม factory, FK คู่ถึง order และ unique แบบมีเงื่อนไข ตรวจ BOM |
| purchasing_documents | Factory | — | PRIMARY KEY (id); btree (kind, lower(document_no)) | src/server/purchasing.ts:58,64<br>src/server/document-number/service.ts:90,267 | ตรวจ PR, PO, คลัง, approver และ snapshot ให้ตรงกัน กรอง audit ก่อน UNION และ LIMIT |
| purchasing_history | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id); FOREIGN KEY (document_id) REFERENCES foliar_fertilizer.purchasing_documents(id) | PRIMARY KEY (id) | src/server/purchasing.ts:75,97<br>src/server/qc-documents.ts:218 | ตรวจ PR, PO, คลัง, approver และ snapshot ให้ตรงกัน กรอง audit ก่อน UNION และ LIMIT |
| qc_audit | Factory | FOREIGN KEY (actor_id) REFERENCES foliar_fertilizer.app_users(id); FOREIGN KEY (document_id) REFERENCES foliar_fertilizer.qc_documents(id) | PRIMARY KEY (id) | src/server/qc-documents.ts:200,216 | เก็บ actor และ scope ขณะเกิดรายการ กรองก่อนรวมประวัติและแบ่งหน้า |
| qc_documents | Factory | FOREIGN KEY (kind) REFERENCES foliar_fertilizer.app_modules(module_key) | PRIMARY KEY (id); btree (kind, lower(btrim((payload ->> 'doc_no'::text)))) WHERE ((kind = ANY (ARRAY['sample_submissions'::text, 'qc_organic_fertilizer'::text])) AND (btrim((payload ->> 'doc_no'::text)) <> ''::text)) | src/server/qc-documents.ts:109,185<br>src/server/sample-log-attachments.ts:99<br>src/server/document-number/service.ts:128,292 | ผูกกับแหล่งรับ/ผลิต ตรวจเลขเอกสารและ JSON ตาม owner ก่อน lookup และแก้ไข |
| qc_receiving_document_numbers | Factory* | — | PRIMARY KEY (normalized_number); UNIQUE (document_kind, document_id) | trigger ของ QC • ตรวจเลขก่อนย้าย | ระบุ scope เลขตามข้อกำหนด อาจเป็น company/global ปรับ format, counter, advisory lock และ reserve/consume พร้อมกัน รักษาเลขเดิม |
| r_fertilizer_powder_mixing_history | Factory | FOREIGN KEY (report_id) REFERENCES foliar_fertilizer.m_fertilizer_powder_mixing(id) | PRIMARY KEY (id); UNIQUE (report_id, record_version); UNIQUE (request_id) | src/server/fertilizer-powder-mixing/mixing-repository.ts:38 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_fertilizer_powder_mixing_materials | Factory | FOREIGN KEY (report_id) REFERENCES foliar_fertilizer.m_fertilizer_powder_mixing(id) | PRIMARY KEY (report_id, id); UNIQUE (report_id, line_no) | src/server/fertilizer-powder-mixing/mixing-repository.ts:36 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_fertilizer_powder_mixing_rounds | Factory | FOREIGN KEY (report_id) REFERENCES foliar_fertilizer.m_fertilizer_powder_mixing(id) | PRIMARY KEY (report_id, id); UNIQUE (report_id, line_no) | src/server/fertilizer-powder-mixing/mixing-repository.ts:37 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_material_issue_history | Factory | FOREIGN KEY (material_issue_id) REFERENCES foliar_fertilizer.m_material_issues(id) | PRIMARY KEY (id); UNIQUE (material_issue_id, record_version); UNIQUE (request_id) | src/server/material-issues/material-issue-repository.ts:276,360 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_material_issue_items | Factory | FOREIGN KEY (material_issue_id) REFERENCES foliar_fertilizer.m_material_issues(id) | PRIMARY KEY (id); UNIQUE (material_issue_id, line_no) | src/server/material-issues/material-issue-repository.ts:113,216 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_production_quality_formulas | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_production_quality(id) | PRIMARY KEY (inspection_id, id); UNIQUE (inspection_id, line_no) | src/server/production-quality/quality-repository.ts:17 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_production_quality_history | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_production_quality(id) | PRIMARY KEY (id); UNIQUE (inspection_id, record_version) | src/server/production-quality/quality-repository.ts:21 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_production_quality_machine_stops | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_production_quality(id) | PRIMARY KEY (inspection_id, id); UNIQUE (inspection_id, line_no) | src/server/production-quality/quality-repository.ts:19 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_production_quality_readings | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_production_quality(id) | PRIMARY KEY (inspection_id, metric_code, sample_time) | src/server/production-quality/quality-repository.ts:18 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_production_quality_signers | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_production_quality(id) | PRIMARY KEY (inspection_id, role_code) | src/server/production-quality/quality-repository.ts:20 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_qc_raw_material_checks | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_qc_raw_material(id) | PRIMARY KEY (inspection_id, check_key) | src/server/raw-material-inspections/raw-material-inspection-repository.ts:29 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_qc_raw_material_history | Factory | FOREIGN KEY (inspection_id) REFERENCES foliar_fertilizer.m_qc_raw_material(id) | PRIMARY KEY (id); UNIQUE (inspection_id, record_version); UNIQUE (request_id) | src/server/raw-material-inspections/raw-material-inspection-repository.ts:30 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_qc_receiving_sheet_history | Factory | FOREIGN KEY (sheet_id) REFERENCES foliar_fertilizer.m_qc_receiving_sheet(id) | PRIMARY KEY (id); UNIQUE (sheet_id, record_version) | src/server/raw-material-inspections/paper-repository.ts:10 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_qc_receiving_sheet_lines | Factory | FOREIGN KEY (sheet_id) REFERENCES foliar_fertilizer.m_qc_receiving_sheet(id) | PRIMARY KEY (sheet_id, line_no) | src/server/raw-material-inspections/paper-repository.ts:9 | สืบทอดจาก parent ที่ตรวจแล้ว ใช้ FK คู่เมื่อเก็บ scope ที่ลูก ป้องกัน idempotency และ history ข้ามโรงงาน |
| r_stock_document_lines | Factory | FOREIGN KEY (count_location_id) REFERENCES foliar_fertilizer.m_stock_locations(id); FOREIGN KEY (document_id) REFERENCES foliar_fertilizer.m_stock_documents(id); FOREIGN KEY (from_location_id) REFERENCES foliar_fertilizer.m_stock_locations(id); FOREIGN KEY (item_id) REFERENCES foliar_fertilizer.m_stock_items(id); FOREIGN KEY (owner_customer_id) REFERENCES foliar_fertilizer.m_stock_customers(id); FOREIGN KEY (source_line_id) REFERENCES foliar_fertilizer.r_stock_document_lines(id); FOREIGN KEY (to_location_id) REFERENCES foliar_fertilizer.m_stock_locations(id) | PRIMARY KEY (id); UNIQUE (document_id, line_no) | app/api/stock/customer-materials/route.ts:603,678<br>app/api/stock/products/route.ts:400,576<br>app/api/stock/remaining-materials-ff/route.ts:521,630<br>app/api/stock/rm-ff/route.ts:434,536<br>app/api/stock/wip-ff/route.ts:448,550<br>src/server/organic-rm.ts:105,131 | ล็อก factory+period กรอง import/export, references, location, item และ source line ตรวจ owner ลูกด้วย FK คู่ |
| sample_submission_log_attachments | Factory | FOREIGN KEY (document_id) REFERENCES foliar_fertilizer.qc_documents(id) | PRIMARY KEY (id); UNIQUE (object_path) | src/server/sample-log-attachments.ts:12 | ตรวจสิทธิ์ผ่านเอกสารแม่ รวม path, download และ object key ห้ามยกเลิก unique path |
| settings_masters | Factory* | — | PRIMARY KEY (id); UNIQUE (kind, code) | app/api/stock/_lib/stock-unit-master.ts:147,432<br>src/server/factory-masters.ts:9,64<br>src/server/finished-goods-orders.ts:63<br>src/server/document-number/service.ts:62<br>src/server/fertilizer-powder-mixing/mixing-service.ts:223 | แยกตาม kind ก่อน เปิด pilot คลังที่ยืนยัน owner แล้ว แยก company master และ shared code ด้วย namespace ชัดเจน |
| user_factory_access | Factory | FOREIGN KEY (factory_id) REFERENCES foliar_fertilizer.factories(id); FOREIGN KEY (user_id) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (user_id, factory_id) | src/server/database/factory-transaction.ts:35<br>src/server/factories/membership.ts:31 | มี scope แล้ว จำกัดเส้นทางบริหารตาม user และโรงงาน รักษา PK กับ FK เดิม |
| user_factory_roles | Factory | FOREIGN KEY (role_id) REFERENCES foliar_fertilizer.app_roles(id); FOREIGN KEY (user_id, factory_id) REFERENCES foliar_fertilizer.user_factory_access(user_id, factory_id) | PRIMARY KEY (user_id, factory_id, role_id) | src/server/database/factory-transaction.ts:38<br>src/server/factories/membership.ts:34 | มี scope แล้ว จำกัดเส้นทางบริหารตาม user และโรงงาน รักษา PK กับ FK เดิม |
| warehouse_receipts | Factory | FOREIGN KEY (reserved_by) REFERENCES foliar_fertilizer.app_users(id); FOREIGN KEY (updated_by) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (document_no); UNIQUE (period, sequence); UNIQUE (token) | src/server/warehouse-documents.ts:95,98<br>src/server/document-number/service.ts:108,135 | ผูกคลังและ PO/QC เดียวกัน แยกเลขและตรวจ token กับ owner |
| warehouse_requisitions | Factory | FOREIGN KEY (updated_by) REFERENCES foliar_fertilizer.app_users(id) | PRIMARY KEY (id); btree (lower(document_no)) WHERE (deleted_at IS NULL); btree (lower(btrim(document_no))) | src/server/warehouse-documents.ts:201,215<br>src/server/document-number/service.ts:111,281 | ผูกคลังและ PO/QC เดียวกัน แยกเลขและตรวจ token กับ owner |

### Candidate สำหรับ Phase 6

เริ่ม pilot แบบ read-only เฉพาะ settings_masters.kind ที่แทนคลัง หลังยืนยันความหมายและผู้รับผิดชอบของแต่ละคลัง ตรวจ src/server/factory-masters.ts, app/api/settings/masters/route.ts, MasterDataProvider, PR, PO, receiving, เลขเอกสาร และ m_stock_locations ก่อน ไม่สรุปว่า code เดียวกันหมายถึงคลังเดียวกันทุกโรงงาน แยกบุคลากรจากรายการ master และตรวจ snapshot ในเอกสารเก่า ไม่ย้ายทุก kind พร้อมกัน หากยังยืนยันเจ้าของไม่ได้ให้กักรายการและหยุด cutover

factory_branding และ production_bom มี boolean PK และ CHECK(id) จึงรองรับเพียงหนึ่งแถว ต้องออกแบบการย้ายแบบ additive พร้อม dual-read ที่จำกัดเฉพาะโรงงานเดิมที่ยืนยันแล้ว สำหรับ branding ให้หน้า login แสดงค่าเริ่มต้นที่ไม่มีข้อมูลโรงงานอื่น ส่วน BOM ต้องรักษา revision และสูตร snapshot ของ order เดิม ห้าม fallback ไปยัง singleton เดิมเมื่อโรงงานใหม่ไม่พบแถว


## ขอบเขตความเชื่อถือและการถอนสิทธิ์

src/server/factories/scoped-database.ts ผูก session จริงกับ createFactoryTransactions เท่านั้น resolveFactoryContext รับ UUID เป็นตัวเลือกโรงงาน ตรวจผ่าน Phase 2A และลงทะเบียน object ที่ออกใน WeakSet ของตัวสร้างนั้นเท่านั้น ไม่รับ JSON สำเนาหรือ object จากตัวสร้างอื่น ให้ resolve ใหม่ในแต่ละคำขอ ห้าม cache context ข้าม request ตัว WeakSet ตรวจแหล่งที่มา ไม่ได้พิสูจน์อายุ request

withFactoryRead / withFactoryWrite ตรวจ UUID และ userId แบบสตริงเลขบวกในช่วง bigint อ่าน session ใหม่ก่อนจอง connection เพื่อไม่ให้รอ pool ตัวเองเมื่อ max=1 นโยบายฝั่ง server ต้องผูก operation กับงานเฉพาะหนึ่งงานต่อ mode และตัดสิน action ตามสิทธิ์จริงก่อนคืนผล ห้ามรับ policy, readiness, role หรือ callback จาก client ใน production ยังไม่มี policy จึงปฏิเสธทั้งหมด ใน fixture เท่านั้นที่กำหนด fixture.view / fixture.edit แยก role บน module pr

หลัง BEGIN ตรวจ UID, user, company, factory, membership, role และ module เดียวกันอีกครั้งบน client นั้น ตรวจ role ฐานและ transaction_read_only ก่อน set_config แบบ parameterized โดย local=true ทั้ง ionflow.factory_id, ionflow.company_id และ ionflow.user_id สิทธิ์ที่ถูกถอนและ commit ก่อนตรวจซ้ำจะไม่ผ่าน ไม่มีคำรับรองว่าหยุดงานที่กำลังทำกลาง transaction ทันที งานยาวให้แบ่ง batch สั้นและตรวจสิทธิ์ใหม่ทุกครั้ง

ผู้เรียกใช้ tagged template สำหรับ SQL คงที่เท่านั้น รอทีละ query ห้ามใช้ pool.query หรือ checkout ซ้อนใน callback ห้ามคืน query ออกไปใช้ภายหลัง การตรวจคำขึ้นต้นและ extended protocol ช่วยกันข้อผิดพลาดทั่วไป ผู้ที่รัน SQL อิสระได้อาจตั้ง custom GUC ปลอมได้ ต้องควบคุม SQL injection, repository, การเข้าถึง role และ function ในฐานเสมอ หาก COMMIT หรือการตรวจหลัง commit ขาดการตอบกลับ ห้าม retry write โดยสรุปเองว่า rollback สำเร็จ ตรวจ idempotency key และผลจริงก่อน

## มาตรฐาน SQL สำหรับ Phase 6

ตัวอย่างสำหรับออกแบบเท่านั้น $1 มาจาก db.factoryId ที่ server ออกให้ ใช้ schema และชื่อคอลัมน์คงที่ ใน callback ใช้ interpolation ของ tagged template เพื่อ bind ทุกค่า

```sql
SELECT h.id, count(d.id)
FROM foliar_fertilizer.example_header h
LEFT JOIN foliar_fertilizer.example_detail d
  ON (d.factory_id,d.parent_id)=(h.factory_id,h.id)
WHERE h.factory_id=$1 AND h.document_no ILIKE $2 AND h.id > $3
GROUP BY h.factory_id,h.id ORDER BY h.id LIMIT $4;

INSERT INTO foliar_fertilizer.example_header(factory_id,document_no) VALUES ($1,$2);
UPDATE foliar_fertilizer.example_header SET document_no=$3 WHERE factory_id=$1 AND id=$2;
DELETE FROM foliar_fertilizer.example_detail WHERE factory_id=$1 AND id=$2;
```

- ห้ามใช้ owner จาก body หรือแก้ owner ผ่าน UPDATE, UPSERT หรือ import ตรวจจำนวนแถวที่คาดไว้ ปฏิเสธการลบเว้นแต่มีทั้ง business rule และ action เฉพาะ ใช้ soft delete ตามสัญญาของแต่ละโมดูล
- กรองก่อน aggregate, search, count, export และ pagination ตรวจ cursor กับโรงงานและตัวกรอง ใช้ลำดับคงที่พร้อมตัวตัดสินกรณีค่าเท่ากัน จำกัดขนาดหน้า ใช้ allowlist สำหรับ sort และ escape wildcard ถ้าเป็นการค้นหาตรงตัว
- JOIN กับ master, detail และไฟล์ด้วยขอบเขตเดียวกัน ตรวจ owner ของ parent และ object ก่อนออก URL อายุสั้น ระบุ factory ใน key ของไฟล์, cache, export และ job ห้ามใช้ path เป็นหลักฐานสิทธิ์
- ใช้ factory_id NOT NULL อ้าง factories.id, UNIQUE(factory_id,id), UNIQUE(factory_id,document_no) หรือ UNIQUE(factory_id,material_code) ตามความหมายเดิม รักษาเงื่อนไข lower/trim/soft delete ของดัชนี เพิ่ม FOREIGN KEY(factory_id,parent_id) REFERENCES parent(factory_id,id) และ index ฝั่งลูก ตรวจเส้นทางที่ใช้เลขอย่างเดียวก่อนพิจารณาถอด global unique
- ข้อมูลระดับบริษัทใช้ company_id และ composite FK ระดับบริษัท ถ้าเก็บทั้งสอง ID ให้เพิ่ม UNIQUE(company_id,id) บน factories ก่อน FK(company_id,factory_id) ไปยังคู่นี้ ข้อมูลอ้างอิงกลางให้คง key กลางและแยกสิทธิ์ดูแล
- ก่อนย้ายให้ยืนยัน mapping, backup และ recovery ทำ expand → backfill เฉพาะข้อมูลยืนยันแล้ว → validate ทั้ง orphan, duplicate และยอดเทียบเดิม → cutover ราย module พร้อม RLS → contract ภายหลังอนุมัติ หากผิดปิด gate หยุด writer ใหม่และ reconcile ก่อนเปิดทางเดิมเฉพาะโรงงานเดิม ห้ามลบข้อมูลหรือย้อนประวัติ

## Gate และช่องทางเดิม

src/server/factories/activation.ts ต้องได้ true ครบเก้าข้อจาก server สำหรับโรงงานและงานนั้น ได้แก่ ยืนยันบริษัทและโรงงาน อนุมัติ mapping พร้อมด้าน authorization และ scoped DB โมดูลผ่านการย้าย เปิดโมดูลสำหรับโรงงานแล้ว ปิดทางเลี่ยง legacy และผ่าน isolation ห้ามเปิดด้วย env flag เดี่ยว

ก่อน cutover ต้องทำรายการ page/direct URL, API ทุก method, Server Action, download/export, attachment, cron, worker และ integration handler ตรวจสิทธิ์ที่ server entry และ repository ทั้งคู่ จำกัด legacy ให้เฉพาะผู้ใช้เดิมกับโรงงานเดิมที่อนุมัติ ปฏิเสธ scoped-only user และ selector ต่างโรงงานแม้เรียกตรง ทดสอบทั้งเส้นทางเก่าและใหม่ รวม cache และ job retry ห้าม fallback เมื่อ authorize ไม่ผ่าน ให้ worker ตรวจ service principal และ mapping ภายในใหม่ก่อน claim และประมวลผลแต่ละ batch ไม่เปลี่ยน payload หรือรหัสของ Sales Hub

## หลักฐานทดสอบ

ใช้ disposable PostgreSQL 18 แยก cluster ใหม่ต่อไฟล์ integration ตามขั้นตอนใน [Phase 1](company-factory-foundation.md) เปลี่ยนเฉพาะ test selector ตามด้านล่าง ตรวจ port และ data directory ก่อนใช้ ห้ามใช้ .env.local กับ integration ทั้งสองชุด ปิดและลบเฉพาะ fixture หลังทดสอบทั้งสองรอบ

scripts/fixtures/factory-isolation.sql ใช้สองบริษัท สองโรงงาน ผู้มีและไม่มีสิทธิ์ ทดสอบด้วย login จริงที่ไม่มี SUPERUSER/BYPASSRLS และไม่ได้เป็นเจ้าของตาราง เปิด ENABLE และ FORCE RLS บน header และ detail ใช้ FOR ALL พร้อม USING และ WITH CHECK ตรวจสามค่าใน context และ membership ใน fixture เท่านั้น จำลองขอบเขต session ภายนอกและข้อผิดพลาด rollback ไม่มีการ login Firebase จริง

- PASS 24 unit รวม 2 ข้อใหม่และ 22 compatibility, 11 isolation integration, 11 membership integration รวม 46 ผ่าน ไม่มี skip
- อ่านแบบลืม predicate ยังเห็นเฉพาะโรงงานตนเอง context หาย ว่าง ผิด หรือขัดกันไม่เปิดข้อมูล แถวอีกโรงงานอ่าน แก้ ลบไม่ได้ ข้าม owner ได้ 42501, read-only DML ได้ 25006, composite FK ได้ 23503, ซ้ำภายในโรงงานได้ 23505
- max=1 A → B → A ใช้ backend PID 42948 หลัง commit และ rollback ไม่มีค่าเดิม เมื่อจำลอง rollback ล้มเหลวเปลี่ยนเป็น 34664 งานซ้อน 12 คำขอ max=2 ใช้ 42276 และ 3664 โดยไม่ปะปน PID เป็นของรอบนี้เท่านั้น
- PASS scoped TypeScript extends ../tsconfig.json และ ESLint เฉพาะไฟล์ที่ระบุ ไม่มีการรัน full suite, full build, full lint, full typecheck, E2E หรือ Identity Access baseline เดิม

```powershell
node --env-file=.env.local scripts/migrate-company-factory-foundation.mjs --check
node --env-file=.env.local scripts/migrate-factory-membership.mjs --check
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-isolation.unit.test.mjs scripts/factory-membership.unit.test.mjs scripts/factory-authorization.unit.test.mjs scripts/factory-database.unit.test.mjs
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-isolation.integration.test.mjs
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-membership.integration.test.mjs
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-isolation.json
node_modules/.bin/eslint.cmd src/server/database/factory-transaction.ts src/server/factories/activation.ts src/server/factories/scoped-database.ts scripts/factory-isolation.unit.test.mjs scripts/factory-isolation.integration.test.mjs
```

Phase 3 สามารถออกแบบตัวเลือกโรงงานภายหลังได้เมื่อได้รับคำสั่ง ยังไม่มีหลักฐาน registration และ approved mapping สำหรับเปิดใช้งานจริง ห้ามเปิดธุรกิจหลายโรงงานจากผลชุดนี้
