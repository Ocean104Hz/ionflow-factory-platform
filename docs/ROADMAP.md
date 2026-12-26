# แผนงาน IonFlow Factory Platform

ดู [สถานะและข้อจำกัด](STATUS.md) ก่อนเริ่มงาน

## 1. สิทธิ์และบริการรายโรงงาน

- [x] เชื่อม [สิทธิ์ฐานข้อมูลและผู้ดูแลโรงงาน](factory-runtime-access.md) ใน Worker และ API ตรวจสมาชิก ทดสอบบน PostgreSQL ชั่วคราว
- [ ] เตรียมการออก secret แยกโรงงานอย่างปลอดภัย ทดสอบ ADC, Firebase และ socket ในสภาพแวดล้อมแยก และวางแผนเปลี่ยนเวอร์ชัน secret
- [ ] ตรวจสิทธิ์เมนู stock_raw_material_codes และ stock_customer_materials กับเจ้าของระบบก่อนแก้ seed และเกณฑ์ทดสอบ sidebar
- [x] เชื่อม [พื้นที่เก็บไฟล์ สินค้า คำสั่งผลิต และ callback รายโรงงาน](factory-services.md) และทดสอบโค้ดสอง repository ในเครื่อง
- [ ] ตรวจ bucket, IAM, service account แยกทิศทาง การอนุมัติจริงใน Hub และทดสอบสองโรงงานกับ GCS และ OIDC บนระบบแยก
- [ ] เชื่อมโมดูลไฟล์แนบ รายการใบส่งของ ใบแจ้งหนี้ และ event อื่นหลังตรวจสัญญาและสิทธิ์ทั้งสองฝั่ง วางกำหนดเรียก outbox ซ้ำ
- [ ] Remove hardcoded factory routing incrementally: config/factory-targets.json, src/server/database/config.ts, src/server/database/database.ts, src/server/auth/access-repository.ts, material issue pool, migration scripts and Sales Hub source mapping. Earlier review identified numerous hardcoded foliar_fertilizer references; verify current count. New schemas alone do not make the application tenant-aware.
- [ ] Finish management API and real enable/disable enforcement across server routes, APIs, sessions and jobs. Retain data; no deletion feature. Verify Super Admin authorization and CSRF/origin independently.

## 2. การทดสอบและเตรียม worker

- [ ] Add focused tests for rollback, retry, checksum mismatch, unsafe templates, authorization and cross-factory isolation.
- [ ] ตรวจการทำงานพร้อมกัน ความถูกต้องของ catalog บน PostgreSQL รุ่นเป้าหมาย การใช้ cookie ร่วมกัน และการเลือก socket เมื่อรัน production mode ในเครื่อง
- [ ] เตรียม [Cloud Run Job และบัญชีแยกจากเว็บ](DEPLOYMENT.md)
- [ ] เทียบ lease 12 นาที จำนวนครั้งสูงสุด 3 ครั้ง และช่วงรอก่อนลองใหม่กับ timeout และเวลาตอบกลับของบริการ

## 3. ลำดับก่อนเปิดใช้งาน

- [ ] Review and safely apply migration migrations/platform/0003_factory_provisioning_gateway.up.sql only after role/login design and target preflight are verified. Do not rerun 0001 or 0002.
- [ ] Review and apply migrations/platform/0004_provisioning_job_recovery.up.sql after 0003 and queue preflight. It revokes direct worker writes granted in 0002. Verify the restricted functions, job ACLs and locks before starting a worker.
- [ ] ตรวจ [0005 และงานเก่าที่ไม่มี UID](factory-runtime-access.md) หลัง 0004 ตรวจการกู้คืนและสิทธิ์ก่อนใช้จริง
- [ ] ตรวจ [0006 และ migration event ฝั่ง Sales Hub](factory-services.md) บนแต่ละเป้าหมาย ตรวจการล็อก ประวัติและแผนกู้คืนก่อนนำไปใช้
- [ ] Verify end-to-end on safe isolated test data: create through web, queue claim, schema/migrations, admin login, operational data, storage, Sales Hub, disable, retry and isolation from Nan. Only then approve manifest and enable provisioning in intended environment. Application deployment remains user-managed.
