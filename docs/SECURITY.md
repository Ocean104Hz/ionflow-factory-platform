# การยืนยันตัวตนและสิทธิ์

| ขอบเขต | จุดตรวจ |
| --- | --- |
| โรงงาน | ยืนยันอีเมลและตรวจสมาชิกของโรงงานเป้าหมาย ดู [คู่มือ Identity](identity-access.md) |
| Super Admin | ตรวจ Firebase UID กับรายการที่ยัง active ใน `platform_admin.platform_admins` ทุกคำขอที่ต้องใช้สิทธิ์ |
| เว็บ | ใช้บัญชี runtime สำหรับทะเบียน ห้ามใช้บัญชี bootstrap หรือบัญชีงาน |
| งานเบื้องหลัง | แยก login ของ worker และ provisioner ดู [สิทธิ์ของแต่ละบัญชี](provisioning-identities.md) |

[Firebase Admin](../src/server/auth/firebase-admin.ts) ตรวจการเพิกถอน token และ session cookie หากตรวจสิทธิ์ไม่ได้ให้ปฏิเสธคำขอ ห้ามใช้ role หรืออีเมลที่เบราว์เซอร์ส่งมาเป็นหลักฐานเพียงอย่างเดียว

ใช้ [กลไกตรวจ Origin และ CSRF](../src/server/auth/auth-http.ts) ร่วมกับ `/api/auth/csrf` รักษาตัวเลือก cookie ที่ปลอดภัย ดู [ข้อจำกัด session ร่วม](STATUS.md)

เก็บเฉพาะการอ้างอิง secret ในทะเบียน ห้ามบันทึกค่าจริงลง Git, client bundle หรือ log ตรวจ [กฎโครงการ](../AGENTS.md) ก่อนเปลี่ยนสิทธิ์
