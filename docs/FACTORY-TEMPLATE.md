# Factory Template สำหรับการแก้โมดูล • รอตรวจทาน

ใช้คู่กับ [ประวัติการตรวจ Template ชุดเดิม](factory-template-review.md) และ [กฎ Migration](MIGRATION-RULES.md) ส่วนนี้ระบุผลกระทบจาก PR ธุรกิจ ไม่เปลี่ยนเกณฑ์อนุมัติเดิม

| สถานะ | ไฟล์ | ตรวจอะไรเมื่อแก้ |
| --- | --- | --- |
| IMPLEMENTED | [generator](../scripts/prepare-factory-template.mjs) | อ่าน up SQL จากราก migrations เรียงชื่อ แปลง CRLF เป็น LF และแปลง schema/role พร้อมข้อยกเว้นรายไฟล์ มีการเขียน SQL และ manifest จริง จึงไม่ใช่คำสั่งอ่านอย่างเดียว |
| IMPLEMENTED | [manifest](../migrations/factory-template/manifest.json) และ [line endings](../.gitattributes) | รายการ 46 ไฟล์ใน snapshot นี้ ใช้ SHA-256 ของไบต์ SQL ตรวจชื่อเต็ม ลำดับ และ LF ร่วมกัน |
| IMPLEMENTED | [runner](../src/server/platform-admin/provisioning/migration-runner.ts) | prepareFactoryMigrations ตรวจจำนวน ชื่อซ้ำ hash การอนุมัติและ release digest ตามลำดับ extractMigrationBody ตรวจ wrapper เท่านั้น trusted list ยังว่าง |
| IMPLEMENTED | [history](../src/server/platform-admin/provisioning/migration-history.ts) → [executor](../src/server/platform-admin/provisioning/database-executor.ts) → [gateway](../src/server/platform-admin/provisioning/database-gateway.ts) → [catalog](../src/server/platform-admin/provisioning/database-contract.ts) | ประวัติแยก schema ตาม UUID ใช้ชื่อเต็ม ตรวจ checksum ก่อนข้ามงานเดิม สร้างและยืนยัน catalog ใน transaction เดียว |
| LEGACY EXCEPTION | [0041](../migrations/0041_production_pending_packing.up.sql) กับ [0042](../migrations/0042_pending_packing_compatibility.up.sql) | ใน working tree นี้ generator ข้ามเฉพาะชื่อ 0042 ที่ซ่อมฐานเก่า ฐานใหม่มีโครงสร้างจาก 0041 แล้ว สิทธิ์ระดับคอลัมน์ของ Foliar ใน 0042 ไม่ได้ส่งต่ออัตโนมัติ |

## หลักฐานใน PR ที่เปลี่ยน schema

1. **REQUIRED** จำแนกว่าโรงงานใหม่ต้องมี object, module, grant, index, config หรือ seed ใด ตรวจสิ่งที่ต้องสร้างก่อนและผลกับข้อมูลเดิม ถ้าเป็นการซ่อมเฉพาะฐานต้องพิสูจน์ว่า fresh schema ได้ผลที่ต้องการอยู่แล้ว
2. **REQUIRED** ตรวจ diff ต้นฉบับกับ output ทีละไฟล์ ตรวจ placeholder `__FACTORY_SCHEMA__`, `__FACTORY_OWNER__` และ `__FACTORY_APP__` ตามการใช้งาน ระวังข้อมูลธุรกิจจริง ค่าตายตัว และ DDL ที่ชี้ฐานอื่น ห้ามถือว่าผ่าน regex แล้วปลอดภัย
3. **REQUIRED** หากต้องเพิ่มไฟล์ ให้ตรวจจุดตรึงจำนวนใน generator, runner, test และ catalog ด้วย ไม่ยึด 46 เป็นกฎถาวรหรือเปลี่ยนจำนวนเพื่อกลบไฟล์หาย ตรวจ checksum ทั้งก่อนและหลัง checkout ไม่มีการแก้ประวัติที่ apply แล้ว
4. **REQUIRED** ใช้ [การทดสอบบนฐานชั่วคราว](TESTING-RULES.md) ตรวจสองโรงงาน ตาราง role grants ลำดับ dependency การย้อนทั้ง transaction และการ retry โดยไม่เขียนซ้ำ หยุดที่ drift และใช้ [ขั้นตอนกู้คืน](factory-database-recovery.md)
5. **REQUIRED** รักษา REVIEW_REQUIRED, executable=false และ trusted list ว่าง การปรับ manifest หรือ test snapshot ไม่อนุมัติการเปิดใช้งาน
