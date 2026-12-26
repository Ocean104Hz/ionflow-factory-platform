# ประวัติการเปลี่ยนแปลง

## 2026-12-26 — งานในเครื่องที่ยังไม่ได้เผยแพร่

- เพิ่ม [Storage และ Sales Hub รายโรงงาน](docs/factory-services.md) แยก UUID และบัญชีบริการ พักงานรอผู้ดูแล Hub ผ่าน 0006 และทดสอบการป้องกันการเข้าถึงข้ามโรงงาน

- ผูก UID ผู้ดูแลจาก Firebase ตั้งแต่สร้างคำขอ เพิ่ม 0005 และการเข้า PostgreSQL แยกโรงงานผ่าน Secret Manager พร้อม API ตรวจสมาชิกและทดสอบการกู้คืน ดู [ขอบเขตและผลตรวจ](docs/factory-runtime-access.md)

- แก้ชื่อและสิทธิ์ของเทมเพลต 0007 ที่ 0023 ต้องใช้ ป้ายกำกับใน 0001 และการคำนวณ checksum เมื่อไฟล์ใช้รูปแบบขึ้นบรรทัดใหม่ต่างกัน ดู [บันทึกการตรวจเทมเพลต](docs/factory-template-review.md)
- เพิ่มการตรวจประวัติ migration และโครงสร้างฐานข้อมูล รวมถึงการตรวจซ้ำเมื่อไม่ได้รับผล COMMIT ดู [การกู้คืนฐานข้อมูล](docs/factory-database-recovery.md)
- แยกบัญชีเข้าใช้งานของ worker และ provisioner ออกจากบทบาท NOLOGIN และเชื่อม database executor กับขั้นตอนรับงาน ลองใหม่ และกู้คืนงาน ดู [การกู้คืนงาน](docs/provisioning-job-recovery.md)
- จัดเอกสารโครงการแยกตามหน้าที่ ดู [สารบัญ](README.md)

## Phase 1 — ผลตรวจต้นแบบ UI เดิม

ผลด้านล่างเป็นบันทึกย้อนหลัง ไม่มีวันที่ระบุ และไม่ได้ยืนยันผลของโค้ดปัจจุบัน

No component/browser UI framework is installed. The existing narrow Node source-contract file and the new branding-logic tests use built-in Node tests and the already-installed TypeScript transpiler (not type checking).

| Check / command | Result |
| --- | --- |
| Inspect package.json, AGENTS.md, app sources, local Next.js routing/client guides | PASS — source inspection |
| `npx --yes shadcn@latest add button card badge input textarea select tabs dialog alert-dialog dropdown-menu sheet tooltip separator skeleton table label --yes` | PASS — 16 primitive files generated |
| `npm install class-variance-authority lucide-react tw-animate-css` | PASS — required primitive dependencies installed |
| `npx --yes prettier@3.6.2 --write app src scripts/factory-ui.contract.test.mjs components.json` | PASS — source formatting only; no tests/build/typecheck |
| `git diff --check` | PASS — no whitespace errors (Git reports LF/CRLF notices) |
| `rg -n '\\bany\\b\|fetch\\(\|process\\.env\|https?://' app src -g '*.ts' -g '*.tsx'` | PASS — no matches in application source |
| Component/browser UI tests | NOT RUN - no existing scoped UI test runner available |
| `node --test scripts/factory-ui.contract.test.mjs scripts/factory-branding.unit.test.mjs` | PASS — focused source/branding checks; sandbox spawn was blocked (EPERM), then rerun with approval |
| Build / lint / typecheck / E2E / coverage | NOT RUN — not authorized |
| Desktop/tablet/mobile visual inspection | NOT RUN — responsive classes implemented, browser appearance not verified |

The source contract file checks shell links/Sheet, Production Order columns and section order, semantic badge tones, table overflow and shared dialog structure. It does not prove runtime rendering, keyboard operation, or interaction correctness.

Dependency installation reported **5 high-severity audit findings** in the installed dependency tree. They were not investigated or auto-fixed in this UI phase; do not treat this template as production-ready.
