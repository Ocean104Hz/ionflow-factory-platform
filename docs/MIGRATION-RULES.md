# กฎ Migration สำหรับสองทีม • รอตรวจทาน

ใช้ [กฎหลัก](../AGENTS.md) และ [Release Gate](release-verification.md) เป็นขอบเขตการอนุญาต ไม่มีคำสั่งในหน้านี้อนุมัติให้เขียนฐาน

## ก่อนเลือกหมายเลข

- **IMPLEMENTED** [migrations](../migrations/) สำหรับโมดูลธุรกิจ [platform](../migrations/platform/) สำหรับทะเบียนและ provisioning และ [factory-template](../migrations/factory-template/) สำหรับผลสร้าง มีลำดับแยกกัน [package.json](../package.json) มีสคริปต์ migration เฉพาะชุด ห้ามสันนิษฐานว่า npm run migration ใช้กับ migration ใหม่ทุกไฟล์
- **REQUIRED** ตรวจไฟล์ติดตามและ untracked, target branch ล่าสุดที่ตรวจสอบได้ และ PR ที่ยังไม่รวมในชุดเดียวกัน ระบุเลขและชื่อใน PR ตั้งแต่เริ่ม เปรียบเทียบอีกครั้งก่อน merge หากเลขชนให้ประสานเจ้าของทั้งสอง PR เปลี่ยนเฉพาะงานที่ยังไม่เผยแพร่และยืนยันว่าไม่เคย apply ตรวจคู่ up/down และการอ้างถึงใน scripts, docs, tests และ manifest
- **LEGACY EXCEPTION** ชื่อเก่าที่ใช้เลขร่วมกัน เช่น 0002_factory_settings และ 0002_foliar_fertilizer_stock มีอยู่จริง ให้ตรวจ history ด้วยชื่อเต็ม ห้ามเปลี่ยนเลขย้อนหลัง ห้ามถือว่าเลขร่วมเดิมอนุญาตให้เลขใหม่ชน การมีไฟล์ generated ชื่อเดียวกับต้นทางในอีก directory เป็นคนละกรณี
- **REQUIRED** หากไม่แน่ใจว่าเคยเผยแพร่หรือ apply ให้หยุดแก้ไฟล์นั้น ตรวจหลักฐาน และใช้ migration ถัดไปสำหรับการแก้ไปข้างหน้า ห้ามบังคับ reset หรือเปลี่ยน checksum เดิม ไม่ถือว่าโครงสร้างตรงเป็นหลักฐาน history

## ก่อนส่ง PR และก่อน Apply

| สถานะ | เวลา | หลักฐาน |
| --- | --- | --- |
| REQUIRED | ออกแบบ | เป้าหมายและ role, คุณสมบัติข้อมูลเดิม เช่น NULL/ซ้ำ, ขอบเขต lock และระยะรอ, วิธีป้องกันข้อมูลสูญหาย, ผลต่อ app รุ่นปัจจุบันและรุ่นใหม่ |
| REQUIRED | เปิด PR | ผล [Factory Template](FACTORY-TEMPLATE.md) ทุกครั้งที่เปลี่ยน schema ระบุทั้ง Foliar, โรงงานที่มีอยู่ และ fresh schema ตรวจสิทธิ์จริงรวม default ACL, membership และ column grants ไม่แก้ PUBLIC หรือขยายสิทธิ์ระบบอื่น |
| REQUIRED | ทดสอบ | ใช้ฐานชั่วคราวรุ่นเป้าหมายและ role ตามงาน ตรวจกรณีผิดเงื่อนไข การยกเลิกกลางทาง การทำซ้ำและ postflight วาง rollback หรือ forward-fix ที่ทดสอบแล้ว ไม่ต้องสร้าง down ที่ทำข้อมูลหาย |
| REQUIRED | ก่อนเขียนจริง | ต้องได้รับอนุญาตตรงเป้าหมาย ยืนยัน instance/database/schema/session role, history, checksum, ข้อมูล, การกู้คืน และหน้าต่างเปลี่ยนแปลง หากไม่ครบให้ BLOCKED เฉพาะงานนี้ |
| REQUIRED | หลัง Apply | ตรวจ object, grants, ข้อมูลและประวัติเทียบก่อนเปลี่ยน หากไม่แน่ใจผล COMMIT ห้ามยิงซ้ำ ตรวจแบบอ่านอย่างเดียวก่อน บันทึกผล Migration แยกจาก Deployment |

**LEGACY EXCEPTION** สำหรับ Release A ห้าม apply 0037–0041 ซ้ำ และห้ามใช้ down ที่ลบตารางเพื่อแก้ drift ดู [หลักฐาน 0042](release-verification.md) สำหรับ Release B ห้ามรัน platform 0001–0002 ซ้ำ
