# Phase 3 — ทดลองเลือกและสลับโรงงาน

## การทดลองในเครื่อง

รันจากราก repository บน Windows ที่มี Node 24, PostgreSQL 18, Chrome และ playwright-core (ทดสอบด้วย 1.59.1) ใช้ PowerShell process แยกเพื่อไม่ให้ตัวแปรทดสอบค้างใน shell เดิม

```powershell
pwsh -NoProfile -File ./scripts/test-factory-preview.ps1 -Interactive
```

ให้พอร์ต loopback 59637 และ 59783 ว่างไว้ก่อนเริ่ม ตัวทดสอบเปิด Chrome ใน profile ชั่วคราว เดินตามกรณีทดสอบอัตโนมัติก่อน จากนั้นคืนสิทธิ์ผู้ทดสอบใน fixture และเปิดหน้าเลือกโรงงานให้ลองเอง ปิดแท็บเมื่อเสร็จหรือรอครบ 10 นาทีเพื่อให้จบงานตามปกติ ชุด headless ด้านล่างเป็นชุดที่รันตรวจรับจริง ยังไม่ได้รันโหมดหน้าต่าง Interactive

ใช้ playwright-core ที่ resolve ได้จากเครื่อง หรือกำหนด PREVIEW_PLAYWRIGHT เป็น path ของแพ็กเกจที่เชื่อถือได้ เครื่องที่ทดสอบใช้สำเนาจาก npm cache ใน node_modules/.cache/phase3-pw-1591/package ไม่มีการแก้ package.json หรือ lockfile ไฟล์ภาพจะอยู่ที่ .next/phase3-evidence/ และอาจถูกล้างพร้อม Next cache

## เส้นทางและความปลอดภัย

- app/page.tsx และ src/features/login/login.tsx ยังไป /dashboard หลังเข้าสู่ระบบ app/(factory)/layout.tsx ตรวจผู้ใช้ก่อนโหลด providers และ AppShell ที่ใช้ global permissions เช่นเดิม
- app/(factory-preview) เป็นกลุ่มขนานกับ (factory) แยก /select-factory และ /factory-workspace/[factoryId] ออกจาก dashboard และ providers ธุรกิจ Root Layout ยังใช้ BrandingProvider แต่แยก LegacyBranding ออกด้วย useSelectedLayoutSegment เพื่อไม่เริ่ม fetch ในกลุ่ม Preview
- src/features/factory-preview/page.tsx ใช้ connection() และ Session Cookie เดิมที่ตรวจด้วย verifyFirebaseSessionCookie ไม่มี test account ในเส้นทาง runtime
- src/server/factories/preview.ts ปฏิเสธนอก development/test, เมื่อ K_SERVICE ถูกตั้ง หรือไม่มี flag กับข้อมูลยืนยันคลัสเตอร์ครบ ตรวจชื่อคลัสเตอร์สุ่มต่อรอบ ชื่อฐาน factory_preview, IP, port และ role บน connection เดียวก่อนอ่าน app_users, membership หรือ registry ใช้ REPEATABLE READ READ ONLY สำหรับ snapshot เดียวต่อคำขอ ปิด client หลังจบ ไม่มี fallback ไป Cloud SQL
- src/server/factories/membership.ts รับ connection ทางเลือกเฉพาะฝั่ง server เส้นทางเดิมใช้ getFactoryDatabasePool() เหมือนเดิม Preview ตรวจผู้ใช้ active และ role ขั้นต่ำตาม login เดิม แล้วใช้ requireFactoryAccess กับ URL และ listAuthorizedFactories กับเมนู อ่านชื่อผ่าน factoryRegistry เฉพาะ ID ที่ผ่านสิทธิ์ ส่งเพียง displayName, current และรายการ id, code, name, company, companyId, roles ไม่มี modules หรือ Trusted Context
- 0 โรงงานแสดงข้อความติดต่อผู้ดูแล 1 โรงงานไป workspace โดยตรง หลายโรงงานจัดกลุ่มตามบริษัท เลือกด้วย RadioGroup สลับผ่าน DropdownMenu โหลดเอกสารใหม่ทั้งหน้า ไม่มี prefetch, query cache, cookie เพิ่ม หรือ browser storage ปิดการแสดงผลตอน pagehide และ reload เมื่อกลับจาก BFCache การถอนสิทธิ์มีผลในการตรวจครั้งถัดไป แท็บที่เปิดค้างไม่มี push แจ้งเตือน
- หน้าไม่พบหรือไม่มีสิทธิ์ใช้ notFound() ระดับ route group การสตรีมของ Next ทำให้ HTTP อาจเป็น 200 แม้แสดงหน้าปฏิเสธแล้ว ห้ามใช้ HTTP 200 ของหน้าเป็นหลักฐานสิทธิ์ เมื่อ DB ผิดพลาดให้ลองใหม่ ไม่มีข้อมูลตัวอย่างสำรอง
- ไม่มีการเรียก business transaction หรือส่ง policy ใหม่ให้ scoped-database.ts กลไก WeakSet และ gate ของ Phase 2B ยังคงเดิม ไม่มี migration จริง และไม่มีการเปิดโรงงานใหม่

## หลักฐานและข้อจำกัด

scripts/test-factory-preview.ps1 สร้าง cluster ชั่วคราว ตรวจ data_directory, cluster_name และ schema ว่างใน integration test ก่อนสร้าง fixture ชื่อฐานเริ่มต้น production เฉพาะใน cluster ทิ้งได้เพื่อให้ตรงกับเงื่อนไข migration เดิม จากนั้นเปลี่ยนชื่อเฉพาะฐานชั่วคราวเป็น factory_preview ชุด browser ทำสำเนาเฉพาะไฟล์ที่จำเป็นไว้ใน .next/preview-* และแทนที่เฉพาะ Firebase verifier ในสำเนาด้วย token สุ่มสำหรับทดสอบบน loopback ปิดและล้างหลังเสร็จ ไม่ใช้ .env.local ของแอปเป็นเป้าหมายทดสอบ

คำสั่งที่ใช้ตรวจรับ

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.unit.test.mjs scripts/factory-membership.unit.test.mjs scripts/factory-isolation.unit.test.mjs
./scripts/test-factory-preview.ps1 -Browser
node_modules/.bin/tsc.cmd -p scripts/tsconfig.factory-preview.json
node_modules/.bin/eslint.cmd "app/(factory-preview)/**/*.tsx" src/features/factory-preview src/components/factory/branding-provider.tsx src/server/factories/membership.ts src/server/factories/preview.ts scripts/factory-preview.*.mjs
```

ภายใน runner และชุด compatibility ใช้คำสั่งเหล่านี้แยกกันใน disposable cluster ใหม่ต่อไฟล์ ห้ามรันกับฐานจริง

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.integration.test.mjs
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-membership.integration.test.mjs
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-isolation.integration.test.mjs
```

- PASS 8 unit (Preview 2, Membership 4, Isolation 2), 4 PostgreSQL preview, 1 Chrome, 11 Membership integration, 11 Isolation integration รวม 35 ไม่ซ้ำ ไม่มี skip
- Chrome 158.0.8127.109 บน Next dev ตรวจจอ 1340×820 และ 375×812, Space, ลูกศร, Enter, End, สองแท็บ, direct URL, back หลัง revoke, loading, empty, selected, retry หลังจำลองตารางหายและคืนตารางจริงใน fixture ไม่มีคำขอ /api/* หรือ /dashboard ไม่มี console error หรือ page error ได้ Cache-Control no-store ในหน้าเลือกที่ตรวจ
- Scoped TypeScript และ ESLint ผ่าน ไม่มี full build, full suite, production login, Firebase จริง หรือ deployment การยืนยัน redirect และ legacy layout เป็นการตรวจ source contract ไม่ใช่ browser regression ของทุกหน้าเดิม ไม่ได้จำลอง network race ทุกลำดับหรือทดสอบทุก browser
- ก่อน Phase 4 ต้องกำหนดผู้ดูแลทะเบียนและสิทธิ์เฉพาะ action, ยืนยันข้อมูลเดิมและ approved mapping, วาง audit log และทดสอบขอบเขตการจัดการข้ามบริษัท โดยยังคง gate ธุรกิจปิด
