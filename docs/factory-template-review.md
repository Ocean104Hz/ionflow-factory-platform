# ตรวจแม่แบบโรงงานใหม่ 2026-12-26

**ยังไม่อนุมัติให้เปิด Worker** ชุดนี้ผ่านการสร้าง schema ว่างบน PostgreSQL 18.6 ในเครื่อง
เท่านั้น ไม่มีการเชื่อมต่อ Cloud SQL หรือใช้ข้อมูลโรงงานจริง

## ปัญหาที่พบและแก้แล้ว

- ก่อนแก้ SHA-256 ตรงเพียง 28/38 บน Windows อีก 10 รายการตรงเมื่อใช้ LF
  ส่วนไฟล์ที่เหลือบันทึก hash แบบ CRLF ไว้ใน manifest จึงกำหนด LF ตอนสร้างและ checkout
  แล้วคำนวณ hash ใหม่ ตัวรันตรวจไบต์จริงโดยไม่แปลงก่อนตรวจ
- หลังปรับเฉพาะรูปแบบบรรทัดเพื่อทดสอบ SQL เดิม พบว่า PostgreSQL หยุดที่
  `0023_material_issues_document_numbers.up.sql:10` เพราะ `0007_material_issues.up.sql:33,97,148`
  สร้างชื่อตารางไม่ตรงกับ `src/server/material-issues/material-issue-database.ts:171-185`
  และไม่มี grant จึงแก้ชื่อ ตารางอ้างอิง และสิทธิ์เฉพาะแม่แบบใหม่ตามคำสั่งใน
  `src/server/material-issues/material-issue-repository.ts` โดยให้แก้ไขหัวเอกสาร
  ลบรายการย่อยเพื่อแทนที่ และอ่านหรือเพิ่มประวัติได้
- เอาชื่อ Foliar Fertilizer ออกจากหัวข้อเมนู 3 รายการที่ 0001 บรรทัด 85–87 คง key และ URL
  ที่ลงท้ายด้วย `_ff` ตามสัญญาปัจจุบัน ไม่เปลี่ยนไฟล์ต้นฉบับใน `migrations/`
- `migration-runner.ts` ตรวจ SHA-256 ของ JSON ที่เรียงคู่ [ชื่อไฟล์เต็ม, SHA-256 ของไฟล์]
  ตามลำดับการรันกับรายการที่เชื่อถือได้ในโค้ด รายการดังกล่าวยังว่างอยู่
  ค่า `05c18042938f67600cc649eaf64093f4ebef20a0b4ece2ac848542115e256fdd`
  ในเทสต์ใช้ระบุชุดที่ทดสอบเท่านั้น การเปลี่ยน manifest อย่างเดียวเปิดใช้งานไม่ได้

## ลำดับที่ทดสอบตาม manifest

ชื่อด้านล่างตัดท้าย `.up.sql` ออก ใช้ชื่อเต็มเป็นคีย์ใน history เพราะ 0002 และ 0006–0009 มีเลขซ้ำ

| ลำดับ | ไฟล์ | ตารางใหม่ | สิ่งที่ตรวจ |
|---:|---|---:|---|
|1|0001_foliar_fertilizer_access|5|สร้างบทบาทและเมนู ไม่สร้างบัญชีผู้ใช้ ให้สิทธิ์แก้สมาชิกผ่านแอป|
|2|0002_factory_settings|4|ประวัติจัดซื้ออ้าง app_users จาก 0001|
|3|0002_foliar_fertilizer_stock|6|แยกสิทธิ์ sequence และอ่านรหัสวัตถุดิบ|
|4|0003_factory_production_v1|2|อ้าง 0001 ปิดสองเมนู V2|
|5|0004_factory_organic|1|อ้าง app_users|
|6|0005_factory_packaging|3|ลบได้เฉพาะแถวเชื่อมรายงานในกลุ่มนี้|
|7|0006_factory_sales_hub|4|ตาราง Hub และ outbox ยังไม่กำหนดตัวตนโรงงาน|
|8|0006_production_quality|6|มีการตรวจสิทธิ์ท้ายไฟล์|
|9|0007_factory_sales_documents|2|อ้าง hub_products และ hub_orders|
|10|0007_material_issues|3|แก้ชื่อและ grant ให้ตรง 0023 และ repository|
|11|0008_factory_delivery_evidence|1|อ้าง hub_documents มี UPDATE invoice เดิมและ grant เฉพาะ status|
|12|0008_qc_raw_material|3|แยกสิทธิ์หัวเอกสาร รายการ และประวัติ|
|13|0009_factory_qc|2|กำหนดรายการชนิดเอกสารที่ 0015 ตรวจ|
|14|0009_fertilizer_powder_mixing|4|ตรวจ 3 ตารางของ 0008 QC|
|15|0010_factory_warehouse_documents|2|เป็นฐานให้ 0026, 0027, 0032, 0033|
|16|0011_qc_receiving_sheet|4|trigger สองตัวใช้ทะเบียนเลขร่วมกับ 0008 QC|
|17|0012_production_order_doc_no|2|อ้าง production_v1_documents และ app_users|
|18|0013_finished_goods_order_access|0|ลงทะเบียนเมนูสำหรับ factory_admin ก่อน 0029|
|19|0014_sample_submission_log_attachments|1|อ้าง qc_documents เก็บเฉพาะข้อมูลอ้างอิงไฟล์|
|20|0015_material_receiving_inspection|0|ล็อกตาราง ตรวจนิยามเดิมก่อนแทนที่ CHECK จาก 0009|
|21|0016_document_numbers|3|ตารางตั้งค่า ตัวนับ และจองเลข อ้าง 0001|
|22|0017_document_number_formats|0|เพิ่มรูปแบบปีและจำนวนหลักต่อจาก 0016|
|23|0018_document_number_warehouse|0|เพิ่มการใช้รหัสคลัง|
|24|0019_purchasing_document_numbers|0|เพิ่ม PR และ PO หลัง 0017–0018|
|25|0020_qc_raw_material_document_numbers|0|ตรวจเมนู QC และเพิ่มการตั้งค่า|
|26|0021_sample_and_weight_document_numbers|0|ตรวจ 0020 และเมนูที่เปิดใช้|
|27|0022_wip_document_numbers|0|อ้าง organic_documents และ 0021|
|28|0023_material_issues_document_numbers|0|ตรวจ m_material_issues และ 0022|
|29|0024_production_report_document_numbers|0|ตรวจ 0023 และอ่าน production_v1_documents|
|30|0025_sample_and_organic_qc_document_numbers|0|ตรวจ 0024 และเลขซ้ำใน qc_documents|
|31|0026_prd_inb_production_receipt_document_numbers|0|อ้าง 0012, 0024, 0025 และใบรับ|
|32|0027_material_requisition_document_numbers|0|ตรวจเลขซ้ำและสร้างดัชนี warehouse_requisitions|
|33|0028_remaining_production_document_numbers|0|ตรวจ 0027 และข้อมูลผสม ผลิต บรรจุ|
|34|0029_finished_goods_orders|1|ตรวจเมนูและการตั้งค่า 8 รายการก่อนเปิดเลข FG|
|35|0030_stock_products_bio_access|0|ตรวจ 0029 เพิ่มเมนูเฉพาะ factory_admin|
|36|0031_finished_goods_orders_manage|0|เพิ่ม UPDATE และ DELETE บน finished_goods_orders|
|37|0032_warehouse_receipts_soft_delete|0|เพิ่ม deleted_at และดัชนีบนตาราง 0010|
|38|0033_warehouse_receipt_images|1|อ้าง warehouse_receipts เก็บ bucket และ path|

## ขอบเขตความปลอดภัย

- ไม่พบการอ้าง schema จริงข้ามโรงงานหรือการเปลี่ยน role ใน SQL ชุดนี้
  20 ไฟล์ตรวจฐานชื่อ `production` และ current_user อีก 18 ไฟล์พึ่ง gateway
  ต้องตรวจ instance, session, owner และตั้ง SET LOCAL ROLE กับ search_path ทุกครั้ง
  ตัวตัด BEGIN/COMMIT เป็น regex จึงใช้ยืนยันความปลอดภัยของ SQL ชุดอื่นไม่ได้
- 0011 บรรทัด 60–85 มี SECURITY DEFINER หนึ่งฟังก์ชัน ใช้ pg_catalog
  ตรวจ schema และชื่อตาราง ระบุ schema ของทะเบียนเลข และถอน EXECUTE จาก PUBLIC กับแอป
  ทดสอบแล้วว่าแอปเรียกตรงไม่ได้และเลขซ้ำในโรงงานเดียวกันถูกปฏิเสธ
- 0012 และ 0016–0029 ใช้ advisory lock ที่ไม่มี factory ID จึงอาจรอข้ามโรงงาน
  และ SET LOCAL timeout อยู่จนจบ transaction รวม ควรทดสอบพร้อมกันก่อนเปิดหลายงาน
- ตรวจผลบน schema ว่างเท่านั้น ห้ามใช้ชุดนี้ทับโรงงานเดิม ยังไม่ได้ทดสอบข้อมูลเก่า
  หรือยืนยันสิทธิ์ PUBLIC, default privileges และ role membership บนระบบจริง
  ต้องตรวจสิทธิ์ลบใน 0031 และสิทธิ์จัดการสมาชิกใน 0001 กับนโยบายแอปก่อนอนุมัติ

## ผลและวิธีทดสอบซ้ำ

```powershell
node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/factory-template.unit.test.mjs
$env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'
node --conditions=react-server --experimental-strip-types --test scripts/factory-template.postgres.test.mjs
```

PASS 3 unit tests และ 1 integration test บนคลัสเตอร์ชั่วคราวที่สร้างใหม่และปิดหลังทดสอบ
ใช้ฐานชื่อ production ภายในคลัสเตอร์ชั่วคราวเพื่อคงเงื่อนไขเดิมใน SQL
ตรวจ rollback หลังเกิดข้อผิดพลาด สร้างสอง schema แยก owner/app ได้ 60 ตารางงานและ
1 ตาราง history ต่อโรงงาน รันซ้ำโดยข้าม 38 รายการ ตรวจ checksum ที่ผิด สิทธิ์อ่าน
เจ้าของตาราง สิทธิ์งานเบิกวัสดุ การป้องกัน history และตัวอย่างการปฏิเสธข้าม schema สองทิศทาง

เทสต์สร้าง role/schema ล่วงหน้าและใช้ SET ROLE จึงยังไม่ครอบคลุมการล็อกอินของ Worker
การยืนยันทุกคอลัมน์และ constraint การกู้คืนหลังขาดการเชื่อมต่อตอน COMMIT หรือการแยก tenant ทั้งระบบ
ต้องจัดการส่วนเหล่านี้ใน gateway ก่อนพิจารณา 0003 และยังต้องทดสอบ runtime, Storage และ Sales Hub
