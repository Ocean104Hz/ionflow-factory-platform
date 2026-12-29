# ข้อมูลกลางและรายการอ้างอิง • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** จัดการข้อมูลตั้งค่าที่หลายโมดูลอ่านร่วมกันภายในโรงงานเดียว และรักษาข้อมูลอ้างอิงที่เอกสารเดิมบันทึกไว้

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`src/components/factory/use-settings-postgres.ts`](../src/components/factory/use-settings-postgres.ts) | SettingsPostgresProvider และ useSettingsPostgres เก็บ snapshot และ versions | ส่ง expectedVersion ที่อ่านจากโรงงานปัจจุบัน ไม่รวม state คนละโรงงาน |
| [`src/features/master-data/master-provider.tsx`](../src/features/master-data/master-provider.tsx) | MasterDataProvider และ useMasterData ให้ capture และ retain | รักษา reference ของเอกสารเดิมเมื่อชื่อกลางเปลี่ยน |
| [`src/features/master-data/master-domain.ts`](../src/features/master-data/master-domain.ts) | captureReferences และ retainReferences | ตรวจชนิดและข้อมูลที่ snapshot เก็บไว้ก่อนแก้ mapping |
| [`src/lib/business-modules.ts`](../src/lib/business-modules.ts) | canReadMasters ตรวจกลุ่ม masterConsumers | เพิ่มสิทธิ์อ่านเท่าที่โมดูลต้องใช้ ไม่เปิดทุกหน้า |
| [`app/api/settings/masters/route.ts`](../app/api/settings/masters/route.ts) | โหลด master และ personnel ส่งคำสั่งเขียนไป service | คง Origin, CSRF, role และการรายงานข้อจำกัดการลบ |
| [`src/server/factory-masters.ts`](../src/server/factory-masters.ts) | loadMasters, saveFactoryMaster และ deleteFactoryMaster | ตรวจ version ใต้ lock และตรวจจำนวนแถวที่ลบ |
| [`src/server/factory-master-references.ts`](../src/server/factory-master-references.ts) | inspectFactoryMasterReferences ตรวจแหล่งที่อ้างอิง | เพิ่มแหล่งตรวจเมื่อมีเอกสารชนิดใหม่ รักษาผล unverified |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ useMasterData ใน provider ของโรงงานนั้นร่วมกับ useSettingsPostgres ไม่สร้างรายการจาก fixture เมื่อโหลดไม่ได้
- **IMPLEMENTED · Context และฐานข้อมูล** businessFetch → settings/masters → readCurrentFactoryUser และ getFactoryDatabasePool ภายใต้ dispatcher สำหรับ tenant ใช้ client ของการลบตรวจ reference
- **IMPLEMENTED · API** GET `/api/settings/masters` รับ snapshot พร้อม personnel ส่วน POST รับ row กับ expectedVersion ที่เป็น null สำหรับสร้างหรือ string สำหรับแก้ DELETE ส่ง id และ expectedVersion
- **REQUIRED · RBAC และ tenant** scoped GET ตรวจ canReadMasters การเขียนผ่าน dispatcher ต้องมี settings และ factory_admin ส่วน handler ตรวจ role ที่ server ด้วย ห้ามผู้ใช้ที่เห็นตัวเลือกแก้ข้อมูลกลางโดยปริยาย
- **REQUIRED · Transaction และข้อมูล** ใช้ advisory lock ตรวจ version และ reference ภายใน transaction เดียว ลบได้ต่อเมื่อผล clear และตรงเพียงแถวเดียว เมื่อมีการอ้างอิงให้ปิดใช้งานตามกฎเดิม เมื่อเช็กไม่ครบให้ปฏิเสธ
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** ตรวจ [0002 settings](../migrations/0002_factory_settings.up.sql) ถ้าชนิดใหม่ต้องเพิ่ม table, grant หรือ seed ห้ามนำข้อมูลจริงของโรงงานหนึ่งไปเป็นข้อมูลตั้งต้นของทุกแห่ง
- **LEGACY EXCEPTION** เส้นทาง Foliar เดิม GET ใน handler เรียก requireUser ส่วน scoped GET มีเงื่อนไข masterConsumers เพิ่ม ห้ามอ้างว่าใช้สิทธิ์เท่ากันหรือเปิด route เดิมเป็นทางเลี่ยง

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [factory-masters.ts](../src/server/factory-masters.ts) ภายในบริบทของไฟล์นั้น

```ts
if (current.versions[id] !== expectedVersion) {
      throw new SettingsError(
        409,
        "ข้อมูลถูกแก้ไขแล้ว กรุณาโหลดใหม่ก่อนลบ",
      );
    }
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `if (references.status !== "referenced") deleteRow()` เพราะผล unverified ยังไม่ยืนยันว่าปลอดภัย

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [master-settings.unit.test.mjs](../scripts/master-settings.unit.test.mjs) — การแก้ไข ข้อมูลซ้ำ และค่าที่ไม่ถูกต้อง
- [internal-masters.unit.test.mjs](../scripts/internal-masters.unit.test.mjs) — ชนิด ID การลบและ reference ระดับ domain ยังไม่พิสูจน์ DELETE ในฐานจริง
- [factory-login-boundary.unit.test.mjs](../scripts/factory-login-boundary.unit.test.mjs) — เลือก business module requests เมื่อเปลี่ยน scope หรือสิทธิ์

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ทดสอบ expectedVersion เก่า แหล่งอ้างอิงอ่านไม่ได้ และรายการที่มีการใช้งาน
- [ ] เปลี่ยนชื่อกลางแล้วยังเห็น snapshot ในเอกสารเก่า สลับโรงงานแล้วไม่พบตัวเลือกของอีกโรงงาน
