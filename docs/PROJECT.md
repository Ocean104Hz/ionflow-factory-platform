# IonFlow Factory Platform

แพลตฟอร์มสำหรับบริหารหลายโรงงาน เป้าหมายคือให้ Super Admin ลงทะเบียนโรงงานผ่านเว็บได้โดยไม่ต้องคัดลอก schema หรือแก้โค้ดรายโรงงาน ระบบเดิมของ Foliar Fertilizer และ Sales Hub ต้องทำงานต่อได้

Repository [Ocean104Hz/ionflow-factory-platform](https://github.com/Ocean104Hz/ionflow-factory-platform) ใช้ Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, PostgreSQL และ Firebase ตรวจเวอร์ชันจาก [package.json](../package.json)

## ขอบเขต

- ทีมโรงงานใช้ระบบผลิต เอกสาร และคลังสินค้าตามสิทธิ์สมาชิกของตน
- Super Admin จัดการทะเบียนโรงงานส่วนกลาง การมีบัญชีโรงงานไม่ได้ให้สิทธิ์ดูแลแพลตฟอร์ม
- เกณฑ์สำเร็จคือโรงงานใหม่ทำงานได้ตั้งแต่เข้าสู่ระบบจนถึงจัดเก็บไฟล์และเชื่อม Sales Hub โดยไม่เข้าถึงข้อมูลของโรงงานอื่น

ดู [สถานะจริง](STATUS.md) และ [แผนงาน](ROADMAP.md) ส่วน [คู่มือที่รากโครงการ](../README.md) มีวิธีเริ่มระบบและตัวอย่าง UI เดิม
