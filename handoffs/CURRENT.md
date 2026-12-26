# ส่งต่องานสร้างโรงงาน

26 ธันวาคม 2026 งานยังไม่ได้ commit ใน `ionflow-factory-platform` สาขา `refactor/factory-clone-readiness` และ `ionflow-sales-hub` สาขา `main`

- `feat(platform): isolate factory files and provision approved Sales Hub connections`
- `feat(hub): bind factory dispatch and callbacks to scoped service identities`

อ่าน [บริการรายโรงงาน](../docs/factory-services.md), [สิทธิ์ผู้ดูแล](../docs/factory-runtime-access.md) และ [สถานะระบบจริง](../docs/STATUS.md) ก่อนเริ่ม

## งานถัดไป

1. วางเส้นทางเข้าโรงงานจาก Firebase session และสมาชิกที่ยืนยันแล้ว เชื่อมหน้าและ API ธุรกิจทีละโมดูล ใช้ registry และตรวจ ACTIVE ทุกครั้ง ปฏิเสธการเลือกโรงงานอื่นและคงเส้นทาง Foliar เดิม
2. ตรวจการออก secret, สิทธิ์ GCS และสองบัญชี OIDC ต่อโรงงาน ทดสอบการอนุมัติใน Hub และ retry ของ outbox ทั้งสองฝั่งบนสภาพแวดล้อมแยก
3. ตรวจสัญญาไฟล์แนบ ใบส่งของ ใบแจ้งหนี้ และ event อื่นที่ยังไม่รองรับในโรงงานใหม่ ติดตามข้อจำกัด sidebar และการตรวจ 0003–0006 ตาม [แผนงาน](../docs/ROADMAP.md)

คง flag ของบริการและ Worker ปิดทั้งสอง repository และไม่อนุมัติ manifest จนผ่านเกณฑ์การเปิดใช้งาน
