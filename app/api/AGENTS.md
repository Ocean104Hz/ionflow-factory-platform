# Route handlers • รอตรวจทาน

ใช้ร่วมกับ [กฎหลัก](../../AGENTS.md) และเลือกโมดูลที่แก้จาก [สารบัญ](../../docs/CODING-STANDARDS.md) ขอบเขตนี้ครอบคลุมไฟล์ใต้ directory นี้

- **REQUIRED** แยกประเภท endpoint ตาม [API Contract](../../docs/API-CONTRACT.md) ก่อนแก้ ตรวจ method, body limit, Origin, CSRF สำหรับคำขอเขียนผ่าน browser และสิทธิ์ใน handler ด้วย เพราะมีทั้ง URL ตรงและ dispatcher ห้ามใช้ header จาก client เพื่อเลือก schema
- **REQUIRED** ถ้าแชร์ handler ให้ตรวจ [dispatcher](factories/[factoryId]/modules/[...path]/route.ts) และ callers พร้อมกัน ห้าม import ตามข้อความจาก URL ห้ามส่งข้อมูลส่วนตัวใน cache ที่ใช้ร่วม ห้ามแก้ปัญหาสิทธิ์ด้วยการเปิด endpoint ตรง
- **REQUIRED** บริการภายในตรวจตัวตนตาม [Sales Hub](../../docs/SALES-HUB.md) อย่านำ session ของ browser มาแทน service identity
