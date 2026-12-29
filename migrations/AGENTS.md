# Migration SQL • รอตรวจทาน

ใช้ร่วมกับ [กฎหลัก](../AGENTS.md) และเลือกโมดูลที่แก้จาก [สารบัญ](../docs/CODING-STANDARDS.md) ขอบเขตนี้ครอบคลุมไฟล์ใต้ directory นี้

- **REQUIRED** อ่าน [Migration Rules](../docs/MIGRATION-RULES.md) ก่อนเลือกเลข ตรวจ pending PR, ไฟล์ทั้งสองฝั่งและ history แยกทะเบียน platform ออกจาก schema ธุรกิจ ห้ามใช้เลขใหม่ชนหรือแก้ไฟล์ที่เผยแพร่
- **REQUIRED** บันทึกผลต่อฐานเดิมและฐานใหม่ตาม [Factory Template](../docs/FACTORY-TEMPLATE.md) ทุกครั้ง ห้ามเปิด executable หรือแก้ checksum เพื่อยอมรับ drift เอกสารนี้ไม่ให้อำนาจ apply
- **LEGACY EXCEPTION** 0042 ซ่อมฐานเดิมที่มีตารางแล้ว 0041 สร้างตารางสำหรับฐานใหม่ ห้ามรันทั้งคู่เป็นลำดับกับฐานเดียวโดยอัตโนมัติ
