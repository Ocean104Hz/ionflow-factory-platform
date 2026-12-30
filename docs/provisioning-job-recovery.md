# การรับงานและกู้คืนงานสร้างโรงงาน

ทดสอบวันที่ 26 ธันวาคม 2026 บน PostgreSQL 18.6 ชั่วคราว ใช้ 0003 และ 0004 ในคลัสเตอร์ทดสอบเท่านั้น
ยังไม่ได้เปิด Worker หรืออนุมัติแม่แบบบนระบบจริง

บันทึกด้านล่างเป็นผลตรวจระยะ 0004 สำหรับพฤติกรรมล่าสุดให้ดู [สิทธิ์ 0005](factory-runtime-access.md) และ [การรออนุมัติ 0006](factory-services.md)

## เส้นทางการทำงาน

`runProvisioningWorker(services)` ทำงานครั้งละหนึ่งงาน หากปิด flag, แม่แบบยังไม่ได้รับอนุมัติ
หรือขาดบริการจริง จะคืน BLOCKED ก่อนรับงาน การเรียกครั้งเดียวไม่ได้สร้าง scheduler
ตัวเรียก Job ต้องกลับมาเรียกอีกครั้งเมื่อถึงกำหนด retry หรือมีงานค้าง

1. เว็บตรวจ Firebase และ Super Admin แล้วเขียนโรงงาน งาน และ FACTORY_CREATED ใน transaction เดียว
   0004 ตรวจ factory ID, job ID, รหัส, ชื่อ, สถานะ, เวลาที่ฐานข้อมูลสร้างทั้งสามแถว และ UID ที่ยัง active
   อาศัยเว็บที่เชื่อถือได้ในการระบุตัวตนจาก session ไม่ให้ Worker อ่านตารางผู้ดูแลโดยตรง
   งานที่หลักฐานไม่ครบ โรงงานที่แก้ไขแล้ว หรือมี config อยู่ จะไม่ถูกหยิบ ตรวจกรณีเหล่านี้แยกก่อนดำเนินการ
2. ฟังก์ชัน `claim_factory_job()` ล็อกแถวงานและโรงงานด้วย FOR UPDATE SKIP LOCKED
   รับเฉพาะ PENDING ที่ถึงเวลา หรือ RUNNING ที่หมดเวลาแล้ว เพิ่ม attempt และออกสิทธิ์ทำงาน 12 นาที
   ฟังก์ชัน `transition_factory_job` ตรวจ factory ID, job ID, attempt, ขั้นตอนเดิม สิทธิ์ และเวลาจากฐานข้อมูล
   เมื่อขั้นตอนสำเร็จจะต่อเวลาอีก 12 นาที การหมดเวลาไม่ยกเลิกคำขอที่ส่งไปยังบริการอื่นแล้ว
3. PROVISIONING_DATABASE เรียก Database Executor จริงครั้งเดียว หากรอบก่อนอาจสร้างฐานสำเร็จแล้ว
   จะตรวจ owner, สิทธิ์, catalog และประวัติ ทุกไฟล์ใน manifestก่อน สร้างใหม่เฉพาะเมื่อยืนยันว่าไม่มีวัตถุ
   ถ้าผ่านขั้นตอนฐานไปแล้วจะตรวจซ้ำแบบอ่านอย่างเดียวเมื่อกลับมาทำงาน
4. หลัง 0009 ทำ CONFIGURING_ACCESS → CONFIGURING_STORAGE แล้วเข้า VERIFYING โดยตรง [ขั้นตอนเชื่อม Hub](factory-services.md) ใช้ lease แยกหลัง ACTIVE
   แต่ละบริการต้องใช้ `jobId:step` เป็นคีย์คงเดิมเมื่อเรียกซ้ำ ตรวจผลที่เคยทำไว้ และปฏิเสธ attempt ที่เก่ากว่า
   ห้ามใช้เลขรอบเป็นส่วนหนึ่งของคีย์ ขอบเขตของการป้องกันใน 0004 คือการเขียน registry
   การป้องกันผลซ้ำภายนอกต้องทำและทดสอบในระบบปลายทางด้วย
5. VERIFYING ตรวจฐาน Template และสิทธิ์ข้ามโรงงานอีกครั้ง ตรวจ Storage และ Runtime Access ให้ตรงกับ factory ID
   ต้องยืนยัน UID ผู้ดูแล และส่งเพียงชื่อทรัพยากร Secret Manager ที่ระบุเลขเวอร์ชัน
   จากนั้นบันทึก config, ACTIVE, COMPLETED และ audit ใน transaction เดียว
   ฟังก์ชัน SQL ไว้ใจ Worker ให้ยืนยันบริการภายนอก จึงต้องจำกัดการเข้าถึงบัญชี Worker

## นโยบาย retry ที่ใช้ในการทดสอบ

| เหตุการณ์ | ผล |
|---|---|
| ข้อผิดพลาดชั่วคราวตามรายการใน worker หรือ RetryableProvisioningError | PENDING ที่ขั้นตอนเดิม รอ 1 นาทีหลังรอบแรกและ 2 นาทีหลังรอบสอง |
| รอบที่สามยังล้ม หรือหมดเวลาไปสามรอบ | FAILED เมื่อบันทึกผลหรือเมื่อมีผู้เรียกรับงานค้างอีกครั้ง หยุดให้ตรวจสอบ |
| ความผิดปกติถาวร เช่น schema เปลี่ยนหรือหลักฐานไม่ผ่าน | FAILED ไม่สร้าง job ใหม่ ไม่ลบวัตถุที่ commit ไปแล้ว |
| ไม่รู้ผล COMMIT ตอนรับงาน | BLOCKED พร้อม CLAIM_COMMIT_UNCERTAIN ไม่เริ่มผลข้างเคียงจากงานที่ยังยืนยันไม่ได้ |
| ไม่รู้ผลตอนเลื่อนขั้นตอนหรือบันทึกข้อผิดพลาด | DEFERRED ไม่เขียนสถานะซ้ำ จากนั้นให้รอบใหม่อ่าน checkpoint หลังหมดเวลา |
| คำตอบ COMMIT สุดท้ายหาย | ตรวจผลด้วย connection ที่ขอใหม่ ยอมรับเฉพาะกรณีที่งาน รอบ โรงงาน และ config ตรงกันครบ มิฉะนั้น DEFERRED |

กำหนด 12 นาทีต่อขั้นตอนและไม่เกิน 3 รอบต่อ job เพื่อทดสอบ โดยอิงข้อเสนอ Job timeout 10 นาที
[Part 3](cloud-automation.md) เพิ่ม heartbeat เมื่อเข้าขั้น ตรวจ lease, attempt และ step พร้อมต่ออายุใน ADVANCE ตามเดิม ไม่มีการยืดเวลาให้ขั้นที่ค้างเกิน timeout ตรวจ 0008 และสิทธิ์ฟังก์ชันก่อนเปิด Job
ไม่มี API ให้กด retry งาน FAILED เอง ห้ามแก้สถานะหรือลบ history เพื่อบังคับรันซ้ำ

## เงื่อนไขก่อนใช้กับ production

- เป้าหมาย `ionflow-data-prod:asia-southeast3:ionflow-central-postgres` ฐาน `production` schema `platform_admin`
  ยังไม่มีช่องทาง bootstrap ที่ยืนยันได้ ต้องตรวจ backup, การกู้คืน, สิทธิ์และประวัติ migration ใหม่ก่อนใช้จริง
  ตรวจ [บัญชีและข้อจำกัดของ 0003](provisioning-identities.md) ก่อนเสมอ
- ปิด Worker และตรวจคิวเก่า 0004 จะล็อกตารางงานชั่วคราวและหยุดหากมี RUNNING หรือ PENDING ที่มีขั้นตอนเดิม
  ต้องตรวจวัตถุและประวัติงานเหล่านั้นโดยตรงก่อน ไม่ใช้ 0001 หรือ 0002 ซ้ำ
- 0004 ถอนสิทธิ์เขียนตารางโดยตรงที่เคยให้ Worker ใน 0002 เหลืออ่านสถานะและเรียกฟังก์ชันที่จำกัดสิทธิ์
  ตัวตรวจรุ่น 0002 คาดหวังสิทธิ์เดิม จึงไม่ใช้เป็นเกณฑ์หลัง 0004 ให้ตรวจ job-identity.ts และสิทธิ์ฟังก์ชันแทน
  หากเกิดข้อผิดพลาดก่อน COMMIT ให้ rollback หากผลไม่แน่นอน ให้ตรวจ columns, ACL และ functions ก่อนทำต่อ
  ถ้า commit ไปแล้วให้ปิด Job เก็บประวัติและวาง migration แก้ไข ห้ามคืนสิทธิ์กว้างให้ Worker อัตโนมัติ
- ตรวจเวอร์ชัน PostgreSQL บนเป้าหมายและทดสอบบริการจริงก่อนอนุมัติระบบ
  ยังไม่มีการ deploy เปลี่ยน IAM หรือสร้างข้อมูลโรงงานจริง

## ผลตรวจเฉพาะส่วน

PASS 29/29 ไม่มีข้าม รวมชุดหลักและกรณีย่อย ทดสอบการสร้างผ่าน factory-repository,
การแย่งงาน, การปฏิเสธผู้ดูแลที่ถูกระงับ, lock, attempt เก่า, retry ครบเพดาน,
การขาดการตอบกลับ และการปฏิเสธ activation ที่ไม่มีหลักฐานถูกต้อง
ใช้ registry จำลอง บัญชี SCRAM จริงในคลัสเตอร์ชั่วคราว และ snapshot SQL ที่ตรึง hash
จำลองบริการภายนอกเฉพาะในเทสต์ ไม่ได้ทดสอบ Firebase, Storage หรือ Sales Hub จริง
TypeScript และ ESLint ผ่านเฉพาะส่วนที่ระบุ

```powershell
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/factory-gateway.postgres.test.mjs scripts/factory-template.postgres.test.mjs scripts/factory-template.unit.test.mjs scripts/job-database.unit.test.mjs scripts/provisioning-worker.postgres.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck --target es2017 --lib esnext,dom --module esnext --moduleResolution bundler --allowImportingTsExtensions --types node src/server/platform-admin/provisioning/provisioning-worker.ts
node node_modules/eslint/bin/eslint.js src/server/platform-admin/provisioning/database-backend.ts src/server/platform-admin/provisioning/database-executor.ts src/server/platform-admin/provisioning/provisioning-repository.ts src/server/platform-admin/provisioning/provisioning-completion.ts src/server/platform-admin/provisioning/provisioning-worker.ts src/server/platform-admin/provisioning/job-identity.ts src/server/platform-admin/provisioning/provisioning-database.ts scripts/fixtures/job-identities.mjs scripts/factory-gateway.postgres.test.mjs scripts/provisioning-worker.postgres.test.mjs
```
