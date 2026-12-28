# การเลือกโรงงานและสิทธิ์ผ่าน Firebase session

**27 ธันวาคม 2026** หลัง login โรงงานใหม่ใช้เมนูตามทะเบียนและ API ราย UUID ส่วนผู้ดูแลใช้ cookie แยกและต้องเข้าสู่ระบบใหม่เมื่ออัปเดต ดู [Part 2 และข้อจำกัด](multi-tenant-runtime.md) ผลก่อนหน้านี้เก็บไว้เป็นประวัติ

26 ธันวาคม 2026 เฉพาะโค้ดและการทดสอบในเครื่อง ดู [สถานะระบบจริง](STATUS.md) และ [งานที่เหลือ](ROADMAP.md)

## การเข้าใช้งาน

ที่ `/login` ใส่รหัสที่ลงทะเบียนไว้สำหรับโรงงานใหม่ เว้นว่างสำหรับโรงงานเดิม ผู้ใช้ที่เป็นสมาชิกหลายแห่งเปลี่ยนโรงงานโดยออกจากระบบแล้วเข้าสู่ระบบอีกครั้ง เบราว์เซอร์มี session เดียวร่วมกันทุกแท็บ แท็บที่เปิดอยู่ก่อนหน้านี้อาจยังแสดงข้อมูลที่ได้รับไปแล้ว การขอ Dashboard หรือคำสั่ง Hub ครั้งถัดไปต้องตรงกับโรงงานใน session ปัจจุบัน

| จุดเปลี่ยน | พฤติกรรม |
| --- | --- |
| [ฟอร์ม](../src/features/login/login.tsx) และ [POST /api/auth/login](../app/api/auth/login/route.ts) | ตรวจ Origin, CSRF, Firebase ID token และอีเมลที่ยืนยันแล้ว ส่ง `factoryCode` เฉพาะการเลือกโรงงานใหม่ ค้นรหัสตรงตัวจากทะเบียน ตรวจสมาชิกก่อนออก session ปฏิเสธรหัสที่ส่งมาแล้วไม่ผ่าน เก็บเวลา 8 ชั่วโมงหรือ 14 วันเมื่อเลือกจำการเข้าสู่ระบบ |
| [session.ts](../src/server/factory-runtime/session.ts) และ [.env.example](../.env.example) | คุกกี้ HttpOnly เดิมเก็บ UUID และ Firebase session ที่เข้ารหัสด้วย AES-256-GCM พร้อม IV สุ่มต่อครั้ง ต้องมี `FACTORY_SESSION_KEY` ฝั่งเว็บแบบสุ่ม 32 ไบต์ในรูป hex 64 ตัว ใช้ค่าเดียวกันทุก instance แยกจากรหัสฐานข้อมูล เก็บในระบบจัดการความลับ การเปลี่ยนค่าจะทำให้ session โรงงานใหม่เดิมใช้ไม่ได้ หากไม่มีค่าหรือคุกกี้ยาวเกินขีดจำกัด ระบบจะไม่ออก session แบบนี้ |
| [routing.ts](../src/server/factory-runtime/routing.ts) และ [admin.ts](../src/server/factory-runtime/admin.ts) | ตรวจการเพิกถอน Firebase session, UID, อีเมล, ACTIVE, งาน COMPLETED และ config ทุกครั้งที่ขอข้อมูล ใช้ [การเชื่อมต่อรายโรงงาน](factory-runtime-access.md) ตรวจผู้ใช้และบทบาทที่เปิดใช้ในธุรกรรมอ่านเดียวกับข้อมูล ใช้เฉพาะโมดูลที่เปิดใช้ ชื่อและรหัสโรงงานมาจากทะเบียน |
| [การแยกเส้นทางเดิม](../src/server/auth/server-auth.ts) และ [Super Admin](../src/server/platform-admin/authorization.ts) | ปฏิเสธ session แบบผูกโรงงานบนเส้นทางที่ยังไม่รองรับ การเข้า `/admin/login` ยังออก session 8 ชั่วโมงโดยไม่มีตัวเลือกจำการเข้าสู่ระบบ โรงงานเดิมใช้สิทธิ์และฐานเดิมต่อไป ยังไม่ได้เพิ่มเงื่อนไขสถานะทะเบียนให้เส้นทางเดิม |
| [layout เดิม](../app/%28factory%29/layout.tsx) และ [หน้าโรงงาน](../app/factories/%5BfactoryId%5D/dashboard/page.tsx) | ผู้ใช้ session ใหม่ที่เข้า `/dashboard` หรือหน้าในกลุ่มเดิมจะถูกส่งไป `/factories/<uuid>/dashboard` หน้าใหม่ตรวจสมาชิกก่อนแสดงข้อมูล แยกจาก provider ที่อ่านฐานเดิม ใช้ [Dashboard](../src/features/dashboard/dashboard.tsx) เดิม ปิด[ลิงก์คิวงาน](../src/features/dashboard/work-queue-cards.tsx) ที่ยังไม่รองรับ และ[ออกจากระบบ](../src/features/dashboard/factory-logout.tsx) ผ่าน POST ที่ตรวจ CSRF |
| [GET /api/auth/me](../app/api/auth/me/route.ts) และ [GET /api/settings/branding](../app/api/settings/branding/route.ts) | ใช้โรงงานตาม session เท่านั้น ห้ามระบุ `factoryId` ใน query ข้อมูลผู้ใช้ไม่มี UID หรือ secret reference หน้าตาโรงงานเดิมก่อนล็อกอินยังเป็นข้อมูลสาธารณะตามเดิม |
| [read.ts](../src/server/factory-runtime/read.ts) | GET สำหรับสองรายการด้านล่างต้องส่ง `factoryId=<uuid>` ครั้งเดียวตรงกับ session ของโรงงานใหม่ โรงงานเดิมไม่ส่งพารามิเตอร์นี้ ตรวจสิทธิ์ก่อนอ่าน ห้ามลองฐานเดิมเมื่อเกิดข้อผิดพลาด |
| [GET /api/dashboard](../app/api/dashboard/route.ts) และ [SQL](../src/server/dashboard.ts) | ส่ง `from` และ `to` ตามเดิม ต้องมีโมดูล `dashboard` กรองตัวเลขตามสิทธิ์ต้นทาง อ่านตามลำดับบน client รายโรงงาน หากคำสั่งใดผิดพลาดจะยกเลิกธุรกรรม ส่วนระบบเดิมยังแยกข้อผิดพลาดรายส่วนได้ |
| [GET /api/sales-hub/orders](../app/api/sales-hub/orders/route.ts) และ [SQL](../src/server/sales-hub/production.ts) | ต้องมี `production_orders` อ่านคำสั่ง ประวัติและรุ่นจาก schema เดียวกัน ดู [หน้าคำสั่งผลิตและเงื่อนไข POST](factory-order-status.md) สำหรับโรงงานใหม่ |

## หลักฐานในเครื่องเมื่อจบงาน Dashboard

ผลด้านล่างเป็นบันทึกก่อนเพิ่ม [หน้าคำสั่งผลิตและสถานะ](factory-order-status.md) ซึ่งใช้หน้าครอบร่วมที่ `app/factories/[factoryId]/workspace.tsx`

- PASS 35/35 ในชุด HTTP, Dashboard, Super Admin และ branding เพิ่มกรณีคุกกี้ถูกแก้ไข ไม่มีคีย์ เปลี่ยนโรงงานใน URL ส่งรหัสซ้ำ แท็บเก่า สมาชิกถูกปิด สิทธิ์ไม่ครบ และการอ่านข้อมูลเดิม
- PASS 1/1 สัญญาหน้า Login ตามเส้นทางกลางและหน้าโรงงาน ตรวจ source เท่านั้น
- PASS 16/16 ในชุด Worker บน PostgreSQL 18 ชั่วคราว รวมการสร้างสองโรงงานที่ใช้ UID เดียวกัน จำนวน PR ต่างกัน การลดสิทธิ์ ปิดโมดูลและโรงงาน และ [การอ่านคำสั่ง Hub จริงจากฐานแยก](../scripts/fixtures/factory-services.mjs) ใช้ตัวจำลอง Firebase, Secret Manager และบริการภายนอกใน scripts
- PASS TypeScript และ ESLint เฉพาะรายการด้านล่าง รวมทั้ง `git diff --check`
- นับข้อความ `foliar_fertilizer` ในไฟล์ ts และ tsx ของ `app/api` และ `src/server` จาก 470 ครั้งใน 45 ไฟล์ที่ `730ac39` เหลือ 451 ครั้งใน 43 ไฟล์ รวมจุดตรวจความปลอดภัยที่ยังต้องคงไว้
- NOT RUN เบราว์เซอร์จริง, บริการคลาวด์จริง, build และชุดตรวจทั้งโครงการ ไม่มี migration ใหม่หรือการเปลี่ยน Cloud SQL, IAM, secret และ deployment ยังไม่เปิด Worker, บริการภายนอก หรืออนุมัติ template

## คำสั่งตรวจที่ใช้

```powershell
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-login-boundary.unit.test.mjs scripts/dashboard-analytics.unit.test.mjs scripts/platform-admin-authorization.unit.test.mjs scripts/factory-branding.unit.test.mjs
node --test --test-isolation=none --test-name-pattern="^Login submits" scripts/factory-ui.contract.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test scripts/provisioning-worker.postgres.test.mjs
node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' 'app/(factory)/layout.tsx' 'app/factories/[factoryId]/dashboard/page.tsx' app/api/auth/login/route.ts app/api/auth/me/route.ts app/api/dashboard/route.ts app/api/settings/branding/route.ts src/features/dashboard/dashboard.tsx src/features/dashboard/work-queue-cards.tsx src/features/dashboard/factory-logout.tsx src/features/login/login.tsx src/server/auth/server-auth.ts src/server/dashboard.ts src/server/factory-runtime/admin.ts src/server/factory-runtime/routing.ts src/server/factory-runtime/session.ts src/server/platform-admin/authorization.ts src/server/factory-runtime/read.ts app/api/sales-hub/orders/route.ts src/server/sales-hub/production.ts
node node_modules/eslint/bin/eslint.js 'app/(factory)/layout.tsx' 'app/factories/*/dashboard/page.tsx' app/api/auth/login/route.ts app/api/auth/me/route.ts app/api/dashboard/route.ts app/api/settings/branding/route.ts src/features/dashboard/dashboard.tsx src/features/dashboard/work-queue-cards.tsx src/features/dashboard/factory-logout.tsx src/features/login/login.tsx src/server/auth/server-auth.ts src/server/dashboard.ts src/server/factory-runtime/admin.ts src/server/factory-runtime/routing.ts src/server/factory-runtime/session.ts src/server/platform-admin/authorization.ts scripts/dashboard-analytics.unit.test.mjs scripts/factory-login-boundary.unit.test.mjs scripts/platform-admin-authorization.unit.test.mjs scripts/provisioning-worker.postgres.test.mjs src/server/factory-runtime/read.ts app/api/sales-hub/orders/route.ts src/server/sales-hub/production.ts scripts/factory-ui.contract.test.mjs scripts/fixtures/factory-services.mjs
git diff --check
rg --count-matches -F 'foliar_fertilizer' app/api src/server -g '*.ts' -g '*.tsx'
git grep -n -F 'foliar_fertilizer' HEAD -- 'app/api/*.ts' 'src/server/*.ts' 'app/api/*.tsx' 'src/server/*.tsx'
```
