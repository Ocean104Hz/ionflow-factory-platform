# ส่งต่องานสร้างโรงงาน

จุดเริ่มงานตามบันทึกวันที่ 26 ธันวาคม 2026 บนสาขา `refactor/factory-clone-readiness`


งานล่าสุดในเครื่องยังไม่ได้ commit

fix(platform): integrate factory executor with recoverable provisioning jobs

## งานถัดไป

1. ตรวจขั้นตอนใน [provisioning-worker.ts](../src/server/platform-admin/provisioning/provisioning-worker.ts) และคงการเรียก database executor เพียงครั้งเดียวสำหรับฐานข้อมูลใหม่
2. เชื่อมสิทธิ์ฐานข้อมูลของแอปและสมาชิกผู้ดูแลโรงงานกับ Firebase UID ใช้เฉพาะการอ้างอิง secret ในทะเบียน
3. ทดสอบว่าการลองซ้ำไม่สร้างสมาชิกซ้ำ งานที่หมดสิทธิ์ดำเนินการต่อไม่ได้ และผู้ดูแลเข้าถึงได้เฉพาะโรงงานที่ได้รับสิทธิ์
4. ตรวจว่าถ้าอ่าน secret ไม่ได้หรือยืนยัน Firebase UID ไม่ผ่าน งานจะไม่ถูกทำเครื่องหมายว่าสำเร็จ

ดู [แผนผังโมดูล](../docs/ARCHITECTURE.md) และ [การกู้คืนงาน](../docs/provisioning-job-recovery.md) เมื่อผ่านเกณฑ์แล้วให้ปรับ [สถานะ](../docs/STATUS.md) และเลือกงานต่อจาก [แผนงาน](../docs/ROADMAP.md)
