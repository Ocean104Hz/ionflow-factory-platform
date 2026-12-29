# รายการตรวจ PR ก่อนรวมเข้า main • รอตรวจทาน

**REQUIRED** คัดส่วนที่เกี่ยวข้องไปใน PR ระบุหลักฐานหรือเหตุผลที่ไม่เกี่ยวข้องในแต่ละข้อ ไม่ใส่ข้อมูลลับหรือข้อมูลลูกค้าจริง

## ขอบเขตและการรวมงาน

- [ ] ระบุ A โรงงานเดิม, B ระบบสร้างโรงงาน หรือทั้งสอง พร้อมไฟล์ร่วมและผู้ใช้ API ที่กระทบ อ่าน [กฎหลัก](../AGENTS.md), กฎ directory และ [คู่มือโมดูล](CODING-STANDARDS.md) แล้ว
- [ ] ระบุ base commit และ target ล่าสุดที่ตรวจสอบ เปรียบเทียบจาก merge base รวมการเปลี่ยนแปลงของทีมอื่น ตรวจ untracked ก่อนแก้ conflict ถ้าตรวจ remote ไม่ได้ให้ระบุ ห้ามถือว่า local ตรงกับ remote
- [ ] ระบุสัญญาที่เปลี่ยนและสัญญาเดิมที่ต้องรองรับ ตรวจ diff สุดท้ายว่าไม่ทับงานคนอื่น ไม่มีการเปลี่ยนสถาปัตยกรรมโดยไม่ได้รับอนุมัติ

## ข้อมูลและสิทธิ์

- [ ] ตรวจ legacy URL และ scoped URL ถึง handler จริง map, menu, role, module และการแยก permission อ่านกับเขียนครบ ตรวจ Origin/CSRF หรือ service identity ตามชนิด API
- [ ] ตรวจ session ผิดโรงงาน, URL, query/body, request ค้าง, cache, export และไฟล์แนบข้ามโรงงาน ไม่มี schema จาก client ไม่มี fallback ใช้ branding รายโรงงาน
- [ ] ระบุขอบเขต transaction, lock, stale version, retry, เลขเอกสารและ audit ที่เกี่ยวข้อง ตรวจว่า rollback ไม่ทิ้งยอดหรือ event ซ้ำ
- [ ] ตรวจ migration ID และชื่อเต็มกับ PR ระหว่างทำ ไม่แก้ไฟล์เผยแพร่หรือ checksum ย้อนหลัง แนบผล [Migration Rules](MIGRATION-RULES.md) และผลต่อ fresh template รวมกรณีไม่ต้องเปลี่ยนพร้อมเหตุผล

## หลักฐานและการปล่อย

- [ ] แนบคำสั่ง [Focused Tests](TESTING-RULES.md) และผลจริง แยก mock, ฐานชั่วคราว, Cloud, build และสิ่งที่ยังไม่ตรวจ ตรวจ diff รวมไฟล์ใหม่แล้ว
- [ ] ยืนยัน A ไม่เรียกบริการ B ที่ยังปิด และ B ไม่ใช้ข้อมูล Foliar ร่วมกัน ระบุผลต่อ Sales Hub, flags, migration, rollback และสิ่งที่ต้องให้ผู้ใช้ตัดสินใจ
- [ ] ตรวจ [สถานะและ gate](release-verification.md) ไม่เปิด flags, เปลี่ยน manifest approval หรือผ่อนเกณฑ์เพื่อ merge ไม่มีการให้สิทธิ์ deploy จาก PR นี้

## ข้อเสนอ Automated Guard และ CI • ยังไม่ติดตั้ง

**ข้อเสนอสำหรับทีม** รายการต่อไปนี้รอการตัดสินใจ ยังไม่มีการเพิ่ม workflow, hook หรือ required check ในรอบนี้ ไม่ใช้เป็นผล PASS

| ตรวจอะไร | วิธีที่เสนอ | จัดการผลบวกลวงและข้อยกเว้น |
| --- | --- | --- |
| schema, pool และ branding ตายตัว | ตรวจ AST และ SQL ที่เพิ่มใน diff ในโมดูลร่วม แจ้งไฟล์และบรรทัด | เปรียบเทียบกับ base ยกเว้นเฉพาะ adapter เดิม fixture และ migration ที่ตรวจไว้ ให้คนตรวจ SQL dynamic |
| API และเมนู | เทียบ path และ method ของผู้เรียกกับ dispatcher, module map, page, permission และ tests | แยก Dashboard, Hub orders, auth และ internal service ตาม [API Contract](API-CONTRACT.md) |
| Migration | เทียบเลขใหม่ใน namespace เดียวกันกับ target ที่อัปเดตและ PR ค้าง ตรวจการแก้ไฟล์เผยแพร่ | แยก up/down, template output และเลขซ้ำเดิมด้วยชื่อเต็ม ถ้าอ่าน PR อื่นไม่ได้ให้ระบุข้อจำกัด |
| Template | สร้างในสำเนาแยก เทียบ filename, LF, SHA-256, ลำดับ, catalog และสถานะอนุมัติ | ให้เหตุผลกรณีแก้เฉพาะฐานเดิม ห้ามให้ CI แก้ hash หรือเปิด manifest เอง |
| การแยกโรงงาน | เลือก test จากไฟล์ที่กระทบ ตรวจสอง UUID, user สิทธิ์ต่างกัน, stale retry และ flags ปิด | ใช้ fixture แยกเท่านั้น รายงาน skip และตรวจสาเหตุ ห้ามต่อ Production |
