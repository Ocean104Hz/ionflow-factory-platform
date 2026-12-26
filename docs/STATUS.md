# สถานะ IonFlow Factory Platform

ข้อมูล ณ 26 ธันวาคม 2026 ตามผลที่บันทึกไว้ ยังไม่พร้อมเปิดสร้างโรงงานอัตโนมัติ

## Cloud SQL และระบบจริง

**BLOCKED** ยังไม่ได้ยืนยันสิทธิ์ bootstrap สำหรับขั้นถัดไป ผู้ใช้รายงาน PostgreSQL 18.7 และเคยสำรองข้อมูลสำเร็จ ต้องตรวจความพร้อมกู้คืนอีกครั้ง

APPLIED หมายถึงผู้ใช้ให้ผลการใช้และตรวจ migration แล้ว ส่วน PREPARED หมายถึงมีโค้ดที่จัดเตรียมไว้ ยังไม่ได้ตรวจยืนยันในเครื่อง

| ส่วนงาน | หลักฐาน |
| --- | --- |
| Platform registry migration 0001 | APPLIED and verified |
| Platform runtime read-only connection | User check passed |
| Super Admin authentication and page protection | ทดสอบการปฏิเสธสิทธิ์ด้วย session และ Firebase จำลองแล้ว ยังต้องตรวจระบบจริง |
| Existing Foliar registration | GET returned FF-001, ACTIVE, ID 43fab040-d93d-4769-b5f7-48f21deedfd2 |
| Real factory list and create dialog | GET observed; POST code prepared, no real production creation tested |
| Worker permission migration 0002 | APPLIED and verified; worker NOLOGIN |
| 0003–0006 และ migration event ฝั่ง Hub | ยังไม่ได้ใช้บนระบบจริง |
| Runtime access และผู้ดูแลโรงงาน | [ทดสอบเฉพาะในเครื่อง](factory-runtime-access.md) ยังไม่ยืนยัน Secret Manager และ Firebase จริง |
| Storage และ Sales Hub ของโรงงานใหม่ | เชื่อมโค้ดสอง repository และทดสอบในเครื่องแล้ว ยังไม่ยืนยัน GCS, OIDC, IAM และการอนุมัติจริง ดู [ขอบเขต](factory-services.md) |
| Cloud Run Job and application deployment | Not performed |

- 0001 ยืนยันตาราง `factories`, `platform_admins`, `factory_database_configs`, `factory_provisioning_jobs` และ `factory_audit_logs` ใน `platform_admin` โดยคง schema โรงงานเดิมไว้ ยังไม่ได้พิสูจน์การแยกสิทธิ์ครบทุกโรงงาน
- 0002 ผ่าน `scripts/bootstrap-provisioning-worker.mjs --apply` และ `--verify` ตามที่ผู้ใช้รายงาน worker อัปเดต registry และสถานะงานได้จำกัด เพิ่ม config และ audit ได้ ไม่มีสิทธิ์ใช้ schema น่าน เป็นสมาชิก owner อ่านข้อมูล admin ลบโรงงาน หรือสร้าง schema
- ผู้ใช้อัปเดต `.env.local` และ `.env.example` แล้ว pool เลือก proxy หรือ socket ด้วย NODE_ENV ยังไม่ทดสอบ production socket
- Platform ออก session 8 ชั่วโมงโดยไม่มี Remember Me แต่ใช้ cookie ร่วมกับ factory จึงยังยืนยันไม่ได้ว่าแยก session หรือจำกัดสิทธิ์ได้ 8 ชั่วโมงเสมอ

## ผลทดสอบบน PostgreSQL 18.6 ชั่วคราว

| ส่วนงาน | ผลที่บันทึกไว้ |
| --- | --- |
| Factory template generation | ผ่าน 38 เทมเพลตในสอง schema รวมถึงการปฏิเสธสิทธิ์บางรายการ การ rollback และ replay ดู [ขอบเขตการทดสอบ](factory-template-review.md) |
| 0003 | ทดสอบ [provisioning gateway และบัญชีแยก](provisioning-identities.md) แล้ว |
| Database gateway, migration runner/history, verifier | Atomic DDL, catalog verification, rollback, locked retry and COMMIT reconciliation tested on disposable PostgreSQL 18.6. ดู [การกู้คืน](factory-database-recovery.md) |
| Database executor/backend/gateway integration | Tested through the worker with separate disposable SCRAM logins and 38 pinned test templates |
| 0004 | ผ่านการทดสอบ [รับงาน ลองใหม่ ป้องกันงานเก่าเขียนทับ และกู้คืนงาน](provisioning-job-recovery.md) |
| 0005 | ทดสอบบัญชี SCRAM แยกโรงงาน การลองซ้ำ และสิทธิ์ของ UID แล้ว ดู [ผลตรวจและข้อจำกัดเมนูเดิม](factory-runtime-access.md) |
| 0006 และสัญญา Hub | [ผลตรวจบริการรายโรงงาน](factory-services.md) ผ่านชุด Factory 36/36 และ Hub 23/23 |

ดู [แผนงาน](ROADMAP.md)
