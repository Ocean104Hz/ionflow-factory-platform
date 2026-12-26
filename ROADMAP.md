# แผนงาน IonFlow Factory Platform

ดู [สถานะและข้อจำกัด](STATUS.md) ก่อนเริ่มงาน

## 1. สิทธิ์และบริการรายโรงงาน

- [ ] เชื่อมสิทธิ์แอปและบัญชีผู้ดูแลตาม [งานส่งต่อ](handoffs/CURRENT.md)
- [ ] Implement factory-specific storage and Sales Hub identity/mapping using verified contracts in both repositories. Preserve existing Foliar integration.
- [ ] Remove hardcoded factory routing incrementally: config/factory-targets.json, src/server/database/config.ts, src/server/database/database.ts, src/server/auth/access-repository.ts, material issue pool, migration scripts and Sales Hub source mapping. Earlier review identified numerous hardcoded foliar_fertilizer references; verify current count. New schemas alone do not make the application tenant-aware.
- [ ] Finish management API and real enable/disable enforcement across server routes, APIs, sessions and jobs. Retain data; no deletion feature. Verify Super Admin authorization and CSRF/origin independently.

## 2. การทดสอบและเตรียม worker

- [ ] Resolve immediate blockers above and add focused tests for rollback, retry, checksum mismatch, unsafe templates, authorization and cross-factory isolation.
- [ ] ตรวจการทำงานพร้อมกัน ความถูกต้องของ catalog บน PostgreSQL รุ่นเป้าหมาย การใช้ cookie ร่วมกัน และการเลือก socket เมื่อรัน production mode ในเครื่อง
- [ ] Package isolated Cloud Run Job ionflow-factory-provisioner in existing repository (approved architecture A). Proposed project ionflow-foliar-fertilizer, region asia-southeast3, one task, CPU 1, 512 MiB, timeout 10 min, retries 0 pending recovery design. These are proposals, not deployed resources. Include migrations in job artifact, separate service identity/secrets, controlled queue trigger, logs and cleanup. Web service must not receive privileged credentials.
- [ ] เทียบ lease 12 นาที จำนวนครั้งสูงสุด 3 ครั้ง และช่วงรอก่อนลองใหม่กับ timeout และเวลาตอบกลับของบริการ

## 3. ลำดับก่อนเปิดใช้งาน

- [ ] Review and safely apply migration migrations/platform/0003_factory_provisioning_gateway.up.sql only after role/login design and target preflight are verified. Do not rerun 0001 or 0002.
- [ ] Review and apply migrations/platform/0004_provisioning_job_recovery.up.sql after 0003 and queue preflight. It revokes direct worker writes granted in 0002. Verify the restricted functions, job ACLs and locks before starting a worker.
- [ ] Verify end-to-end on safe isolated test data: create through web, queue claim, schema/migrations, admin login, operational data, storage, Sales Hub, disable, retry and isolation from Nan. Only then approve manifest and enable provisioning in intended environment. Application deployment remains user-managed.
