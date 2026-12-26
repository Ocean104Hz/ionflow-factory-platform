# การกู้คืนฐานข้อมูลโรงงานใหม่

ทดสอบวันที่ 2026-12-26 บน PostgreSQL 18.6 ที่สร้างชั่วคราวในเครื่อง
ยังไม่เปิด Worker และยังไม่อนุมัติแม่แบบใน [รายงานตรวจ SQL](factory-template-review.md)

## ขอบเขต transaction

`factoryProvisioningGateway.provision(factoryId)` ตรวจแม่แบบก่อนเชื่อมต่อ จากนั้นใช้ connection เดียว
ตรวจตัวตนและล็อกด้วย `pg_advisory_xact_lock` ตามชื่อ schema ที่ได้จาก UUID
การตรวจวัตถุเกิดหลังได้ล็อกในระดับ READ COMMITTED เพื่อเห็นผลที่คำขอก่อนหน้าเพิ่งบันทึก

| สถานะหลังได้ล็อก | สิ่งที่ Gateway ทำ |
|---|---|
| ไม่มีทั้ง 2 role และ schema | สร้างทั้งสามรายการ กำหนดสิทธิ์ สร้าง history รัน 38 ไฟล์ ตรวจผล แล้ว COMMIT ครั้งเดียว |
| มีวัตถุครบ | ตรวจเจ้าของ สมาชิก สิทธิ์ โครงสร้าง และ checksum ครบทุกไฟล์ ปิด transaction โดยไม่เขียนซ้ำ |
| มีเพียงบางส่วน หรือเจ้าของผิด | หยุด เก็บวัตถุเดิมไว้ ตรวจที่มาของวัตถุและประวัติงานก่อนตัดสินใจแก้ |
| ผลตรวจต่างจากค่าที่กำหนด | หยุดและ rollback งานใน transaction นี้ ห้ามแก้ hash ตามฐานที่พบโดยอัตโนมัติ |
| การเชื่อมต่อล้มระหว่าง COMMIT | ทิ้ง connection เดิม ใช้ connection ใหม่ตรวจแบบอ่านอย่างเดียวภายใต้ล็อกเดิมหนึ่งครั้ง |

เมื่อการตรวจซ้ำพบฐานที่ครบและถูกต้อง Gateway ส่งผลสำเร็จ หากไม่พบทั้งสามวัตถุ
จะส่ง `FACTORY_COMMIT_NOT_APPLIED` ให้ผู้เรียกที่ได้รับอนุญาตเริ่มใหม่ด้วย UUID เดิมได้
หากยืนยันไม่ได้จะส่ง `FACTORY_COMMIT_UNCERTAIN` ต้องคงสถานะรอตรวจสอบ
ห้ามสรุปว่าโรงงานพร้อมหรือออก UUID ใหม่แทนงานเดิม ใช้ `verifyFactoryDatabase(factoryId)`
เพื่อตรวจแบบอ่านอย่างเดียวเมื่อการเชื่อมต่อและสิทธิ์พร้อม การตรวจนี้ยังต้องผ่านด่านอนุมัติแม่แบบ
การบันทึกสถานะงานและการกู้คืนคิวของ Worker ยังอยู่นอก transaction นี้

## การตรวจโครงสร้าง

`src/server/platform-admin/provisioning/database-contract.ts` ตรวจ 60 ตารางธุรกิจและ history
เทียบ SHA-256 ของข้อมูล catalog 6 กลุ่ม ได้แก่ relations, columns, constraints, indexes,
behavior และ privileges รวมถึงสิทธิ์ระดับคอลัมน์ สิทธิ์เริ่มต้น และผล has_table_privilege ของแอป
ใช้ข้อมูลจาก schema ว่างสองชุดที่สร้างจากแม่แบบเดียวกันเพื่อกำหนดค่าตั้งต้น
แทนชื่อ schema ที่มาจาก UUID ด้วยเครื่องหมายกลางก่อนเรียงและคำนวณ hash
ไม่รวมแถวธุรกิจหรือค่าปัจจุบันของ sequence

รูปแบบ SQL ที่ PostgreSQL สร้างจาก catalog และลำดับ ACL อาจต่างกันตามรุ่นหรือการตั้งค่า
เมื่อเปลี่ยนแม่แบบหรือรุ่น ให้ตรวจความต่างบนคลัสเตอร์แยกที่ตรงกับรุ่นปลายทางก่อนแก้ค่าที่เชื่อถือ
ผลทดสอบนี้ยังไม่ยืนยัน PostgreSQL 18.7 บน Cloud SQL

## การทดสอบเฉพาะส่วน

คำสั่งที่รันผ่านใน PowerShell จากราก repo

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/factory-template.unit.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target es2017 --lib esnext,dom --module esnext --moduleResolution bundler --allowImportingTsExtensions --types node src/server/platform-admin/provisioning/database-executor.ts
node node_modules/eslint/bin/eslint.js src/server/platform-admin/provisioning/database-gateway.ts src/server/platform-admin/provisioning/provisioner-connection.ts src/server/platform-admin/provisioning/database-contract.ts src/server/platform-admin/provisioning/migration-history.ts scripts/factory-gateway.postgres.test.mjs scripts/fixtures/factory-postgres.mjs scripts/factory-template.postgres.test.mjs
```

ผลรอบแรก 15 ผ่าน ไม่มีข้าม รวมชุด Gateway และ 10 กรณีย่อย ตรวจความล้มเหลวในไฟล์สุดท้าย
การทิ้ง connection เมื่อ rollback ไม่สำเร็จ การขาดการเชื่อมต่อก่อนและหลัง COMMIT
การตรวจซ้ำที่ทำไม่ได้ การเรียกพร้อมกันสองครั้ง และการปฏิเสธเจ้าของหรือสิทธิ์ที่ผิด
TypeScript และ ESLint ผ่านตามขอบเขตคำสั่งข้างต้น

เทสต์ Gateway แทนที่แหล่ง connection และตัวโหลดแม่แบบด้วย fixture ที่ตรวจ hash เอง
รอบล่าสุดใช้บัญชี SCRAM แยกบนคลัสเตอร์ชั่วคราวตาม [ผลทดสอบการเชื่อมต่อ](provisioning-identities.md)
จำลองเหตุขัดข้องที่ขอบเขต client ของ PostgreSQL โดยรัน SQL และ transaction จริง
ยังไม่ได้ทดสอบการล็อกอินหรือการตัดเครือข่ายบน Cloud SQL
เทสต์ยืนยันด้วยว่าเมื่อ PUBLIC ให้ USAGE บน schema public การสร้างต้องหยุด
การถอนสิทธิ์เพื่อทดสอบกรณีผ่านทำเฉพาะในคลัสเตอร์ชั่วคราว
ห้ามนำไปเปลี่ยนสิทธิ์ส่วนกลางโดยไม่ได้ตรวจผลกระทบต่อโรงงานเดิม

ยังไม่ใช้ migration 0003 บนระบบจริง ต้องตรวจการเข้าสู่ระบบของ Worker และ provisioner บนปลายทาง
รวมทั้งตรวจสมาชิก role อีกครั้งเมื่อเพิ่มตัวตนสำหรับ runtime ปัจจุบันการตรวจจะปฏิเสธสมาชิกใหม่ที่ไม่อยู่ในเงื่อนไข
