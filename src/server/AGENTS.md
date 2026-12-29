# Server • รอตรวจทาน

ใช้ร่วมกับ [กฎหลัก](../../AGENTS.md) และเลือกโมดูลที่แก้จาก [สารบัญ](../../docs/CODING-STANDARDS.md) ขอบเขตนี้ครอบคลุมไฟล์ใต้ directory นี้

- **REQUIRED** ตรวจสายจาก [session และ membership](../../docs/SECURITY.md) ถึงผู้เรียก repository [ฐานข้อมูล](../../docs/DATABASE.md) อธิบายว่าเมื่อใดรับ client จากผู้เรียก เมื่อใดใช้ pool ของ request ห้ามถือ context หรือ client ไว้หลังจบงาน
- **REQUIRED** ผูกสิทธิ์กับงานที่ทำจริง ตรวจ module, role และเวอร์ชันก่อนเขียน ห้ามเปิด transaction ใหม่ระหว่าง consume เลข ย้าย stock และเขียนเอกสารที่ต้องสำเร็จพร้อมกัน ตรวจ [เลขเอกสาร](../../docs/DOCUMENT-NUMBER.md) และ [Stock](../../docs/STOCK.md)
- **LEGACY EXCEPTION** SQL ที่ผ่านตัวแปลงใน [business.ts](factory-runtime/business.ts) มีไว้รับของเดิม ห้ามขยายการแทนข้อความเพื่อหลบข้อจำกัด หรือให้ web ถือสิทธิ์ [provisioner](../../docs/provisioning-identities.md)
