# Business UI • รอตรวจทาน

ใช้ร่วมกับ [กฎหลัก](../../AGENTS.md) และเลือกโมดูลที่แก้จาก [สารบัญ](../../docs/CODING-STANDARDS.md) ขอบเขตนี้ครอบคลุมไฟล์ใต้ directory นี้

- **REQUIRED** ไล่ component → hook/provider → API ตาม [สัญญา](../../docs/API-CONTRACT.md) รักษา factory prefix เมื่อเปลี่ยนหน้า พิมพ์ ดาวน์โหลดหรืออัปโหลด ใช้ [branding-provider](../components/factory/branding-provider.tsx) และ [Design System](../../docs/DESIGN_SYSTEM.md) สำหรับชื่อ สี และหัวกระดาษ
- **REQUIRED** แยก state ตามโรงงาน ยกเลิกหรือเพิกเฉยผลเก่าหลังเปลี่ยนโรงงาน ห้ามล้าง draft และ reservation ที่ยังใช้ได้เมื่อบันทึกล้มเหลว การซ่อนปุ่มไม่แทน server RBAC
- **LEGACY EXCEPTION** Dashboard และคำสั่งจาก Hub มี endpoint ตรวจ UUID ของตัวเอง ดู [Dashboard](../../docs/DASHBOARD.md) และ [Sales Hub](../../docs/SALES-HUB.md) ก่อนเปลี่ยน fetch
