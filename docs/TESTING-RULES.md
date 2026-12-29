# เลือกการตรวจตามผลกระทบ • รอตรวจทาน

ดู [คำสั่งพื้นฐานและข้อจำกัด](TESTING.md) และ [สถานะจริง](STATUS.md) คำสั่งในหน้านี้เป็นตัวอย่างเลือกใช้เมื่ออยู่ในขอบเขตงาน รอบเอกสารไม่รัน test หรือ build

- **IMPLEMENTED** ใช้ Node test runner ใน scripts ตรวจชื่อ test และการนำเข้า dependency จากไฟล์ก่อนเลือก โดยเฉพาะ flag ของ TypeScript, react-server และ module mocks ไม่มีการพึ่ง npm test แบบรวม
- **REQUIRED** เพิ่ม regression ที่พิสูจน์พฤติกรรมเมื่อแก้โค้ด ระบุกรณีสำเร็จ ปฏิเสธ ข้อมูลเก่า และข้อมูลอีกโรงงาน เลือกเฉพาะไฟล์ในคู่มือโมดูลที่เกี่ยวข้อง ถ้าไฟล์มีหลายส่วนให้จำกัดชื่อและตรวจว่ารันได้จริงอย่างน้อยหนึ่งเคส ห้าม skip หรือลด assertion เพื่อให้ผ่าน
- **REQUIRED** แยกผล mock/fixture, PostgreSQL ชั่วคราว, Cloud จริง, build และ deployment ลง PR ให้ชัด บันทึกคำสั่ง จำนวนผ่าน ล้มเหลว ข้าม และ NOT RUN หรือ BLOCKED พร้อมเหตุผล ห้ามนำหลักฐานก่อนแก้มาแทนผลรอบนี้

## เลือกตัวอย่างเดียวที่ตรงกับงาน

**REQUIRED** ใช้จาก root ตัวอย่างจาก [ผลตรวจที่บันทึกไว้](release-verification.md) เปลี่ยน selector ตามชื่อใน checkout ห้ามรวมทุกคำสั่งเป็นค่าเริ่มต้น

```powershell
node --experimental-strip-types --test --test-isolation=none --test-name-pattern='^business module requests' scripts/factory-login-boundary.unit.test.mjs
node --experimental-strip-types --test --test-isolation=none --test-name-pattern='^pending packing' scripts/finished-goods-movements.unit.test.mjs
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-template.unit.test.mjs
```

**REQUIRED** ถ้า test ใช้ชุดย่อยที่ต้องเตรียมข้อมูลจาก parent ก่อน เช่น [worker](../scripts/provisioning-worker.postgres.test.mjs) ให้ตรวจ setup, ลำดับและขอบเขตอนุญาตก่อนเลือก selector ห้ามถือว่าเรียก fixture ตรงแล้วเทียบเท่าการรันผ่าน test runner

**REQUIRED** ฐานทดสอบต้องยืนยัน PG18_BIN และ [fixture](../scripts/fixtures/factory-postgres.mjs) ก่อนรัน ใช้ PostgreSQL 18.7 สำหรับ 0042 ตรวจว่าไม่ชี้ proxy จริง [Hub contract](../scripts/factory-hub-contract.postgres.test.mjs) ต้องมี SALES_HUB_CHECKOUT เพิ่ม ผล skip จาก environment ไม่พร้อมต้องรายงาน ห้ามอนุมานว่าชื่อ rollback หรือ integration หมายถึงฐานชั่วคราวเสมอ

```powershell
node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-concurrency=1 scripts/foliar-packing.postgres.test.mjs
```

- **REQUIRED** ถ้าแตะ schema ให้เลือก [Template PostgreSQL](../scripts/factory-template.postgres.test.mjs) และเมื่อกระทบ gateway ให้เลือก [Gateway](../scripts/factory-gateway.postgres.test.mjs) ด้วย runner ฐานชั่วคราวด้านบน ตรวจข้ามโรงงานด้วย ID หรือเลขเดียวกันและคนละข้อมูล
- **REQUIRED** การแก้ UI ตรวจ draft, การสลับโรงงาน, การโหลดช้าและ error การทดสอบ source หรือ mock ไม่ยืนยันผลใน browser การแก้ auth ตรวจ [boundary](../scripts/factory-login-boundary.unit.test.mjs) เฉพาะกรณีที่กระทบ
- **REQUIRED** งานเอกสารตรวจลิงก์ ชื่อจริง สถานะ และ `git diff --check` รวมตรวจไฟล์ใหม่ที่ยังไม่ tracked ต่างหาก งานโค้ดใช้ ESLint เฉพาะไฟล์ที่แก้ เคารพเงื่อนไขอนุมัติใน [AGENTS](../AGENTS.md) สำหรับงานวงกว้างและ Production
