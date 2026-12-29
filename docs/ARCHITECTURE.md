# สถาปัตยกรรมระบบ

ดู [เส้นทางหลายโรงงาน](MULTI-TENANT.md) และ [คู่มือร่วมของสองทีม](CODING-STANDARDS.md) สำหรับการแก้โมดูลธุรกิจ ฉบับรอตรวจทาน

## จากเว็บถึงฐานข้อมูลโรงงาน

1. [หน้า Login](../src/features/login/login.tsx) เลือกโหมดจาก `mode` แล้วส่งคำขอไปยัง [API](API.md) ของโหมดนั้น
2. Route สำหรับทะเบียนเรียก service เพื่อตรวจสิทธิ์และข้อมูล จากนั้น repository บันทึกโรงงาน งาน และ audit ในฐานกลาง
3. Worker รับงานผ่านฟังก์ชันที่ตรวจรอบและขั้นตอนของงาน จากนั้นเรียก database executor เพื่อเตรียม schema ผ่านบัญชี provisioner
4. ก่อนจบงานต้องตรวจฐานข้อมูลและบริการที่เกี่ยวข้องครบ ดู [กฎการเปิดโรงงาน](BUSINESS_RULES.md) และ [สถานะการเชื่อมต่อจริง](STATUS.md)

การแยก schema เป็นเพียงส่วนหนึ่งของการแยกโรงงาน การเลือก connection และการตรวจสมาชิกต้องสอดคล้องกับโรงงานของคำขอด้วย

## โครงสร้างระบบสร้างโรงงาน

ไฟล์ใน [src/server/platform-admin/provisioning/](../src/server/platform-admin/provisioning/)

| ไฟล์ | หน้าที่ |
| --- | --- |
| factory-naming.ts | UUID-derived schema factory_&lt;uuid_without_hyphens&gt;, owner/app suffixes |
| schema-provisioner.ts | Validated schema plan |
| migration-runner.ts | ตรวจ approval, SHA-256 และ digest ของ [ชุด Template](FACTORY-TEMPLATE.md) พร้อมตรวจ wrapper ก่อนเตรียม SQL |
| migration-history.ts | _platform_migrations history and checksum comparison |
| job-pools.ts, job-identity.ts | Job-only login targets, membership/privilege verification and SET LOCAL ROLE |
| provisioner-connection.ts | Read-only readiness and provisioner pool shutdown |
| database-gateway.ts | Per-factory transaction, DDL, migrations, verified replay and uncertain COMMIT handling |
| database-contract.ts | ตรวจ PostgreSQL 18 catalog และ app ACL ตาม contract ที่ตรึงไว้ |
| database-backend.ts, database-executor.ts | Typed orchestration and result checks; avoid further redundant wrappers |
| provisioning-database.ts | Restricted worker pool and verified transactions |
| provisioning-repository.ts | Calls 0004 guarded claim and transition functions with attempt and expected step |
| provisioning-worker.ts | Real database executor, service contracts, bounded retry and recovery |
| provisioning-completion.ts | Requires database and service checks before atomic completion, reconciles lost commit replies |
