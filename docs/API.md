# API ทะเบียนโรงงานและเส้นทางเข้าสู่ระบบ

## การเข้าสู่ระบบ

| โหมด | หน้าเข้าสู่ระบบ | API | หน้าปลายทาง |
| --- | --- | --- | --- |
| factory (ค่าเริ่มต้น) | `/login` | `/api/auth/login` | `/dashboard` |
| platform | `/admin/login` | `/api/platform-admin/auth/login` | `/admin/factories` |

## `/api/platform-admin/factories`

ทั้งสองเมธอดตรวจสิทธิ์ผู้ดูแลแพลตฟอร์มและใช้ `Cache-Control: no-store` ดู [Route Handler](../app/api/platform-admin/factories/route.ts)

| คำขอ | ผลสำเร็จ |
| --- | --- |
| GET | 200 พร้อม `{ ok: true, factories }` |
| POST | 201 พร้อม `{ ok: true, factory, jobId }` ยืนยันการลงทะเบียนและรับงานเข้าคิวเท่านั้น |

POST ต้องผ่านการตรวจ Origin และ CSRF ใช้ `Content-Type: application/json` ส่ง object ตาม [กฎข้อมูลโรงงาน](BUSINESS_RULES.md) ตัวอย่างรูปแบบข้อมูลสมมติ

```json
{"code":"EX-01","name":"โรงงานตัวอย่าง"}
```

ข้อผิดพลาดของทะเบียนส่ง `ok: false` และ `error` อาจมี `message` และ `field` เพิ่มเติม

| HTTP | ความหมาย |
| --- | --- |
| 400 | ข้อมูลไม่ผ่านการตรวจ |
| 403 | คำขอหรือสิทธิ์ไม่ผ่านการตรวจ |
| 409 | รหัสโรงงานซ้ำ |
| 415 | ชนิดข้อมูลไม่ใช่ JSON |
| 503 | บริการไม่พร้อม ให้ตรวจสถานะก่อนส่งซ้ำ |

ข้อผิดพลาดการยืนยันตัวตนอาจใช้รหัสตาม [ชั้นตรวจสิทธิ์](../src/server/platform-admin/authorization.ts) ดู [ข้อกำหนดความปลอดภัย](SECURITY.md)
