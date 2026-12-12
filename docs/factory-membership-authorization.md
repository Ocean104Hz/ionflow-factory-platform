# Phase 2A • สมาชิกและสิทธิ์รายโรงงาน

## ขอบเขตและการใช้งาน

สถานะการเปิดใช้กับงานธุรกิจ **ปิด** โดยยังไม่มี business route หรือ UI ที่เรียกใช้ guards ใหม่ และไม่มีการสร้างข้อมูลจริง ไม่มีการให้สิทธิ์จากทะเบียนโดยอัตโนมัติ ไม่ใช้ผลลัพธ์นี้เป็นสิทธิ์ทำธุรกรรมหรือเปิดโรงงานที่สอง

1. จุดเรียกใช้ในอนาคตคือ `src/server/factories/authorization.ts` เท่านั้น ฝั่ง server ผูกกับ `readCurrentFactoryUser` จาก `src/server/auth/server-auth.ts` โดยตรง สัญญา `createMembershipGuards` มีไว้สำหรับประกอบ dependency ที่เชื่อถือได้บน server เท่านั้น ห้ามผูกกับ body, headers หรือ claims จาก client
2. ระบบเดิมตรวจ Firebase session และค้น UID ด้วย `findFactoryUserByUid` ที่ `src/server/auth/access-repository.ts:85–123` ผู้ใช้ต้อง active และมีอย่างน้อยหนึ่ง active global role จึงยัง login ได้ตามเดิม ไม่มี scoped-only onboarding การถอด global role สุดท้ายจะทำให้การตรวจ session เดิมไม่ผ่านด้วย
3. การตรวจแต่ละครั้งใช้ ID แบบ decimal string และ UID ที่ยืนยันแล้วจาก session ตรวจซ้ำกับ app_users ใน SQL คำสั่งเดียวกับการอ่าน membership คง bigint ทั้ง user และ role ใน PostgreSQL ตลอด ไม่ผ่าน JS Number ใช้ UUID เป็น selector เท่านั้น ไม่อนุญาต fallback
4. company และ factory ต้อง ACTIVE, user และ membership ต้อง active และมีการมอบหมายบทบาท active อย่างน้อยหนึ่งรายการในคู่ user/factory นั้นเท่านั้น บทบาทที่ไม่มี active module ยังเป็นบทบาทได้ แต่ไม่ให้สิทธิ์ในโมดูลนั้น บทบาทหลายรายการรวมเฉพาะ module ที่ active จาก app_role_modules และ app_modules ไม่มี wildcard หรือ admin override
5. `listAuthorizedFactories` และ `requireFactoryAccess` คืน snapshot พร้อม userId, companyId, companyStatus, factoryId, factoryCode, factoryStatus, roles, modules ตรึง object และ array ไว้ ไม่เก็บ context ใน cache ไม่มี guard ใดรับ context เป็นหลักฐาน `requireScopedFactoryRole` และ `requireScopedFactoryModule` อ่าน session และฐานใหม่ทุกครั้ง เรียกด้วย selector และชื่อสิทธิ์ที่ server กำหนดเท่านั้น ความผิดพลาดคืน 401, 403 หรือ 503 และไม่ให้สิทธิ์
6. การผ่าน module guard หมายถึงได้รับการมอบหมายสิทธิ์เท่านั้น การเปิดโมดูลของโรงงานยังต้องผ่าน Phase 5 สิทธิ์ factory_admin ไม่ใช่ platform admin และไม่ได้เปิดให้แก้ไข shared definitions เส้นทาง admin เก่ายังคงมีผลทั่วระบบ จึงต้องป้องกันก่อนเปิดโรงงานเพิ่ม การเปลี่ยน app_roles หรือ app_role_modules มีผลกับทุกโรงงานที่อ้างถึงบทบาทนั้น
7. `src/server/factory-authorization.ts` ยังเป็นสัญญาเฉพาะ Inventory ที่ตรวจ issuer, audience, tenant, organization, site และ inventory permission ไม่ได้รับ FactoryContext แทน capability เดิม ไม่มีการเปลี่ยน `auth-boundary.ts`, CSRF, login, logout หรือ `/api/auth/me`

## ความสัมพันธ์และหลักฐานฐานจริง

- `user_factory_access` มี user_id bigint, factory_id uuid, is_active boolean default false, created_at และ updated_at เป็น timestamptz ค่าเริ่มต้น now() ทุกคอลัมน์ NOT NULL ใช้ PK (user_id,factory_id) และ FK ไป app_users กับ factories มี reverse index (factory_id,user_id) ผู้เขียนในอนาคตต้องอัปเดต updated_at เมื่อเปลี่ยนสถานะ
- `user_factory_roles` มี user_id bigint, factory_id uuid, role_id bigint, created_at timestamptz default now() ทุกคอลัมน์ NOT NULL ใช้ PK (user_id,factory_id,role_id) มี FK คู่ไป membership และ FK role_id ไป app_roles พร้อม index บน role_id ทั้งสี่ FK ใช้ ON DELETE RESTRICT
- การยกเลิก membership โดยปิด is_active ระงับทุกบทบาททันทีที่ตรวจครั้งใหม่ แต่ไม่ได้ลบ assignment หากเปิดกลับต้องตรวจรายการบทบาทเก่าก่อนเสมอ
- ยืนยัน Proxy พอร์ต 5433 กับ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ก่อนใช้ฐาน production เฉพาะ foliar_fertilizer เวอร์ชัน PostgreSQL 18.7 ตรวจสถานะ RUNNABLE, automated backup และ PITR เปิดใช้งาน พบ backup 1797008400000 สำเร็จ ไม่ได้ซ้อม restore
- ไม่มี migration ledger ใน schema ที่ยืนยันลำดับการรันย้อนหลังได้ครบ ใช้ Git branches/remotes/tags, ไฟล์, hash 0030, live catalog, ข้อกำหนดคีย์ และสิทธิ์ runtime เทียบก่อนติดตั้ง ไม่ apply 0030 บนฐานกลางซ้ำ ตรวจ 0030 ด้วย --check เท่านั้น
- SHA-256 ของ 0031_factory_membership.up.sql ที่ติดตั้งคือ `c3f183c834e0ac2774ad5ca9529b0dbb82c2f3f10225233a9686810c2ae30602` ตรวจพบ 61 ตาราง 503 คอลัมน์ก่อน apply และ 63 ตาราง 512 คอลัมน์หลัง commit ฐานยังไม่มีบริษัท โรงงาน สมาชิก และบทบาทรายโรงงาน ข้อกำหนด PK/FK ใหม่ผ่าน validation ทั้ง 6 รายการ
- ACL ของทั้งสองตารางใหม่ระบุ foliar_fertilizer_owner เป็นเจ้าของและ foliar_fertilizer_app มีเพียง SELECT ไม่มี PUBLIC grant ตรวจว่าไม่มีสิทธิ์เขียนโดยตรงหรือมีผลผ่านการสืบทอดในระดับตาราง
- ค่าจาก catalog ของ 61 ตารางเดิมตรงกันก่อนและหลังในส่วน OID, relfilenode, ACL, owner, ข้อมูลคอลัมน์, นิยาม constraint และ index ไม่ได้เปรียบเทียบทุกแถวธุรกิจ FK ใหม่สร้างกลไกตรวจความสัมพันธ์บนตารางแม่ตามธรรมชาติของ PostgreSQL จึงอาจป้องกันการลบ parent ที่ถูกอ้างถึงในอนาคต ไม่มีการเขียนแถวหรือเพิ่มคอลัมน์ในตารางเก่า

## คำสั่งที่ใช้

บันทึกการรันเท่านั้น 0031 commit สำเร็จแล้ว ให้ใช้ --check ในการตรวจซ้ำ การตรวจ process ที่ฟังพอร์ตและหลักฐาน backup ต้องตรวจจริงแยกจาก flag ของ runner

```powershell
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod --format="json(connectionName,state,databaseVersion,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled,earliestRecoveryTime)"; gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=3 --format="table(id,status,type,endTime)"
node --env-file=.env.local scripts/migrate-company-factory-foundation.mjs --check
node --env-file=.env.local scripts/migrate-factory-membership.mjs --check
node --env-file=.env.local scripts/migrate-factory-membership.mjs --apply --confirm-instance=ionflow-data-prod:asia-southeast3:ionflow-central-postgres --backup-verified
node --env-file=.env.local scripts/migrate-factory-membership.mjs --check
```

Scoped checks บน Node 24.21.0 ผ่านทั้งหมด Unit ใหม่ 4, compatibility ของ inventory authorizer 9 และ database 9, integration 11 รวม 33 ผ่าน ไม่มี skip

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-membership.unit.test.mjs scripts/factory-authorization.unit.test.mjs scripts/factory-database.unit.test.mjs
node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --strict --target ES2022 --module esnext --moduleResolution bundler --allowImportingTsExtensions --skipLibCheck --esModuleInterop --types node src/server/factories/authorization.ts src/server/factories/membership.ts
node_modules/.bin/eslint.cmd src/server/factories/authorization.ts src/server/factories/membership.ts scripts/factory-membership.unit.test.mjs scripts/factory-membership.integration.test.mjs scripts/migrate-factory-membership.mjs
```

Integration ใช้ PowerShell process แยกและ fixture ของ [Phase 1](./company-factory-foundation.md) ส่วน initdb, start, createdb และ finally เดิม เปลี่ยนเฉพาะ node selector เป็นคำสั่งด้านล่าง ใช้พอร์ต 59637 ในเครื่องเท่านั้น ตรวจ data_directory และไม่มี schema เดิมก่อนสร้าง fixture ใช้ 0001, 0030 และ 0031 ภายใน fixture โดยไม่มีการเชื่อมฐานกลาง

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-membership.integration.test.mjs
```

จำลองเฉพาะจุดอ่าน session ภายนอก ใช้ PostgreSQL จริงกับ pg.Pool ใน process ทดสอบและ role ของแอปผ่าน startup options ทดสอบ lookup เดิมแบบไม่เขียน last_login และปิด SELECT ใน fixture เพื่อพิสูจน์ fail closed ไม่ได้ทดสอบการแลก Firebase token, HTTP, CSRF, cookie, IAM หรือข้อมูลผู้ใช้จริง ไม่ได้รัน identity-access ที่มี baseline failure เรื่องจำนวน href

## Activation gate ก่อน cutover

ห้ามเชื่อม business routes จนกว่าจะมีหลักฐานครบทุกข้อ

- ยืนยันบริษัทและโรงงานเดิมกับผู้รับผิดชอบด้วยรหัสภายใน ERP แยกจากรหัส Hub
- อนุมัติ mapping ผู้ใช้ → โรงงาน → บทบาท ตรวจบัญชี admin และกรณีถอน/คืนสิทธิ์ ไม่มีการคัดลอก global roles อัตโนมัติ
- ทุกโมดูลที่เปิดมี availability และ action policy ที่บังคับฝั่ง server รวมไฟล์ งานเบื้องหลัง รายงาน และการนำเข้า
- ปิดการเข้าตรงผ่าน API, Server Action, RSC และ admin เก่าที่ไม่มี scope โดยเฉพาะทางแก้ role definitions ส่วนกลาง ไม่อาศัยการซ่อนเมนู
- พิสูจน์การแยกข้อมูลทั้งข้ามผู้ใช้ โรงงาน บริษัท และ connection เดิมที่ถูกใช้ซ้ำ รวมทั้งตรวจ compatibility ของผู้ใช้เดิมและทางย้อนกลับ

## แผน Phase 2B และ Phase 6 ที่ยังไม่ดำเนินการ

Phase 2B สำรวจทุก pool และเส้นทาง SQL วาง trusted transaction boundary โดยใช้ client ที่ checkout ตัวเดียวตั้งแต่ BEGIN ถึง COMMIT/ROLLBACK ตรวจ membership และสิทธิ์ซ้ำภายใน transaction ก่อนรับงานที่มีความเสี่ยง ไม่เชื่อ snapshot ที่ส่งกลับมา กำหนด actor และ factory ด้วย set_config แบบ transaction-local เท่านั้น ห้ามใช้ session SET หรือแยกคำสั่งข้าม pool ปฏิเสธเมื่อ context หาย ผิดรูป หรือหมดสิทธิ์ ยกเลิก transaction และทิ้ง connection หาก rollback ไม่สำเร็จ ตรวจ read/write แบบ scope และ pooled reuse ด้วยผู้ใช้ A/B

Phase 6 ทำ ownership ทีละโมดูลตามหลักฐาน ตรวจ composite FK, unique, index, JSON references และลำดับเลข เพิ่ม predicate ในทุก SQL รวม export และ background worker ใช้ RLS เป็นการป้องกันชั้นที่สองด้วย USING และ WITH CHECK ทดสอบ app role ที่ไม่เป็น owner และไม่ bypass, ไม่มี context ต้องไม่เห็นหรือแก้ข้อมูล ป้องกัน policy recursion และไม่ใช้ค่า session เป็นหลักฐานสิทธิ์เพียงอย่างเดียว ไม่เปิด RLS ในรอบนี้

## แผนกู้คืน

ก่อน commit เมื่อเกิดข้อผิดพลาดให้ rollback ใน client เดิม หากผล commit ไม่ชัดเจนให้หยุดและตรวจ catalog กับ --check ก่อนเสมอ หลัง commit คงตารางว่างและเก็บ integration ปิดอยู่ ใช้ additive forward-fix ที่ตรวจใหม่เมื่อจำเป็น ห้าม drop, reset, แก้ประวัติ หรือ restore ทับ production โดยอัตโนมัติ
