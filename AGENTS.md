AGENTS.md — Ionflow Factory Platform
Checkpoint: 24 ธันวาคม 2026 (ICT)
เอกสารส่งต่องานสำหรับ Codex และ AI agent ให้ทำต่อจากสถานะจริง ไม่เริ่มออกแบบใหม่หรือทำขั้นตอนเดิมซ้ำโดยไม่มีเหตุผล ข้อมูลนี้อ้างอิงโค้ด ผล CMD และภาพหน้าจอที่ผู้ใช้ส่งมา ไม่ใช่ผลตรวจ repository ล่าสุดโดย agent
เป้าหมายและขอบเขตที่ตกลงแล้ว
- Repository: ionflow-factory-platform (Ocean104Hz)
- Local: D:\Program Files\Project\ionflow-factory-platform
- Branch ที่เห็นล่าสุด: refactor/factory-clone-readiness
- Stack: Next.js App Router, TypeScript, React, Tailwind, shadcn/ui, PostgreSQL (pg), Firebase Authentication, Cloud SQL.
- สร้าง Factory Management Console ให้ Super Admin เพิ่มและจัดการโรงงานผ่านเว็บ โดยจัดเตรียม Schema, ตารางและสิทธิ์อัตโนมัติ ไม่ต้องสร้างทีละโรงงานใน pgAdmin
- แยก Super Admin จาก Factory Admin; ปิดโรงงานต้องระงับการเข้าถึงรวมถึง session เดิม โดยไม่ลบข้อมูล; ไม่มีปุ่มลบโรงงาน
- รักษาระบบ Nan และระบบอื่นที่ใช้ Cloud SQL ร่วมกัน ห้ามเปลี่ยน Migration เก่าหรือเพิ่มสิทธิ์บัญชี Nan เพื่อแก้ปัญหาส่วนกลาง
- การติดตั้งระบบส่วนกลางครั้งแรกใช้ Bootstrap Script; การสร้างโรงงานครั้งถัดไปใช้บริการ provisioning แยกจากเว็บ ไม่ให้เว็บถือสิทธิ์ owner หรือ postgres
Project Context: สิ่งที่ AI ต้องรู้ก่อนแก้ระบบ
ธุรกิจและขอบเขตระบบ
- ระบบนี้เป็น ERP สำหรับโรงงาน ไม่ใช่ dashboard ตัวอย่าง ผู้ใช้งานจริงเป็นฝ่ายผลิต คลังสินค้า QC จัดซื้อ และผู้ดูแลโรงงาน ไม่ใช่ developer.
- โมดูลที่พบจากไฟล์ migration และ scripts ได้แก่ วัตถุดิบ/รับเข้า, เบิกวัสดุ, BOM, คำสั่งผลิต, รายงานผลิต, WIP, บรรจุ, QC, สินค้าสำเร็จรูป, เอกสารคลัง, จัดซื้อ และการเชื่อม Sales Hub. ตรวจ route และ workflow จริงก่อนเปลี่ยนกฎธุรกิจ.
- Sales Hub เป็นระบบแยกที่มี contract กับโรงงาน ไม่ใช่ทะเบียนโรงงานส่วนกลาง ห้ามเปลี่ยน payload, identity, document lifecycle หรือสถานะข้ามระบบโดยไม่ตรวจทั้งสองฝั่ง.
- เป้าหมายคือใช้ codebase เดียวเป็นฐานสำหรับโรงงานใหม่ โดยแยกข้อมูล สิทธิ์ การตั้งค่า และ storage ของแต่ละโรงงาน. การเลือกโรงงานบน UI ไม่ใช่หลักฐานว่าผู้ใช้มีสิทธิ์เข้าถึงโรงงานนั้น.
- Nan เป็นระบบเดิมที่ต้องรักษาความเข้ากันได้ รวมถึงเลขเอกสาร ประวัติข้อมูล และการเชื่อมต่อ Sales Hub. ไม่ใช้ข้อมูลธุรกิจจริงเป็น seed ของโรงงานใหม่.
สถาปัตยกรรมและแหล่งข้อมูลที่ควรอ่าน
ตำแหน่ง	สิ่งที่ต้องตรวจ
package.json, components.json, app/globals.css	Stack, scripts, UI primitives และ theme จริง
app/	App Router, route groups, layouts และ API handlers
src/components/ui/	shadcn/ui แบบ New York ที่มีอยู่แล้ว
src/server/auth/	Firebase session, factory roles, access repository และ request boundary
src/server/database/	PostgreSQL pool, transaction, target verification
config/factory-targets.json	รายการปลายทางที่อนุญาต ไม่ใช่ registry แบบ dynamic ในปัจจุบัน
migrations/, scripts/	SQL และ migration workflow เดิม รวมถึง focused tests
migrations/platform/	Migration ส่วนกลางใหม่ แยกจากโรงงาน
ใช้ pg ตามหลักฐานของโปรเจกต์นี้ ไม่สันนิษฐานว่าใช้ Prisma หรือ ORM ของโปรเจกต์อื่น. ใช้ Firebase สำหรับ identity และตรวจ authorization ฝั่ง server จากข้อมูลสิทธิ์ที่เชื่อถือได้. ห้ามใช้ email หรือ client state เพียงอย่างเดียวเป็นหลักฐาน Super Admin.
ขอบเขตความรับผิดชอบและความปลอดภัย
- Platform control plane: ทะเบียนโรงงาน ผู้ดูแลส่วนกลาง สถานะ provisioning และ audit.
- Factory data plane: ข้อมูลธุรกิจของโรงงานนั้น ๆ; runtime role ต้องไม่เป็น owner หรือมีสิทธิ์สร้าง role/schema โดยทั่วไป.
- Provisioning: บริการสิทธิ์แยกที่สร้างทรัพยากรตาม target ที่ตรวจสอบแล้ว ต้องรองรับ retry และ failure recovery. กลไก worker และ deployment topology ยังไม่สรุปขั้นสุดท้าย.
- Storage: รูปภาพและไฟล์แนบต้องแยกขอบเขตโรงงาน ตรวจ bucket/object path และสิทธิ์ server-side; ไม่ทำ bucket เป็น public เพื่อแก้ปัญหาการเข้าถึง.
- การปิดโรงงานต้องบังคับฝั่ง server รวม session เดิม ไม่ใช่เพียงซ่อนเมนูหรือเปลี่ยนสีปุ่ม. ห้ามลบข้อมูล.
- อย่าเปิดใช้หน้า /admin/factories ใน production จนกว่าจะมี Super Admin authorization จริงทั้งหน้าและ API. UI ที่สร้างไว้ยังเป็น mock.
หลักการ UI และการทำงานร่วมกับผู้ใช้
- ใช้ธีมเดิม navy/green/slate, shadcn/ui และ component ที่มีอยู่ ไม่สร้าง design system ใหม่โดยพลการ.
- แสดงข้อมูลภาษาไทยที่ผู้ใช้ธุรกิจเข้าใจ แยกสถานะจริงออกจากข้อมูลจำลอง ไม่แสดงว่าฐานข้อมูลพร้อมหากยังไม่ได้ตรวจ readiness.
- รักษา workflow เดิมของหน้าที่ไม่เกี่ยวข้อง. ถ้าผู้ใช้ขอออกแบบก่อน ให้เสนอแบบหรือ mockup ก่อนเขียน implementation.
- หากผู้ใช้แก้โค้ดเอง ให้ระบุไฟล์ จุดค้นหา โค้ดแทนที่ และคำสั่งที่จำเป็นอย่างชัดเจน. ไม่ส่ง prompt สำหรับ Codex แทนคำตอบ เว้นแต่ผู้ใช้ขอ.
การเริ่มงานและส่งต่องานทุกครั้ง
อ่าน AGENTS.md และตรวจ git status/diff เฉพาะงานที่เกี่ยวข้องก่อนเริ่ม. ถือ checkpoint เป็นหลักฐานย้อนหลัง ไม่ใช่สถานะ live; ตรวจเฉพาะข้อมูลที่อาจเปลี่ยนหรือจำเป็นต่อความปลอดภัย. เมื่อจบงาน อัปเดต checkpoint ด้วยวันที่ ไฟล์ที่เปลี่ยน ผลตรวจจริง migration/deployment แยกกัน และงานถัดไปที่ทำได้ทันที. ไม่บันทึก secret หรือรหัสผ่าน. หากข้อเท็จจริงจาก repository ขัดกับเอกสาร ให้รายงานและแก้ checkpoint ตามหลักฐาน ไม่แก้ระบบเพื่อให้ตรงกับเอกสารเก่า.
ฐานข้อมูลเป้าหมายที่ผู้ใช้ยืนยัน
รายการ	ค่า
Project ID	ionflow-data-prod
Instance	ionflow-central-postgres
Connection name	ionflow-data-prod:asia-southeast3:ionflow-central-postgres
Database	production
Local proxy	127.0.0.1:5433
Schema เดิม	foliar_fertilizer
Schema ใหม่	platform_admin
Role ใหม่ที่เสนอ	platform_admin_owner, platform_admin_app
Proxy process 57920 มี command line ตรงกับ instance และ port 5433 ณ เวลาตรวจ; PID อาจเปลี่ยนได้ ส่วน port 5434 เป็น iTech ไม่ใช่เป้าหมายงานนี้
งานที่ทำแล้ววันนี้
งาน	สถานะและหลักฐาน
UI ภาพรวมโรงงาน	สร้างแล้ว ผู้ใช้เปิด localhost:3001/admin/factories ได้
UI สร้างโรงงาน	ผู้ใช้รายงานว่าทำเสร็จ เป็นข้อมูลจำลอง
UI จัดการโรงงาน	ผู้ใช้รายงานว่าทำเสร็จ เป็น Sheet ด้านขวา
UI เปิด/ปิดโรงงาน	เปลี่ยน state ในหน้าเว็บเท่านั้น ยังไม่บังคับสิทธิ์จริง
SQL ทะเบียนโรงงาน	สร้างไฟล์แล้ว ยังไม่ apply
Bootstrap preflight	สร้างไฟล์และรัน read-only สำเร็จ
Proxy และเป้าหมาย	ตรวจ command line และผลเชื่อมต่อแล้ว
Cloud SQL Users	พบ postgres อยู่แล้ว ยังไม่ยืนยัน login/privileges
Backup settings	Automated backups และ PITR เปิดอยู่ เก็บ 7 ชุด/7 วัน
Backup ล่าสุดที่เห็น	24 ธ.ค. 2026 01:44:41 ตามหน้าจอ มีเครื่องหมายสำเร็จ
Backup ก่อน migration ชุดใหม่	ยังไม่มีหลักฐานว่าสร้างแล้ว
Migration / deployment	ยังไม่ได้ดำเนินการ
ไฟล์ใหม่ที่สร้างในเครื่องผู้ใช้
- app/(platform-admin)/admin/factories/page.tsx
- src/components/platform-admin/create-factory-dialog.tsx
- src/components/platform-admin/factory-detail-sheet.tsx
- migrations/platform/0001_platform_registry.up.sql
- scripts/bootstrap-platform-admin.mjs
ไฟล์เหล่านี้ปรากฏเป็น untracked ใน VS Code บางช่วง ให้ตรวจ git status -sb และ diff จริงก่อนแก้ ห้ามทับงานผู้ใช้หรือสรุปว่า commit/push แล้ว
SQL ส่วนกลาง
ตารางที่เตรียมไว้: factories, platform_admins, factory_database_configs, factory_provisioning_jobs, factory_audit_logs ภายใต้ platform_admin.

สถานะโรงงาน: PROVISIONING, ACTIVE, INACTIVE, FAILED. โรงงานใหม่เริ่ม PROVISIONING. สถานะงาน: PENDING, RUNNING, COMPLETED, FAILED. มี unique partial index ป้องกันงานค้างซ้ำต่อโรงงาน.

ได้แนะนำให้แก้ GRANT INSERT ของ factories เป็นระดับ column เฉพาะ code, name, company, location, admin_email เพื่อป้องกันการกำหนด ACTIVE โดยตรง ให้ตรวจไฟล์จริงว่าปรับแล้วก่อน apply. สิทธิ์เปลี่ยนสถานะต้องออกแบบเพิ่มเติมโดยไม่เปิดช่อง bypass provisioning. Migration มี BEGIN/COMMIT และ SET LOCAL ROLE; ตรวจความเข้ากันได้กับ bootstrap transaction และ role membership ก่อนรันจริง.
ผลตรวจสอบที่รันแล้ว
node --check scripts/bootstrap-platform-admin.mjs
node --env-file=.env.local scripts/bootstrap-platform-admin.mjs --check
ผลจากภาพ: PASS, READ-ONLY PREFLIGHT COMPLETED. Database production, connected/session role foliar_fertilizer_app, read_only on, can_create_schema false. พบ foliar_fertilizer และ owner เดิม; ไม่พบ platform_admin, platform roles หรือตารางส่วนกลาง. ไม่มีการเขียนข้อมูล. Script รองรับเฉพาะ --check ยังไม่มี --apply.
จุดเริ่มงานครั้งถัดไป (สำคัญ)
1. ตรวจ working tree และไฟล์ใหม่จริง ไม่ย้อนกลับไปสร้าง UI ใหม่
2. ยืนยันว่ามี backup ก่อน migration ที่สำเร็จ หรือประเมิน recovery point ที่เหมาะสมจากหลักฐานล่าสุด; ห้าม restore ทับ production เพื่อทดสอบ
3. ตรวจบัญชี postgres ด้วยการเชื่อมต่อที่มีสิทธิ์อยู่แล้ว หากใช้เครื่องผู้ใช้:
   where psql
   psql -h 127.0.0.1 -p 5433 -U postgres -d production -W
   SELECT current_database(), current_user,
          has_database_privilege(current_user,current_database(),'CREATE') AS can_create_schema,
          rolcreaterole
   FROM pg_roles WHERE rolname=current_user;
   คาดหวัง production, postgres, true, true; ยังไม่ใช่ผลที่ยืนยันแล้ว. ตรวจสิทธิ์ SET ROLE และ ownership ที่จำเป็นเพิ่มเติม. หากไม่มี access ให้รายงาน blocker ไม่ขอรหัสผ่านในแชท ไม่ reset password หรือแก้ IAM เอง
4. พัฒนา bootstrap apply ให้ตรวจ target, schema/role collisions, migration history, transaction, least privilege, idempotency และ postflight. ใช้ credentials สำหรับติดตั้งแยกจาก runtime; ไม่บันทึก secrets ลง repo. ทดสอบกับฐาน disposable ก่อนเมื่อทำได้. เมื่อ safety gates ผ่าน ให้ apply เฉพาะ migration ที่ได้รับอนุญาตบนเป้าหมายที่ยืนยัน และตรวจผลจริง; หากเข้าถึงไม่ได้ให้รายงาน blocked
5. ลงทะเบียน Nan เดิมโดยอ้างอิงข้อมูลจริง ไม่สร้างซ้ำ ไม่ใช้ UUID หรือข้อมูลตัวอย่างเป็น production seed. Bootstrap Super Admin ด้วย Firebase UID ที่ตรวจสอบแล้ว ไม่ให้ Factory Admin ได้สิทธิ์โดยอัตโนมัติ
6. เชื่อม API กับ UI จริง พร้อม server-side authorization, input validation, Origin/CSRF, transaction และ audit; แทน mock state ด้วยข้อมูลจริง แสดงสถานะ provisioning/failed และ error ที่เข้าใจง่าย
7. ออกแบบ provisioning worker/job แยกสิทธิ์จากเว็บ: จัดเตรียม Schema, owner/app roles, baseline tables, storage, identity, Sales Hub config และ deployment/config ของโรงงานตามที่อนุมัติ. ต้อง retry ได้อย่างปลอดภัย ไม่เปิด ACTIVE ก่อนตรวจ readiness จริง. ยังไม่ได้เลือกกลไก worker/deployment ขั้นสุดท้าย
8. บังคับสถานะโรงงานฝั่ง server ทุก protected request รวม session เดิมและ API; ตรวจ tenant isolation และ fail closed. การปิดโรงงานต้องไม่ลบข้อมูล
ข้อจำกัดทางเทคนิคที่ต้องตรวจต่อ
- Migration โรงงานเดิมที่เห็นล่าสุดคือ 0033_warehouse_receipt_images.up.sql; มีเลข prefix ซ้ำบางรายการและ SQL hardcode foliar_fertilizer. อย่ารันไฟล์ทั้งหมดแบบสุ่มหรือ replace ชื่อ schema ทั้ง repository โดยไม่ตรวจ dependencies
- src/server/database/config.ts ใช้ allowlist ผ่าน factory-targets.ts; ห้ามปลด guard เพื่อให้รองรับ arbitrary schema. ตรวจ config/factory-targets.json และออกแบบ registry/target trust boundary ให้ชัด
- src/server/auth/server-auth.ts ตรวจ Firebase session แล้วค้น factory user; ต้องมี platform authorization แยก ไม่อาศัย factory role เป็น Super Admin
- src/server/auth/auth-boundary.ts ตรวจ Origin, fetch site และ content length; ตรวจ CSRF/session implementation ที่เกี่ยวข้องก่อน reuse
- scripts/factory-db-config.mjs, scripts/bootstrap-factory-admin.mjs, scripts/migrate-0006-0009.mjs เป็นตัวอย่าง workflow เดิม ไม่ควรแก้ข้อจำกัด Nan โดยพลการ
- แยก database config ส่วนกลางและ runtime pool ออกจาก factory pool. ห้ามให้ platform app ถือ owner credentials. ตรวจ effective privileges และ PUBLIC grants ไม่ใช่เพียงชื่อ role
- ยังไม่ยืนยัน baseline สำหรับโรงงานใหม่ครบทุกตาราง, cross-schema isolation, Firebase onboarding, bucket provisioning, Sales Hub identity, หรือ deployment model. อย่าอ้างว่าโรงงานใหม่พร้อมใช้งานจริง
กติกาการทำงานสำหรับ Agent
- อธิบายภาษาไทยให้คนไม่เข้าใจโค้ดเข้าใจได้ ระบุ path, จุดค้นหา, โค้ดเดิม/ใหม่ หรือไฟล์เต็มเมื่อเหมาะสม. ให้คำสั่ง Windows CMD ที่ใช้ได้จริง
- เน้นงานที่ผู้ใช้เห็นผลและเดินหน้าต่อได้ ไม่ถามหรือเช็คซ้ำเมื่อหลักฐานยังใช้ได้ ไม่เพิ่ม phase หรือ refactor นอกขอบเขต
- ตรวจ repository ก่อนแก้; รักษา theme และ shadcn/ui เดิม. ห้ามเพิ่ม dependency โดยไม่มีเหตุผลหรืออนุมัติ
- เพิ่มและรันเฉพาะ focused tests ของพฤติกรรมที่เปลี่ยน เช่น authorization, isolation, provisioning retry, transaction rollback, status transition. ตรวจ runner/selector จริงก่อนใช้. ไม่รัน full suite, lint/typecheck/build ทั้ง repo โดยอัตโนมัติ; หากจำเป็นตามข้อกำหนดให้แจ้งขอบเขต
- งาน migration ที่ได้รับอนุญาตให้ apply และ verify เมื่อ target, access และ safety gates ผ่าน. หยุดเมื่อพบ unexpected state หรือความเสี่ยงทำลายข้อมูลที่ยังไม่ได้อนุมัติ
- Application deployment เป็นหน้าที่ผู้ใช้; ห้าม deploy, push image, เปลี่ยน IAM/secret หรือ trigger rollout เอง. ไม่ commit/push โดยไม่ได้รับคำสั่ง
- ห้ามเก็บหรือขอให้ส่ง password, token, .env.local หรือ secret ในแชท/เอกสาร
- รายงานไฟล์ที่เปลี่ยน, checks ที่รันจริงพร้อม PASS/FAIL/NOT RUN/BLOCKED, migration status แยกจาก deployment, blocker และ suggested commit title ที่ตรงกับงาน
Commit ที่เสนอ
สำหรับงาน UI และ registry/preflight ที่เตรียมไว้ (ตรวจ diff ก่อนเลือก scope): feat(platform-admin): add factory console and registry preflight

สำหรับการเพิ่มเอกสารนี้: docs: record factory platform development checkpoint
สรุปสำหรับเริ่มแชทใหม่
UI และ SQL เตรียมแล้ว, read-only preflight ผ่าน, Proxy ถูกเป้าหมาย, พบ postgres และ backup settings พร้อม. งานค้างทันทีคือยืนยัน backup ก่อน migration และสิทธิ์ postgres แล้วพัฒนา bootstrap apply. ยังไม่มี Schema platform_admin ที่ยืนยันว่าถูกสร้างจริง ไม่มี API จริง ไม่มี provisioning จริง และไม่มี deployment ใหม่ที่ยืนยันแล้ว.