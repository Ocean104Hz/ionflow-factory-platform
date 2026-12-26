# การเตรียมเผยแพร่

การเผยแพร่แอปอยู่ในความดูแลของผู้ใช้ ตรวจ [สถานะ](STATUS.md) ก่อนวางแผน เอกสารนี้ไม่ได้อนุมัติให้ deploy

## เว็บ

[Dockerfile](../Dockerfile) สร้าง Next.js standalone คัดลอก static และ public เข้า runtime Node.js 24 แล้วรัน `node server.js` ด้วยผู้ใช้ `node` ที่พอร์ตเริ่มต้น 8080 ตรวจการเลือก proxy กับ Cloud SQL socket ตาม [เป้าหมายฐานข้อมูล](DATABASE.md) แยกจากการทดสอบในเครื่อง

## Cloud Run Job ที่เสนอ

| รายการ | ค่าที่เสนอ ยังไม่ได้ยืนยันใช้งาน |
| --- | --- |
| ชื่อ | `ionflow-factory-provisioner` |
| Project / region | `ionflow-foliar-fertilizer` / `asia-southeast3` |
| ทรัพยากร | 1 task, 1 CPU, 512 MiB |
| เวลาและการลองใหม่ | 10 นาที, retries 0 ต้องตรวจเทียบกับ lease และการกู้คืนงาน |

เตรียม artifact ของงานให้มี migration ครบ ใช้บัญชีและ secret แยกจากเว็บ จำกัดผู้เรียกงาน ตรวจ log และการปิด connection เมื่อจบงาน

## ก่อนเปิด worker

1. ตรวจสิทธิ์ เป้าหมาย migration ประวัติการเปลี่ยนแปลง และความพร้อมกู้คืนตาม [กฎโครงการ](../AGENTS.md)
2. ตรวจคิว สิทธิ์หลัง migration และการกู้คืนเมื่อ worker หมดเวลา ตาม [คู่มือกู้คืนงาน](provisioning-job-recovery.md)
3. ตรวจผล [การทดสอบ](TESTING.md) และการอนุมัติเทมเพลตตาม [แผนงาน](ROADMAP.md) หากหลักฐานยังไม่ครบให้คงการปิด provisioning
