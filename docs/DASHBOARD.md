# Dashboard • รอตรวจทาน

[สารบัญและสถานะ](CODING-STANDARDS.md) · [สัญญา API](API-CONTRACT.md) · [ฐานข้อมูล](DATABASE.md) · [PR ส่วนกลาง](PR-CHECKLIST.md)

**IMPLEMENTED · วัตถุประสงค์** แสดงข้อมูลจากเอกสารจริงแยกตามช่วงเวลา สิทธิ์ และหน่วยสินค้า

## จุดแก้และสิ่งที่ต้องรักษา

| ไฟล์ | IMPLEMENTED · หน้าที่ | REQUIRED · เมื่อแก้ |
| --- | --- | --- |
| [`app/factories/[factoryId]/dashboard/page.tsx`](../app/factories/[factoryId]/dashboard/page.tsx) | หน้ารายโรงงาน | ส่ง factoryId ของ workspace ไปยัง Dashboard และคงการตรวจสิทธิ์ |
| [`src/features/dashboard/dashboard.tsx`](../src/features/dashboard/dashboard.tsx) | Dashboard และ requestDashboard จัดการช่วงเวลาและโหลดข้อมูล | คง AbortSignal และเปลี่ยน URL ปลายทางตามโรงงาน |
| [`app/api/dashboard/route.ts`](../app/api/dashboard/route.ts) | อ่านช่วงแล้วเรียก withFactoryRead | รักษา no-store และไม่เปิดรายละเอียด DB ใน error |
| [`src/server/factory-runtime/read.ts`](../src/server/factory-runtime/read.ts) | ตรวจ session และ factoryId แจก ReadSource | ปฏิเสธ id หาย ซ้ำ หรือผิด scope |
| [`src/server/dashboard.ts`](../src/server/dashboard.ts) | readDashboard กรองแต่ละ section ตาม module | ตรวจ validRange และ serialize query บน client เดียว |
| [`src/server/dashboard-stock.ts`](../src/server/dashboard-stock.ts) | readRawStock และ readWipStock อ้างตารางราย schema | ใช้ db.schema ที่ตรวจแล้วกับทุก join |
| [`src/features/dashboard/dashboard-domain.ts`](../src/features/dashboard/dashboard-domain.ts) | validRange, buildTrend และ awaitingReceipt | รักษาช่วงวันที่ ขอบเขตวัน และหน่วยที่ใช้เทียบ |
| [`src/features/dashboard/dashboard-stock.ts`](../src/features/dashboard/dashboard-stock.ts) | stockPosition, newestPerItem และ rawRefill | แยกหน่วยและเดือนล่าสุดรายสินค้า |

## สัญญาของโมดูล

- **IMPLEMENTED · ฟังก์ชันและ component ร่วม** ใช้ Dashboard, periodRange และ validRange ตาม domain รักษาเกณฑ์ช่วงไม่เกิน 366 วันและวันปัจจุบันตามกรุงเทพฯ
- **IMPLEMENTED · Context และฐานข้อมูล** withFactoryRead ส่ง user และ ReadSource ที่มี client กับ schema ไป readDashboard ผ่าน callback ของ route ใช้ client ของ transaction สำหรับ tenant
- **IMPLEMENTED · API** GET `/api/dashboard?from=...&to=...` เพิ่ม factoryId ค่าเดียวเมื่อมี scoped session ตอบ ok และ data ตรวจสถานะและการโหลดล้มเหลวแต่ละส่วน
- **REQUIRED · RBAC และ tenant** ต้องมี dashboard และสิทธิ์ของแหล่งข้อมูลที่แต่ละส่วนใช้ ห้ามคำนวณยอดที่ไม่มีสิทธิ์แล้วซ่อนเฉพาะ UI ป้องกันข้อมูลเก่าข้ามแท็บ
- **REQUIRED · Transaction และข้อมูล** ถ้า query ใน transaction ของโรงงานล้มเหลวให้ยุติ ห้ามเปิด pool ใหม่หรือแสดงยอดไม่ครบเป็นยอดจริง ห้ามรวมคนละหน่วย
- **REQUIRED · [Template](FACTORY-TEMPLATE.md)** เปลี่ยนการจัดวางหรือการคำนวณอย่างเดียวไม่ต้องแก้ SQL หากเปลี่ยนแหล่งอ่านให้ตรวจ table, field, index และสิทธิ์ SELECT ในทุก schema ตาม [Stock](STOCK.md)
- **LEGACY EXCEPTION** endpoint นี้ใช้ fetch ตรงโดยส่ง factoryId ตาม session ไม่ใช้ modules dispatcher กรณีไม่มี scoped session ต้องไม่มี factoryId และใช้ legacyReadSource ซึ่งแยกความล้มเหลวของส่วนที่อ่านอิสระได้

## ตัวอย่างสำหรับรีวิว

**IMPLEMENTED** ตัวอย่างบางส่วนจาก [route.ts](../app/api/dashboard/route.ts) ภายในบริบทของไฟล์นั้น

```ts
const data = await withFactoryRead(request, "dashboard", (user, db) =>
      readDashboard(user, range, db),
    );
```

**REQUIRED** ห้ามใช้รูปแบบนี้ (ตัวอย่างสมมติ) `fetch("/api/dashboard")` เป็นคำขอสำรองเมื่อโรงงานที่เลือกอ่านไม่สำเร็จ

## Focused Tests และ PR

**REQUIRED** เลือกตามส่วนที่แก้และ [กติกาทดสอบ](TESTING-RULES.md)

- [dashboard-analytics.unit.test.mjs](../scripts/dashboard-analytics.unit.test.mjs) — ช่วงเวลา หน่วย สิทธิ์ แหล่งข้อมูลและกรณีล้มเหลว
- [factory-login-boundary.unit.test.mjs](../scripts/factory-login-boundary.unit.test.mjs) — เลือก login without a code และ login binds the tenant
- [factory-gateway.postgres.test.mjs](../scripts/factory-gateway.postgres.test.mjs) — ตรวจการอ่าน Stock สอง schema เมื่อเปลี่ยน SQL

**REQUIRED** ตรวจเพิ่มก่อนส่ง PR

- [ ] ทดสอบวันต้นและท้ายช่วง ช่วงว่างและกรณีส่วนหนึ่งอ่านไม่ได้
- [ ] เทียบผู้ใช้ต่างสิทธิ์และสลับ factoryId ทั้งค่าซ้ำและค่าผิดโรงงาน
