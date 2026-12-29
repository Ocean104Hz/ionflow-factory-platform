# การยืนยันตัวตนและสิทธิ์

## ตรวจขอบเขตต่อคำขอ • รอตรวจทาน

- **IMPLEMENTED** [session.ts](../src/server/factory-runtime/session.ts) ใช้ sealFactorySession และ openFactorySession ผูก credential กับ UUID ตัวตรวจ isFactorySession แยกรูปแบบเท่านั้น การอนุญาตจริงผ่าน [withFactorySession](../src/server/factory-runtime/routing.ts) ที่ตรวจการเพิกถอน ตัวตน อีเมลยืนยัน สมาชิกและ active registry เทียบโรงงานกับเส้นทาง
- **REQUIRED** ตรวจ module ที่ server ไม่พึ่งเมนูหรือ role ที่ส่งมา หากเขียนต้องตรวจสิทธิ์สำหรับ action เพิ่มตาม [API Contract](API-CONTRACT.md) แยกผู้ดูแล Platform ผู้ดูแลโรงงาน และผู้เรียกภายในออกจากกัน เก็บเฉพาะข้อมูลจำเป็นใน audit ห้ามบันทึก cookie, token, secret หรือ connection string
- **IMPLEMENTED** [Storage](../src/server/factory-runtime/storage.ts) และ [file route](../app/api/factories/[factoryId]/files/[objectId]/route.ts) มีขอบเขตเฉพาะ route นี้ตรวจ Bearer กับ currentFactoryAdmin ห้ามนำ endpoint ผู้ดูแลมาใช้แทนการตรวจสิทธิ์เอกสารแนบของแต่ละโมดูล
- **REQUIRED** ยืนยัน factory, เจ้าของเอกสาร และสิทธิ์อ่าน/เขียนก่อนเปิดไฟล์ คำนวณตำแหน่งจากข้อมูล server และ UUID ไม่รับ bucket, prefix หรือ object path ที่ผู้ใช้เลือกเพื่อข้ามโรงงาน ห้าม shared cache หรือ URL ถาวรที่ข้ามการตรวจสิทธิ์ ดู [บริการโรงงาน](factory-services.md)
- **LEGACY EXCEPTION** [server-auth](../src/server/auth/server-auth.ts) อ่าน cookie เดิมเมื่อไม่มี business context แต่ปฏิเสธ scoped cookie ใน handler เดิมที่ไม่ได้รับ context ต้องไม่ unwrap แล้วส่งต่อเป็น session ของ Foliar
- **REQUIRED** ทดสอบสลับโรงงานต่างแท็บ สมาชิกถูกระงับ ผู้ใช้อ่านอย่างเดียว เขียนโดยขาด CSRF และเรียกไฟล์ต่างโรงงานตาม [Testing Rules](TESTING-RULES.md) ปฏิเสธโดยไม่มีผลเขียน ไม่คืนข้อมูลของอีก tenant

| ขอบเขต | จุดตรวจ |
| --- | --- |
| โรงงาน | ยืนยันอีเมลและตรวจสมาชิกของโรงงานเป้าหมาย ดู [คู่มือ Identity](identity-access.md) |
| Super Admin | ตรวจ Firebase UID กับรายการที่ยัง active ใน `platform_admin.platform_admins` ทุกคำขอที่ต้องใช้สิทธิ์ |
| เว็บ | ใช้บัญชี runtime สำหรับทะเบียน ห้ามใช้บัญชี bootstrap หรือบัญชีงาน |
| งานเบื้องหลัง | แยก login ของ worker และ provisioner ดู [สิทธิ์ของแต่ละบัญชี](provisioning-identities.md) |

[Firebase Admin](../src/server/auth/firebase-admin.ts) ตรวจการเพิกถอน token และ session cookie หากตรวจสิทธิ์ไม่ได้ให้ปฏิเสธคำขอ ห้ามใช้ role หรืออีเมลที่เบราว์เซอร์ส่งมาเป็นหลักฐานเพียงอย่างเดียว

ใช้ [กลไกตรวจ Origin และ CSRF](../src/server/auth/auth-http.ts) ร่วมกับ `/api/auth/csrf` รักษาตัวเลือก cookie ที่ปลอดภัย ดู [ข้อจำกัด session ร่วม](STATUS.md)

เก็บเฉพาะการอ้างอิง secret ในทะเบียน ห้ามบันทึกค่าจริงลง Git, client bundle หรือ log ตรวจ [กฎโครงการ](../AGENTS.md) ก่อนเปลี่ยนสิทธิ์
