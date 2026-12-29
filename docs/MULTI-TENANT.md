# เส้นทางข้อมูลหลายโรงงาน • รอตรวจทาน

ดู [ภาพรวมระบบ](ARCHITECTURE.md) และ [Inventory เดิม](multi-tenant-runtime.md) ตารางนี้ใช้ตามรอยคำขอเมื่อแก้โค้ด ตรวจ [ความหมายสถานะ](CODING-STANDARDS.md)

## จาก URL ถึงสิทธิ์จริง

| สถานะ | จุดที่ตามอ่าน | หน้าที่และเงื่อนไข |
| --- | --- | --- |
| IMPLEMENTED | [login](../app/api/auth/login/route.ts) → [routing](../src/server/factory-runtime/routing.ts) | เมื่อมี factoryCode ใช้ resolveFactoryLogin หา UUID จาก registry ที่ ACTIVE ตรวจ Firebase และสมาชิกก่อน sealFactorySession ห้ามใช้ factoryId หรือ schema จาก login body |
| IMPLEMENTED | [session](../src/server/factory-runtime/session.ts) → [routing](../src/server/factory-runtime/routing.ts) | withFactorySession เปิด envelope เทียบ expectedId ตรวจ credential อีกครั้ง withMember ตรวจผู้ใช้จริง role ที่ active และ module ที่เปิดของโรงงานนั้น |
| IMPLEMENTED | [FactoryWorkspace](../app/factories/[factoryId]/workspace.tsx) → [module map](../src/lib/business-modules.ts) → [page](../app/factories/[factoryId]/[...path]/page.tsx) | สร้างเมนูจาก app_modules ที่ active และตรงสิทธิ์ เทียบ href กับ businessModules แล้วเลือก component ด้วย modulePage และ switch ดู settings เพิ่ม role และตรวจ provider ที่ผูก key ตาม factory และ path |
| IMPLEMENTED | [client](../src/lib/factory-path.ts) → [dispatcher](../app/api/factories/[factoryId]/modules/[...path]/route.ts) → [business](../src/server/factory-runtime/business.ts) | businessFetch แปลง URL ภายใน origin สำหรับโมดูลร่วม withBusinessSession ตรวจ session แล้วจึงเข้า businessRequests.run ใน [AsyncLocalStorage](../src/server/factory-runtime/business-context.ts) |
| IMPLEMENTED | [server auth](../src/server/auth/server-auth.ts) → [access repository](../src/server/auth/access-repository.ts) | readCurrentFactoryUser อ่าน scoped user เมื่ออยู่ใน dispatcher ส่วน getFactoryDatabasePool เลือก scoped.pool ใช้เฉพาะภายใน request ที่ตรวจแล้ว |
| LEGACY EXCEPTION | [login เดิม](factory-runtime-routing.md) | เฉพาะคำขอเดิมที่ไม่ระบุ code ใช้ session เดิมและเส้นทาง /dashboard ได้ ห้าม retry แบบไม่ส่ง code หรือเปลี่ยน pool หลัง scoped request ล้มเหลว |

## เมื่อเปลี่ยนเมนูหรือหัวกระดาษ

- **REQUIRED** ตรวจทั้ง module key, href, route, provider, registry/seed, สิทธิ์จริง และ [API](API-CONTRACT.md) การมีหน้าที่เปิดได้ไม่ทำให้มีสิทธิ์ API อย่าเปลี่ยนรายการ Sidebar ให้ตรงกับจำนวนใน test โดยไม่มีหลักฐาน
- **IMPLEMENTED** [business-navigation](../src/components/factory/business-navigation.tsx) ให้ useModulePath และ useBusinessRouter ส่วน businessHref รักษา prefix ใช้ factoryId แยก state/cache และทิ้งคำตอบเก่าเมื่อเปลี่ยนแท็บหรือบัญชี ดู key ใน page ด้านบน
- **IMPLEMENTED** [BrandingProvider](../src/components/factory/branding-provider.tsx) อ่านและบันทึกผ่าน [branding API](../app/api/settings/branding/route.ts) โดยใช้ version ใช้ useBranding สำหรับ UI และ useDocumentHeading สำหรับเอกสาร ดู [branding.ts](../src/lib/branding.ts) สำหรับการแยกค่ารูปแบบ
- **LEGACY EXCEPTION** legacyPaperHeading ใช้เฉพาะ branch ไม่มี factory prefix เส้นทางรายโรงงานให้ชื่อบริษัทว่าง และไม่ยืมชื่อโรงงานเดิมขณะโหลดหรือผิดพลาด ห้ามเติมชื่อบริษัทตายตัวใน PDF, Excel หรือ JSX
- **REQUIRED** ตรวจ [tenant login](../scripts/factory-login-boundary.unit.test.mjs) และ [branding](../scripts/factory-branding.unit.test.mjs) เฉพาะส่วนที่แก้ ทดสอบ URL คนละโรงงาน cookie ผิด scope ผู้ใช้ถูกถอนสิทธิ์ และการสลับแท็บ ดู [กติกาทดสอบ](TESTING-RULES.md)

Dashboard และ Hub orders ใช้ endpoint เฉพาะตาม [API Contract](API-CONTRACT.md) ดู [Database](DATABASE.md) สำหรับความแตกต่างระหว่าง client ใน transaction กับ pool ภายในคำขอ
