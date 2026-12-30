# AGENTS.md — IonFlow Factory Platform

## มาตรฐานร่วมของทีมธุรกิจและ Platform • รอตรวจทาน

กฎเดิมด้านความปลอดภัย ฐานข้อมูล และการอนุมัติด้านล่างยังใช้ตามเดิม ส่วนที่เพิ่มในชุดนี้เป็นร่างสำหรับทีม ดู [สารบัญและความหมายสถานะ](docs/CODING-STANDARDS.md) ก่อนแตะไฟล์ อ่าน AGENTS.md ตามลำดับจาก root ถึง directory ที่แก้ และอ่านคู่มือทุกโมดูลที่ข้อมูลไหลผ่าน รวมทั้งฝั่งอ่านและเขียน

- **REQUIRED** ตรวจ diff ทั้ง staged, unstaged และ untracked กับฐานของ PR ก่อนแก้และหลังรวมงาน เก็บงานอีกฝ่ายไว้ ตรวจตาม [PR Checklist](docs/PR-CHECKLIST.md) โดยเฉพาะเมื่อแก้ไฟล์ร่วม ห้ามเปลี่ยนสถาปัตยกรรมโดยไม่ได้รับอนุมัติ
- **REQUIRED** [Factory Context](docs/MULTI-TENANT.md) ต้องมาจาก server ทุกครั้ง ใช้ [สัญญา API](docs/API-CONTRACT.md) และ [ขอบเขตฐานข้อมูล](docs/DATABASE.md) เดิม ห้ามเพิ่มชื่อบริษัท ชื่อโรงงาน schema หรือรหัสโรงงานตายตัวในส่วนใช้ร่วม ห้าม fallback ไป Foliar เมื่อหาโรงงานไม่ได้
- **REQUIRED** ปฏิบัติตาม [กฎ Migration](docs/MIGRATION-RULES.md) ห้ามเลขใหม่ชน ห้ามแก้ไฟล์เผยแพร่แล้ว ตรวจผลต่อ [Factory Template](docs/FACTORY-TEMPLATE.md) ทุกครั้งที่แก้ schema และเลือก [Focused Tests](docs/TESTING-RULES.md) จากผลกระทบ
- **IMPLEMENTED** แยก [Release A และ B](docs/release-verification.md) ใน Part 4 ทีมพัฒนาควบคู่ได้โดยรักษา contract ร่วม การแก้โค้ดฝั่งหนึ่งไม่อนุมัติการเปิดใช้งานอีกฝั่ง สถานะยึด [STATUS](docs/STATUS.md) เท่านั้น

## ก่อนเริ่มงาน

อ่าน [ภาพรวมและโครงสร้าง](README.md) ตรวจ branch, working tree, diff, คำสั่งใน repo และเวอร์ชันจาก package files ก่อนแก้ไข อ่าน [สถานะ](docs/STATUS.md) และ [งานส่งต่อ](handoffs/CURRENT.md) ก่อนเริ่มงานทุกครั้ง

- ใช้ [Final Roadmap](docs/ROADMAP.md) เป็นแผนหลัก ทำตามลำดับ Part 1–5 ห้ามเพิ่ม Phase หรือ Feature นอกขอบเขตโดยไม่ได้รับอนุมัติ ห้ามทำงานที่เสร็จแล้วซ้ำหากไม่มีหลักฐานว่าพบปัญหา
- หากงานหนึ่ง BLOCKED ให้หยุดเฉพาะส่วนที่ติดเงื่อนไข ระบุหลักฐานและสิ่งที่จะปลดล็อก แล้วทำงานในขอบเขตเดิมที่ไม่ติด dependency ต่อทันที ห้ามวนตรวจเรื่องเดิมหรือเขียนแผนและเอกสารซ้ำโดยไม่มีข้อมูลใหม่
- ตรวจ working tree เอกสารที่มีอยู่และประวัติ migration ของทั้งสอง repository ก่อนทำงานร่วมกัน รักษางานที่ยังไม่ได้ commit เมื่อมี blocker ให้หยุดเฉพาะส่วนที่ติดขัด
- คง FACTORY_PROVISIONING_ENABLED=false และ FACTORY_SERVICES_ENABLED=false จนได้รับอนุมัติ แยกผลทดสอบจำลองจากระบบจริง การทดสอบ Cloud และ Production Build ต้องได้รับอนุมัติขอบเขตล่วงหน้า

- Preserve Foliar Fertilizer production and Sales Hub integration. Use registered metadata for factory names. Never hardcode factory names, locations, codes or credentials in reusable business logic.
- Explain changes in Thai, in plain language, with exact file paths and replacement locations. Prefer concrete implementation over repeated planning. When working with a user who edits manually, provide complete replacement code or precise before/after snippets.
- Inspect actual source and directly affected callers before editing. Preserve unrelated changes, existing UI theme and working factory workflows. Do not assume remote code matches the local working tree.
- Use engineering-orchestrator as execution policy owner and nextjs-product-architect for stack-specific implementation when available. Use Firebase/GCP specialist guidance when applicable. Do not require skill installation or new credentials merely to continue existing work.
- Add focused regression tests for changed behavior using the existing runner. Run only verified selectors for affected modules. No automatic full build, full lint, repository-wide typecheck or full test suite unless explicitly authorized or required by existing project instructions. Never bypass required CI checks.
- Do not commit, push, merge, deploy, change IAM or rotate secrets without explicit authorization. Application deployment is user-managed. Provide a truthful Conventional Commit suggestion after each meaningful step.
- Never request or log passwords, tokens, session cookies, service-account keys or database connection strings. Keep secrets outside Git and client bundles.

## Authentication

Reuse central Firebase identity, not factory membership, for platform administrators. Existing src/server/auth/firebase-admin.ts verifies ID tokens and session cookies with revocation checking (true); existing factory login requires verified email and factory membership. Preserve /api/auth/login, /login, /dashboard and factory authorization behavior.

Preserve both login flows documented in README.md, including platform session issuance without Remember Me. Existing CSRF endpoint /api/auth/csrf, trusted Origin checks, CSRF validation and secure cookie options must remain intact. Never authorize from a browser-supplied role or email alone. Check verified Firebase UID against active platform_admin.platform_admins on every protected server request. Database/auth outages must fail closed.

## Database and provisioning boundaries

Part 4 ใช้ ionflow-central-postgres ฐาน production และ platform_admin เดิม แยก schema และ roles รายโรงงาน ห้ามแก้ PUBLIC ACL หรือสิทธิ์ 12 บัญชีเดิมเพื่อให้ผ่าน ตรวจ [ขอบเขตสิทธิ์](docs/provisioning-identities.md) จาก effective privileges ทั้ง Job, login, owner และ app ไม่ถือว่า USAGE บน public เพียงอย่างเดียวให้สิทธิ์ข้อมูล Sandbox อยู่ในสถานะ ON HOLD ไม่บังคับสร้าง project, instance หรือกู้สำเนาใหม่ ยืนยันประวัติว่า 0003 ยังไม่ถูกใช้บนเป้าหมายก่อนพิจารณารุ่นแก้ไข ห้ามเปลี่ยนไฟล์ที่ใช้แล้ว

Runtime role may read registry/admin/config/job tables, insert factory metadata and pending jobs, update permitted factory metadata, and append audit records. It cannot directly change factory status, delete factories, manage admins or provision schemas. Verify actual grants before relying on them. Keep privileged provisioning separate from web runtime.

Do not rerun 0001 or 0002 or recreate bootstrap roles or tables. Never expose job or bootstrap credentials or memberships to web. Use secret references only in the registry.

Keep FACTORY_PROVISIONING_ENABLED=false and template manifest REVIEW_REQUIRED, executable=false. No fake successful access/storage/Sales Hub implementations. Do not run a real factory creation against production just to test UI.

Keep the trusted runtime release list empty pending isolation, concurrency, privilege and end-to-end checks. Test snapshots do not approve a release. The wrapper regex is not a SQL parser.

Keep the roles, schema, migrations, history and verification in one transaction. Reject partial objects or drift without repair or deletion. Preserve locked read-only reconciliation for uncertain COMMIT. Revalidate the pinned catalog against the target PostgreSQL version in isolation before release.

Keep platform_provisioning_worker and platform_schema_provisioner NOLOGIN. Use separate *_login roles with SET TRUE, INHERIT FALSE and ADMIN FALSE. Production remains blocked pending bootstrap preflight, backup recheck, 0003, separate secret provisioning and login verification. Never give job credentials or memberships to web. Verify PUBLIC access without changing shared grants automatically. CREATEROLE, database CREATE and indirect owner SET access remain privileged.

Preserve the single database step and 0004 worker permission boundary. Require durable idempotency keys and stale-attempt handling in real external integrations. Test doubles belong only in scripts. After platform 0009, activation requires verified database, template, tenant isolation, admin identity and membership, runtime access and private storage. Keep [Sales Hub](docs/factory-services.md) disabled per factory until separately bound, approved and verified.

## Migration and release policy

When a schema change is in scope, prepare, apply and verify the intended migration on the explicitly identified and authorized target if access is available. Before execution verify database/instance/schema/role, migration history, expected impact, backup/recovery and rollback/forward-fix plan. Prefer additive compatible changes. Stop on unexpected state or failed checks. Destructive operations or unapproved data loss/downtime require a separate decision. Do not reset databases or rewrite applied migrations. Never silently substitute a different database. If access is missing, report the blocker and continue independent work. Do not deploy applications as part of migration execution.

## Completion report

For every implementation step report changed files, behavior, focused tests added, exact checks actually executed and PASS/FAIL/NOT RUN/BLOCKED status, unverified risks, migration status and target, deployment status, and a proposed commit title. Do not claim success without evidence.

Update [STATUS.md](docs/STATUS.md) with confirmed evidence, [ROADMAP.md](docs/ROADMAP.md) for remaining work, [CHANGELOG.md](CHANGELOG.md) for change history and [CURRENT.md](handoffs/CURRENT.md) for the next task. Link to the authoritative document instead of copying it.
