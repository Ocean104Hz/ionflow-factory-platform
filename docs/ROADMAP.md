# Final Roadmap ของ IonFlow Factory Platform และ Sales Hub

แผนหลักมี 5 Parts ตามลำดับ เป้าหมายคือให้ Super Admin สร้างโรงงานผ่านเว็บโดยใช้ codebase เดียว ระบบจัดเตรียม schema สิทธิ์และ Storage อัตโนมัติ แล้วเชื่อม Hub ภายหลังได้ โดยรักษา Foliar และ Sales Hub เดิม ดู [สถานะตามหลักฐาน](STATUS.md) และ [จุดทำงานต่อ](../handoffs/CURRENT.md)

คง `FACTORY_PROVISIONING_ENABLED=false` และ `FACTORY_SERVICES_ENABLED=false` จนได้รับอนุมัติ ใช้ runner และ dependencies เดิม ตรวจเฉพาะส่วนที่เปลี่ยน ห้ามลดเกณฑ์ทดสอบหรือข้าม CI ทำงานที่ปลอดภัยต่อเมื่อส่วนอื่นติดขัด ผู้ใช้ดูแล deployment และการเปลี่ยน traffic การผ่านด้วยบริการจำลองไม่อนุมัติการเปิดระบบจริง

## ประวัติงานก่อนแผนนี้

- เก็บ [ประวัติ Phase 1 ของ UI](../CHANGELOG.md) แยกจากพฤติกรรมปัจจุบัน
- สร้างทะเบียนและ Super Admin เตรียม [SQL Template](factory-template-review.md), [ธุรกรรมและ recovery](factory-database-recovery.md), [บัญชี NOLOGIN](provisioning-identities.md) และ [Worker](provisioning-job-recovery.md) แล้ว ดูสถานะการใช้ migration จริงแยกใน STATUS
- มี [สิทธิ์ runtime และผู้ดูแล](factory-runtime-access.md), [Storage และ Hub](factory-services.md), [Login และ Dashboard](factory-runtime-routing.md) และ [คำสั่งผลิต](factory-order-status.md) พร้อมผลทดสอบในเครื่อง รักษางานเหล่านี้และแก้เฉพาะช่องว่างที่ยืนยันได้

## Part 1 — Outbox Retry & Recovery

**สถานะ** ทำเสร็จและ[ตรวจในเครื่อง](outbox-recovery.md) แล้ว เครื่องหมายผ่านด้านล่างจำกัดเฉพาะ PostgreSQL ชั่วคราวและบริการจำลอง เตรียมแม่แบบตั้งรอบใน Part 3 แล้ว รอตรวจของจริงใน Parts 4–5

**ขอบเขตและสิ่งที่ต้องมี** ใช้ hub_events ของแต่ละโรงงาน การยืนยัน ACTIVE บัญชี OIDC แยกทิศทางและสัญญา Hub เดิม จัดรอบส่งอิสระจาก dispatch กำหนด backoff, lease และการกันผลลัพธ์เก่า แยกข้อผิดพลาดชั่วคราวและถาวร ตรวจคิวและเก็บ audit ให้ผู้มีสิทธิ์ขอส่ง FAILED ซ้ำได้

**เกณฑ์รับงาน** ทดสอบ outbox, idempotency, concurrency, recovery, ลำดับ และการแยกโรงงาน

- [x] เครือข่ายล่มแล้ว Event ยังอยู่ และกลับมาส่งต่อได้โดยไม่ต้องมีคำสั่งใหม่
- [x] Worker หยุดกลางทางแล้วรับช่วงได้ คำตอบจาก lease เก่าเปลี่ยนผลใหม่ไม่ได้
- [x] ใช้ Event ID และ Idempotency Key เดิม การส่งซ้ำไม่มีผลซ้ำ และ Event เก่าไม่ทับสถานะใหม่
- [x] ห้ามส่งหรือขอ retry ข้ามโรงงาน ผู้ไม่มีสิทธิ์สั่ง retry ไม่ได้ ตรวจผู้กระทำและสถานะย้อนหลังได้
- [ ] ตรวจเส้นทางเดิมของ Foliar และความเข้ากันได้กับ Hub จริงก่อนเปิดใช้

## Part 2 — Complete Multi-tenant Runtime

**สถานะ** ทำส่วน runtime และ [ตรวจในเครื่อง](multi-tenant-runtime.md) แล้ว 27 ธันวาคม 2026 ส่งต่อ Part 3 สำหรับงานด้าน Cloud ยังไม่ผ่านการรับรองกับระบบจริง

**ขอบเขตและสิ่งที่ต้องมี** อ้างอิงทะเบียนและ session ที่ยืนยันแล้วกับสัญญา Part 1 ทำ inventory จาก route, sidebar, API, SQL, storage, import/export และ integration จริง ระบุสถานะรายโมดูลและเหตุผลของ hardcode ที่ต้องคงไว้ ตรวจ `config/factory-targets.json`, database config และ verifier, access repository, material issue pool, migration scripts และ Hub mapping ห้ามแทนข้อความทั้ง repository โดยไม่ตรวจบริบท

- ตรวจ Login, การเลือกโรงงาน, session, membership, Dashboard, sidebar, role และ module รวมถึง management API เปิดและปิดโรงงาน ตรวจ ACTIVE ทุกหน้า API session และ job โดยไม่ลบข้อมูล ตรวจสิทธิ์ Super Admin, Origin และ CSRF แยกจากสิทธิ์โรงงาน
- ย้ายเฉพาะส่วนขาดใน Master Data, BOM และสูตร วัตถุดิบ วัสดุ บรรจุภัณฑ์ คลังและ Stock Movement คำสั่งผลิต การผลิต QC ใบเบิก ใบรับ ใบส่งสินค้า ใบแจ้งหนี้ รูปภาพและไฟล์แนบ การนำเข้าและส่งออก และ Hub ตามสัญญาของแต่ละโมดูลเดิม
- ใช้ UUID จากบริบทฝั่ง server ตรวจสมาชิกและสิทธิ์ก่อนเข้าถึงทุกครั้ง ใช้ schema, role และ secret reference จากทะเบียน แยก pool และ cache ห้ามไคลเอนต์เลือก schema ห้าม fallback ไป Foliar แยก legacy route ชัดเจน รักษาธุรกรรมและยอด stock

**เกณฑ์รับงาน** ตรวจ context, auth, RBAC, routing, cache, storage และโมดูลที่แก้

- [x] มี inventory ครบและเหตุผลสำหรับ legacy references ที่คงไว้
- [x] ตรวจสิทธิ์โรงงาน เมนู การถอนสมาชิกและ cookie ของ Super Admin ด้วย PostgreSQL ชั่วคราวและคำขอจำลองจากแท็บที่ถือ UUID ต่างกัน
- [ ] ตรวจหลายแท็บบนเบราว์เซอร์จริงกับ Firebase
- [ ] โมดูลเดิมที่เปิดใช้งานอ่านเขียนถูก schema ไม่รั่วผ่าน URL, API, cache, stock, เอกสารหรือไฟล์แนบ
- [ ] เพิ่มโรงงานโดยไม่แก้ซอร์ส และ Foliar เดิมยังทำงานได้

## Part 3 — Cloud Automation & Provisioning

**สถานะ** [พัฒนาและตรวจในเครื่องแล้ว](cloud-automation.md) 27 ธันวาคม 2026 ผ่าน PostgreSQL ชั่วคราวและ Cloud จำลอง ส่งต่อ Part 4 ยังไม่อนุมัติการใช้งานจริง

**ขอบเขตและสิ่งที่ต้องมี** ใช้ registry, Worker และบริการที่ตรวจแล้ว จัดทำแผน IAM และรายการตั้งค่าครั้งแรกก่อนสร้างทรัพยากรจริง แยกตัวตนเว็บ runtime และ provisioning ห้ามให้เว็บเข้าถึง bootstrap หรือ provisioner ห้ามใช้ Owner/Editor เพื่อแก้ปัญหา หลีกเลี่ยงกุญแจถาวร ห้ามเก็บค่าลับใน Git, registry และ log

- ออก runtime credential, Secret Manager และ reference อัตโนมัติ เลิกตรึง `versions/1` เตรียม version, rotation และกู้คืนเมื่อสำเร็จบางส่วน ทดสอบการลองซ้ำโดยไม่สร้างทรัพยากรซ้ำ
- ใช้ private bucket และ UUID prefix ตรวจ IAM ขั้นต่ำ บัญชีรายโรงงานแยกทิศทางและ OIDC audience [อนุมัติ Hub ก่อน CONNECTED](factory-services.md) แยกจาก ACTIVE
- เตรียม [Cloud Run Job](DEPLOYMENT.md) และรอบ outbox ตรวจ timeout, heartbeat, lease 12 นาทีและเพดาน 3 ครั้งของ provisioning กับเวลาตอบกลับของบริการ

**เกณฑ์รับงาน** เครื่องหมายผ่านจำกัดที่โค้ดและการทดสอบในเครื่อง ส่วนสิทธิ์และความพร้อมจริงตรวจใน Part 4

- [x] ออก secret และ service identity แยกโรงงานอัตโนมัติ ไม่ต้องเตรียม secret รายแห่ง
- [x] Retry ไม่สร้างซ้ำและฟื้นจากงานค้างได้ โรงงานไม่ ACTIVE ก่อนผ่านการตรวจฐาน Template สิทธิ์และ Storage
- [x] ตรวจ configuration และ runbook แล้ว ระบุการตั้งค่าคลาวด์ครั้งแรกและสิทธิ์จำเป็นชัดเจน
- [ ] ทดสอบ IAM, Secret Manager, GCS, OIDC, Cloud Run และ Scheduler ใน environment ที่ได้รับอนุมัติก่อนเปิดใช้งาน

## Part 4 — Production Readiness & Database Migration

[0009](release-verification.md) ผ่านการซ้อมในเครื่อง ยังรอสิทธิ์ bootstrap และหลักฐานกู้คืนฐานรุ่น 0008 ก่อนใช้งานจริง ตรวจการเปิดโรงงานแยกจากการเชื่อม Hub

**BIO-01 หลัง 0008** [จำกัด Cloud SQL และเปิด Secret Manager API แล้ว](cloud-automation.md) รอยืนยันสิทธิ์ที่สืบทอด ผู้ใช้เดิม และการแยก Storage ก่อนใช้ชุด B/C ตามเงื่อนไข แก้ความต่างระหว่าง 0041 แบบตารางเดียวกับบัญชีรับจ่ายสามตารางใน Template และ Finished Goods โดยรักษาประวัติเดิม ตรวจ login ของบัญชีงานและ E2E โรงงานก่อนเปิดใช้งาน ตรวจการอนุมัติ Hub แยกก่อนใช้ฟังก์ชัน Hub

**Platform 0003–0008 APPLIED / VERIFIED** [ผลกู้ Local 18.7 และตรวจ Production](release-verification.md) ปิดเฉพาะขั้น Migration ของ Registry ไม่รันซ้ำ คงเกณฑ์อนุมัติ Template, Job identity, บริการแยกโรงงาน และการตรวจจริงก่อนเปิด Worker ตามเดิม

**รอตรวจทานเอกสาร** [แนวทางพัฒนาคู่ขนานของสองทีม](CODING-STANDARDS.md) และ [รายการตรวจ PR](PR-CHECKLIST.md) ใช้ประกอบ Part เดิม ไม่เพิ่ม Part หรือเปลี่ยนเงื่อนไข Release A และ B

**ลำดับปล่อยภายใน Part 4 ณ 29 ธ.ค. 2026** ให้ Foliar เดิมมาก่อน [Release A](release-verification.md) ผ่าน Build และการซ้อม 0042 บน 18.7 รอยืนยันยอดจากคลัง หลักฐาน migration และการกู้คืน เวลาหยุดเขียน การ Apply พร้อม postflight และ smoke test รุ่นที่จะใช้งานจริง ห้ามรัน 0037–0041 ซ้ำ ส่วน Release B รอ bootstrap และการเปิด provisioning/บริการใหม่โดยยังไม่บังคับ deployment ชุดนี้กับ A

**สถานะ** รวม PR #43 และ #42 บนฐาน #44 ใช้ Template 46 ไฟล์ [ผลตรวจและคำสั่ง](release-verification.md) ยัง BLOCKED สำหรับ Production และ Sandbox ON HOLD

**ขอบเขตและสิ่งที่ต้องมี** ตรวจ preflight และ postflight รายเป้าหมาย ยืนยัน instance, ฐาน, schema, role, grants, history, ผลกระทบ lock, backup, PITR, recovery และ rollback หรือ forward fix ก่อน apply และ verify เฉพาะเป้าหมายที่อนุญาต ห้าม reset ลบข้อมูล หรือแก้ประวัติเพื่อให้ผ่าน หยุดเมื่อพบ drift

- Factory ตรวจ 46 templates ตาม manifest ปัจจุบัน ลำดับ checksum dependencies และ schema isolation บน PostgreSQL ชั่วคราวรุ่นเป้าหมาย ตรวจ catalog ตาราง constraint index role ACL การทำงานพร้อมกัน rollback และการปฏิเสธ template ผิดปกติ คง REVIEW_REQUIRED, executable=false และ trusted release list ว่างจนผ่านเกณฑ์และได้รับอนุมัติ
- ไม่รัน 0001–0002 ซ้ำ ตรวจ login และ gateway ก่อน 0003 ตรวจคิวก่อน 0004 ที่ถอนสิทธิ์เขียนตรงของ Worker ตรวจ function, ACL และ lock ตรวจ 0005 กับงานเก่าที่ไม่มี UID ก่อน 0006 ตามด้วย 0007_factory_suspension และ [0008_factory_cloud_operations](cloud-automation.md#migration) ตรวจสิทธิ์และการเปิดกลับเฉพาะโรงงานที่ระงับได้ ตรวจ catalog สิทธิ์แยกก่อนและหลังตั้งค่าโมดูล
- Hub ตรวจ `20261226170000_platform_factory_events` ก่อน `20261226180000_platform_order_status_events` ตามด้วย `20261226190000_platform_documents` ตรวจ API และฐานของเวอร์ชันเก่าและใหม่ทั้งสองฝั่งก่อนจัดลำดับเผยแพร่
- ตรวจข้อกำหนดเมนู 43 กับ 46 โดยเฉพาะ stock_raw_material_codes และ stock_customer_materials ก่อนแก้ seed หรือ test ตรวจ config, flag ปิดไม่เรียกบริการใหม่, ADC, proxy/socket ใน production mode และความปลอดภัยของ session

- ตรวจ rollback, retry, checksum ผิด, template ไม่ปลอดภัย, การทำงานพร้อมกัน, สิทธิ์และการแยกข้อมูลบนฐานชั่วคราว ยืนยันการสร้างผ่านเว็บจนถึงการปิดโรงงานและการแยกจากโรงงานเดิมในระบบทดสอบแยกก่อนอนุมัติ manifest และเปิด provisioning จริง

**เกณฑ์รับงาน** ตรวจฐานชั่วคราวและ migration ตามสิทธิ์ ทำ Production Build และตรวจ Cloud เมื่อได้รับอนุมัติเท่านั้น

- [x] ตรวจ checksum และการใช้ 46 templates บนสอง schema ในฐานชั่วคราว ซ้อม Factory 0003–0008 และ Hub 72+3 แล้ว
- [x] Production Build ในเครื่องทั้งสอง repository ผ่านด้วยค่าทดสอบก่อนรวมสาขา ผลนี้ไม่ครอบคลุมโค้ดที่รวมใหม่
- [x] ตรวจทะเบียน Foliar ยืนยัน 29 เมนูเดิมก่อนรวม main และสิทธิ์คลัง ตรวจ registry catalog กับประวัติ Hub 72 รายการและซ้อมลำดับจริงบนฐานชั่วคราว
- [x] [ตรวจผลกระทบแบบอ่านอย่างเดียวและซ้อมวิธีแก้ 0003](0003-remediation.md) กับกรณีผู้ใช้เดิมยังต้องใช้ public บนฐานชั่วคราว
- [x] [จำแนก 12 บัญชีและตรวจอำนาจผู้มอบผ่าน catalog](0003-change-list.md) พร้อมรายการเสนอก่อน 0003
- [x] จัดทำ [แผนซ้อม 0003 บน Cloud SQL 18.7 แยก](0003-rehearsal.md) พร้อมตารางตรวจ 12 บัญชีและวิธีกู้คืน ทดสอบ postflight และ Rollback ด้วยบัญชีจำลองบน 18.6
- [x] [ตรวจ Cloud SQL ต้นทางแบบอ่านอย่างเดียว](0003-rehearsal.md) ยืนยันรุ่น 18.7, backup ล่าสุด, ช่วง PITR และสิทธิ์บัญชีผู้ตรวจบนต้นทาง
- [x] [พิสูจน์ข้อจำกัด PUBLIC และ ADMIN](0003-change-list.md) บนฐานชั่วคราว แก้จุดตรวจ preflight, postflight และ runtime ทดสอบการอัปเกรด Hub โดยไม่มี USAGE บน public
- [x] ทดสอบให้ 0003 และ Workflow เดิมทำงานบน PostgreSQL ชั่วคราวโดยคง PUBLIC USAGE และสิทธิ์ของ 12 บัญชีจำลอง ตรวจการปฏิเสธสิทธิ์เกินที่ Job, Gateway และ Runtime
- [x] ตรวจเป้าหมาย 18.7, effective ADMIN, ACL ของ Worker, registry, Hub 72/75 และ CHECK ใหม่ทั้ง 5 แบบอ่านอย่างเดียว ตรวจ bytes หลังสลับสาขาและทดสอบ Gateway กับชุดที่ checkout
- [ ] ยืนยันประวัติ registry จากผู้ดำเนินการและ preflight ใน session bootstrap ที่ได้รับอนุญาต ตรวจหลักฐาน recovery ก่อนขอ Apply ผล GRANT จริงพิสูจน์ไม่ได้ด้วยการอ่านเท่านั้น ห้ามใช้สิทธิ์เขียนเพื่อทดลอง
- [x] รวม Foliar ทั้งสี่ส่วนและงาน main เข้ากับ Factory Context ตรวจเมนู 32 รายการตามสิทธิ์ ทดสอบ SQL เดิม 0034–0036 และ Template 41 ไฟล์บน 18.6
- [x] รวม Dashboard และสินค้ารอบรรจุ ตรวจการแยกสองโรงงานและซ้อม 0037–0041 ในฐานชั่วคราว 18.6
- [x] ตรวจ Foliar 0037–0041 แบบอ่านอย่างเดียวบน 18.7 ที่ main@5387fea และจำแนก 13 เคสเดิม [ผลและลำดับการแก้](release-verification.md)
- [ ] ยืนยันประวัติจริง แก้ความต่างของ 0041 โดยไม่รันซ้ำ กระทบยอดเอกสารที่ลบแล้ว ตรวจสิทธิ์ประวัติและปิดข้อสงสัย 13 เคสก่อนปล่อย
- [ ] ยืนยันชุดเผยแพร่ Hub มี migration ค้างทั้งสาม ตรวจ Build ของผลรวมและทดสอบใช้งานจริงในขอบเขตที่อนุมัติ
- [ ] ตรวจ template บนรุ่นเป้าหมาย ยืนยันการอนุมัติ แผนสำรองและกู้คืน และ migration ที่จำเป็นผ่าน apply และ verify จริง
- [ ] ไม่มี release blocker และ Firebase, Secret Manager, GCS, OIDC ผ่านใน environment ที่อนุญาต
- [ ] ตรวจ Foliar และ Hub เดิมผ่าน พร้อมส่งมอบ configuration และขั้นตอน deployment ให้ผู้ใช้

## Part 5 — Deployment & End-to-End Verification

**สถานะ** [รับงานส่งต่อ](../handoffs/CURRENT.md) รอแก้ข้อค้าง Part 4 และอนุมัติ environment ทดสอบ ผู้ใช้เป็นผู้ deploy

**ขอบเขตและสิ่งที่ต้องมี** เตรียมลำดับ deployment ตาม compatibility, Cloud Run revision ใหม่ที่ยังไม่รับ traffic, revision เดิมสำหรับ rollback, health check, legacy routes, Job และ trigger ผู้ใช้เปิด flag ตามลำดับ dependency เมื่อผ่านเกณฑ์ และเปลี่ยน traffic เมื่ออนุมัติเท่านั้น

**สถานการณ์ E2E ที่ต้องผ่านตามลำดับ**

1. Super Admin Login
2. สร้างโรงงานผ่านหน้าเว็บ
3. สร้าง schema และ roles
4. ใช้ Factory Template
5. สร้าง runtime credential และ secret
6. กำหนด Factory Admin
7. เตรียม Storage
8. ลงทะเบียนและอนุมัติ Hub
9. ตรวจ Provisioning Job
10. ตรวจ ACTIVE
11. Factory Admin Login
12. เข้า Dashboard และโมดูลตามสิทธิ์
13. ตรวจ Master Data, BOM และ Stock
14. รับคำสั่งผลิตจาก Hub
15. เปลี่ยนสถานะ
16. ตรวจเอกสารและไฟล์แนบ
17. ตรวจ Retry เมื่อเครือข่ายขัดข้อง
18. ตรวจการแยกโรงงาน รวมการปิดโรงงาน
19. ตรวจ Foliar เดิม
20. ตรวจ Monitoring และ Recovery

**เกณฑ์ส่งมอบสุดท้าย**

- [ ] สร้างผ่านเว็บได้โดยไม่ clone repository หรือสร้าง schema และ secret เอง
- [ ] ผู้ใช้เข้าโมดูลที่เปิดได้ครบ Hub ทำงานครบขอบเขต ไม่พบข้อมูลข้ามโรงงาน
- [ ] Worker และ Event Recovery ผ่าน Migration และ Production Verification ผ่าน Foliar ไม่ได้รับผลกระทบ
- [ ] มี Deployment, Monitoring และ Recovery Runbook และเอกสารทั้งสองฝั่งตรงกับหลักฐาน
