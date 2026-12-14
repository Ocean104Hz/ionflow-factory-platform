# Phase 4 — ทะเบียนบริษัท โรงงาน และสมาชิก

13 ธันวาคม 2569 • main • 0cd41ae54a804fa04b1e8d73df2e72b5750b0b18 • ก่อนเริ่ม working tree สะอาด main นำ origin/main 1 commit

## ทดลองบน Windows

ใช้ Node 24, PostgreSQL 18, Chrome และ playwright-core ที่ Phase 3 เตรียมไว้ ต้องมีพอร์ต 59637 และ 59783 ว่าง ใช้ shell แยกเพื่อไม่เก็บตัวแปรทดสอบใน shell หลัก

```powershell
pwsh -NoProfile -File ./scripts/test-factory-preview.ps1 -Management -Interactive
```

คำสั่งนี้สำหรับผู้ใช้ทดลองเอง ตัวทดสอบตรวจกรณีอัตโนมัติก่อนแล้วจึงเปิดหน้าบริษัท ปิดแท็บหรือรอ 10 นาทีเพื่อให้ตัวทดสอบล้างฐานตามปกติ อย่าใช้ข้อมูลจริงหรือคาดหวังว่าข้อมูลจะคงอยู่ ตรวจรับอัตโนมัติใน Chrome headless เท่านั้น การเปิดเครื่องมือด้วย -Browser โดยไม่มี -Management ยังเป็น Phase 3

## เส้นทางและรายการตรวจฟอร์ม

หน้าเว็บอยู่ใน app/(factory-preview)/platform/[...path]/page.tsx ใต้ layout แยกของ Phase 3 หน้าและ API ตรวจสิทธิ์แยกกัน ไม่มีเมนูใน Legacy AppShell และไม่มีการ mount business providers

| หน้า | ข้อมูลที่บันทึก | การอ่านกลับและข้อจำกัด |
| --- | --- | --- |
| /platform/companies และ /platform/companies/[id] | รหัส ASCII ปรับเป็นตัวพิมพ์ใหญ่ ชื่อ สถานะเริ่ม INACTIVE | ค้นหา กรอง แสดงจำนวนโรงงาน เวลาแก้ไข รายละเอียดและประวัติ เปลี่ยนได้เฉพาะชื่อและสถานะ |
| /platform/factories และ /platform/factories/[id] | บริษัท รหัส ชื่อ สถานะเริ่ม DRAFT | กรองบริษัท สถานะ ค้นหารหัส/ชื่อ จำนวนสมาชิกนับรวมที่ปิดใช้งาน เปลี่ยนชื่อและสถานะเท่านั้น |
| สีและเขตเวลา | #RRGGBB และ Asia/Bangkok, Asia/Singapore, Asia/Tokyo หรือ UTC | เก็บแยกต่อโรงงาน ยังไม่เปลี่ยน Legacy Branding หรือธีมธุรกิจ ไม่อัปโหลดโลโก้ |
| สมาชิกและสิทธิ์ | ค้นหาผู้ใช้ active เดิม เลือกบทบาท เปิดหรือปิดสมาชิก | สมาชิกเริ่มปิดใช้งาน รหัส BIGINT คงเป็น string เลือกเฉพาะ system roles ที่ active และเป็น factory_admin หรือ factory_user จนกว่าจะมีรายการบทบาทอื่นที่อนุมัติ การบันทึกแทนที่ชุดบทบาทเดิม มีคำเตือนเมื่อพบบทบาทที่เลือกไม่ได้ |
| ประวัติ | ผู้ดำเนินการจาก server, เวลา, การกระทำ, เป้าหมาย, ก่อนและหลัง | อ่านอย่างเดียว ไม่เก็บข้อมูลยืนยันตัวตน แสดงเวลาตามเครื่องผู้ใช้ |
| ยังไม่เปิด | โมดูล คลัง เลขเอกสาร ขั้นตอนอนุมัติ | แสดงปุ่มปิดใช้งาน ไม่มีการโหลดข้อมูลธุรกิจ ไม่มีงานพิมพ์ตามขอบเขตนี้ |

เปิดโรงงานได้เฉพาะเมื่อบริษัท active และข้อมูลทะเบียนผ่าน constraints เปลี่ยน DRAFT → ACTIVE ↔ INACTIVE เท่านั้น บริษัท inactive ระงับสิทธิ์ครั้งถัดไปโดยรักษาสมาชิกและสถานะโรงงาน เมื่อบริษัทกลับมา active สมาชิกที่ผ่านเงื่อนไขจะกลับเข้าได้ ACTIVE ไม่เปิด business policy

## API และขอบเขตสิทธิ์

app/api/platform/[...path]/route.ts และ src/server/factories/management.ts ใช้ GET/POST ที่ companies, factories และ factories/[id]/members ใช้ GET/PATCH ที่ companies/[id], factories/[id], factories/[id]/settings, factories/[id]/members/[userId] และ GET ที่ factories/[id]/audit ทุก path อยู่ใต้ /api/platform ไม่มี DELETE หรือ API แต่งตั้ง Platform Admin

- ตรวจ development/test, ไม่มี K_SERVICE, เปิดทั้งสอง preview flags, มีรหัส cluster สุ่มและรหัสผ่านของตัวทดสอบ ตรวจ session จาก cookie เดิมโดย Firebase verifier และตรวจ active app_users กับ platform_admins ใหม่ใน transaction ไม่มี admin context ที่รับคืนจาก browser
- ใช้ Client แยกจาก Selection ที่อ่านอย่างเดียว บังคับ host 127.0.0.1 port 59637 database factory_preview ตรวจ cluster_name, ชื่อฐาน, server address, port, session role, สิทธิ์ DDL และ owner membership ก่อน BEGIN และซ้ำใน transaction บน client เดียวกัน preview_manager ใช้เฉพาะฐานชั่วคราว ไม่เปลี่ยน pool หรือ config เดิม
- Write ใช้ assertTrustedAuthRequest, assertCsrf, JSON, allowlist ราย operation, UUID, bigint, serializable, row lock และ updated_at::text ที่รักษา microseconds เวลาใหม่ต้องเพิ่มอย่างน้อย 1 microsecond กรณี 409 ให้โหลดใหม่และตรวจผลก่อนส่งซ้ำ การสร้างซ้ำป้องกันด้วย unique และ PK ไม่ retry งานเขียนเอง
- การแก้สมาชิก บทบาท และบันทึก audit อยู่ใน transaction เดียวกัน ล้มเหลวแล้ว rollback ปิด client ทุกครั้ง ไม่รับ actor จาก body ข้อมูลตอบกลับ private, no-store ใช้ 400, 401, 403, 404, 409, 503 และ 405 สำหรับ DELETE
- Production blocker อยู่ที่ app/api/admin/access/route.ts:74–113, src/server/auth/access-repository.ts:184–250 และ src/server/auth/firebase-admin.ts:74 เป็นต้นไป Global admin ยังเปลี่ยนสถานะบัญชี การผูกบทบาท และนิยาม role บางรายการได้ รวมทั้งส่งคำขอตั้งรหัสผ่านไปยังอีเมลที่ Firebase ยืนยัน การบันทึกใช้ UID จาก Firebase และตรวจ UID ที่ส่งมา ไม่พบช่องให้กำหนดรหัสผ่านปลายทางโดยตรง ยังต้องกันบัญชีผู้ดูแลจากการเปิดใช้งานซ้ำโดยผู้ดูแลเดิม ตรวจสิทธิ์ของ legacy DB role ต่อ identity และป้องกันการแก้ shared definitions ที่กระทบหลายโรงงานก่อน cutover

## Migration และ recovery

- เป้าหมาย ionflow-data-prod:asia-southeast3:ionflow-central-postgres ผ่าน proxy 127.0.0.1:5433 PID 37720 ฐาน production schema foliar_fertilizer owner foliar_fertilizer_owner runtime foliar_fertilizer_app ยืนยันตัวตนทั้งสอง login ค่าจาก catalog มี 63 ตารางและลายนิ้วมือ OID/owner/ACL 2b653d6ec4add35398c3afb054fddc04 ไม่พบ ledger หรือชื่อตารางชนกัน ตาราง history เดิมเป็นของโมดูลเฉพาะ audit_log ใน 0001 เป็นชื่อโมดูล
- SHA-256 0030 c75bb56983e8233676b7899952c44367b9ff51eebf61fffb20fe659a8cbbcec8 และ 0031 c3f183c834e0ac2774ad5ca9529b0dbb82c2f3f10225233a9686810c2ae30602 ตรงกับรายงานเดิม ไม่มีการแก้ไขหรือรันซ้ำบน production
- 0032_factory_management.up.sql SHA-256 798e9bff0648c92b4f46b1c1c2f732678b434abd2e21b2695abb93c784cabdbb เพิ่ม 3 ตารางใน transaction ไม่มี seed, DML ต่อข้อมูลเดิม หรือ grant ให้ runtime ใหม่ platform_admins PK/FK user_id bigint ค่าเริ่ม false, factory_settings PK/FK factory_id UUID ตรวจ timezone และสี, factory_management_audit_logs UUID PK และ FK ผู้ใช้ บริษัท โรงงาน พร้อมดัชนีตามบริษัท/โรงงานและเวลา
- Disposable PASS ใช้ temp data directory และชื่อ cluster สุ่มที่ตรวจสอบแล้ว ชื่อฐาน production ภายในคลัสเตอร์ทิ้งได้เฉพาะระหว่างติดตั้ง schema เดิมและ 0032 เปลี่ยนชื่อเป็น factory_preview ก่อน provision writer ชั่วคราว เฉพาะ fixture มีสิทธิ์ SELECT และ INSERT/UPDATE เฉพาะคอลัมน์ที่จำเป็น ส่วน audit ให้ INSERT เท่านั้นและอ่านผ่าน view การถอด role ใช้ฟังก์ชันเฉพาะ fixture แบบ SECURITY DEFINER จำกัด scope และตรวจ actor ไม่มี DELETE grant บนตาราง ไม่ติดตั้ง view, function หรือ role นี้ใน Production
- Production PREPARED ONLY ระบบอนุมัติอัตโนมัติปฏิเสธ DDL ถาวรบนฐานร่วม ต้องได้อนุมัติเฉพาะก่อนทำจริง --check หลังถูกปฏิเสธรายงาน 0032 absent และ grants ของ 4 ตารางเดิมยัง SELECT-only Backup 1797094800000 สำเร็จ 2026-12-12T17:54:40.081Z และ PITR enabled ยังไม่ได้ทดลอง restore
- ก่อนทำจริงยืนยัน proxy, cluster, owner, grants, hash, baseline, backup/PITR และการอนุมัติอีกครั้ง หยุดเมื่อมี drift หาก DDL ยังไม่ commit ให้ rollback หลัง commit ปิด gate คงตาราง รักษาประวัติ และใช้ additive forward-fix หากต้องกู้ให้ประสาน DBA ตรวจ backup ในเป้ากู้คืนที่อนุมัติแยกก่อน ห้าม reset/drop/restore ทับฐานกลาง
- แยกงานเปิดระบบเป็นการอนุมัติ mapping, bootstrap โดย owner ตามหลักฐาน, จัดสิทธิ์ role เฉพาะแบบจำกัดคอลัมน์และช่องทางอ่าน audit, ทดสอบสิทธิ์ข้ามบริษัทและ legacy direct routes ไม่ยก fixture grants ไปใช้โดยตรง

## คำสั่งตรวจและผล

```powershell
gcloud.cmd sql instances describe ionflow-central-postgres --project=ionflow-data-prod --format="json(connectionName,state,region,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled)"
gcloud.cmd sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --filter="status=SUCCESSFUL" --limit=1 --format="json(id,status,endTime)"
node --env-file=.env.local scripts/migrate-factory-membership.mjs --check
node --env-file=.env.local scripts/migrate-factory-management.mjs --check
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.unit.test.mjs scripts/factory-isolation.unit.test.mjs
./scripts/test-factory-preview.ps1 -Management
./scripts/test-factory-preview.ps1 -Management -Browser
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-management.json
node_modules/.bin/eslint.cmd "app/(factory-preview)/platform" app/api/platform src/features/factory-preview/management.tsx src/server/factories/management*.ts scripts/factory-management*.mjs scripts/migrate-factory-management.mjs scripts/factory-preview.browser.mjs scripts/factory-preview.integration.test.mjs
git diff --check
```

Runner ใช้ node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.integration.test.mjs ภายใต้ disposable cluster ชุด -Management 13 ข้อซ้ำกับ 13 ข้อแรกใน -Browser ไม่นับซ้ำ ผลสุดท้าย 4 unit + 14 integration รวม Chrome 1 ข้อ ผ่าน 18 ไม่มี skip ชุด management cases อยู่ใน scripts/factory-management.cases.mjs และ browser ใน scripts/factory-management.browser.mjs

คำสั่งที่ระบบอนุมัติปฏิเสธก่อน execute ห้ามถือว่า apply แล้ว

```powershell
node --env-file=.env.local scripts/migrate-factory-management.mjs --apply --confirm-instance=ionflow-data-prod:asia-southeast3:ionflow-central-postgres --backup-verified
```

Chrome 158.0.8127.109 desktop 1340×820 และ mobile 375×812 ตรวจคีย์บอร์ด สถานะโหลด ว่าง ผิดพลาด retry ซ้ำ การสร้าง/แก้ไข ตั้งสี เขตเวลา เพิ่มสมาชิกและบทบาท เปิดทะเบียน เข้า workspace ถอนแล้วถูกปฏิเสธ และอ่านประวัติ จากนั้น query ในฐานชั่วคราวยืนยันชื่อบริษัท ชื่อโรงงาน Asia/Tokyo #306caa บทบาท factory_user สถานะสมาชิก false และ 7 audit events ของโรงงานจากผู้ใช้ที่ทดสอบ ไม่มี Legacy API หรือ dashboard request มี 409 และ 503 ตามกรณีลบที่ตั้งใจทดสอบ ไม่มีข้อผิดพลาด console อื่น รูปอยู่ใน .next/phase3-evidence ซึ่งอาจถูกลบเมื่อ clear cache

NOT RUN โหมด interactive, การยืนยัน Firebase จริง, การทดสอบ dark mode ด้วยภาพ, browser อื่น, full build/test/lint/typecheck/E2E, deploy และ recovery drill การยืนยันตัวตนในสำเนา Next ทดสอบใช้ตัวแทนเฉพาะ Firebase verifier ไม่เปลี่ยน Firebase runtime ไม่มีการสร้างบัญชีจริง

Phase 5 เสนอให้ reuse app_modules ทำ availability รายโรงงาน เริ่มปิดทุกโมดูล ตรวจสิทธิ์ผู้จัดการและบันทึก audit ทุกครั้ง ทดสอบการเปิดใช้ข้ามโรงงานโดยไม่ข้าม activation gate ยังไม่ได้เริ่มพัฒนา
