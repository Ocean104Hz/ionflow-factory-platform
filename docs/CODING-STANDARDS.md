# คู่มือร่วม Business Development และ Platform Development

**รอตรวจทาน** จัดทำจาก main@5387fea พร้อม working tree ของ Release A รวม 0042 ที่ยังไม่ commit คำว่า IMPLEMENTED ในชุดนี้หมายถึงพบใน source ที่ตรวจ อาจยังไม่อยู่ใน HEAD หรือ Production ตรวจ [ผลปล่อยระบบ](release-verification.md) ต่างหาก

| สถานะ | ใช้เมื่ออ่านหรือรีวิว |
| --- | --- |
| IMPLEMENTED | อธิบายพฤติกรรมและไฟล์ที่มีอยู่ ใช้ตามรอยจาก caller ถึงจุดเขียนจริง |
| REQUIRED | สิ่งที่ต้องรักษาหรือแสดงหลักฐานเมื่อแก้ตามร่างนี้ ไม่มีการรับรองว่ามี CI บังคับแล้ว |
| LEGACY EXCEPTION | ข้อยกเว้นจำกัดเฉพาะเส้นทางที่ระบุ ห้ามคัดลอกไปเพิ่มในส่วนใช้ร่วม |

## เลือกคู่มือจากสิ่งที่จะเปลี่ยน

| งาน | เริ่มอ่าน | ตรวจผลต่อ |
| --- | --- | --- |
| ใบสั่งผลิตภายใน PRD | [Production Orders](PRODUCTION-ORDERS.md) | BOM, การจองเลข, วัตถุดิบและสินค้ารอบรรจุ |
| ยอดรับ ยกเลิกและยอดรายวัน | [Pending Packing](PENDING-PACKING.md) | การแก้และลบใบสั่งผลิต |
| คลัง วัตถุดิบ นำเข้าและเบิก | [Stock](STOCK.md) | หน่วย สูตร และ Dashboard |
| สูตร เวอร์ชัน และสินค้า | [BOM](BOM.md) | snapshot บนเอกสารเดิมและสิทธิ์อ่านสูตร |
| สร้างและใช้เลขเอกสาร | [Document Number](DOCUMENT-NUMBER.md) | module key, period, คลัง และ transaction ผู้บันทึก |
| ข้อมูลสรุปและสิทธิ์แต่ละส่วน | [Dashboard](DASHBOARD.md) | แหล่งข้อมูลจริงและการแยก cache |
| ใบตรวจคุณภาพ เอกสารตัวอย่าง | [QC](QC.md) | เลข, draft, วันที่และไฟล์แนบ |
| คำสั่งผลิตจากภายนอกและ event | [Sales Hub](SALES-HUB.md) | สิทธิ์เปลี่ยนสถานะ ลำดับ และ retry |
| ข้อมูลกลางและรายการอ้างอิง | [Master Data](MASTER-DATA.md) | เอกสารที่ใช้ข้อมูลและการป้องกันลบ |

## ข้อตกลงข้ามทีม

**REQUIRED** เริ่มจาก [AGENTS](../AGENTS.md) และฉบับย่อยใน [features](../src/features/AGENTS.md), [server](../src/server/AGENTS.md), [API](../app/api/AGENTS.md) หรือ [migrations](../migrations/AGENTS.md) ตามไฟล์ที่จะเปลี่ยน อ่าน [กฎธุรกิจเดิม](BUSINESS_RULES.md) ประกอบ คู่มือโมดูลชี้จุดแก้และพฤติกรรมที่ทดสอบได้

| พื้นที่ | ทีมธุรกิจตรวจ | ทีม Platform ตรวจ |
| --- | --- | --- |
| [ทางเดินข้อมูล](MULTI-TENANT.md) และ [สิทธิ์](SECURITY.md) | ฟอร์ม เอกสาร การเปลี่ยนหน้า รายการเมนูและผู้ใช้ที่ทำงานได้จริง | session, membership, context และการปฏิเสธเมื่อโรงงานไม่ตรง |
| [API](API-CONTRACT.md) | payload, error, version, การเก็บ draft และ handler เดิม | allowlist, route รายโรงงาน ขอบเขตไฟล์และ service identity |
| [ฐานข้อมูล](DATABASE.md) | invariant, transaction, สิทธิ์ที่ใช้จริงและข้อมูลเก่า | schema, role, [Migration](MIGRATION-RULES.md) และ [Template](FACTORY-TEMPLATE.md) |
| ก่อนรวม | แนบตัวอย่างผ่านและถูกปฏิเสธจาก [Focused Tests](TESTING-RULES.md) | ตรวจผลทั้งสองเส้นทางใน [PR Checklist](PR-CHECKLIST.md) |

**REQUIRED** เมื่อแก้ไฟล์ร่วม เช่น dispatcher, module map, production-v1.ts หรือ generator ให้แจ้งชื่อไฟล์ สัญญาที่แก้ และ migration ID ใน PR ตั้งแต่ต้น เปลี่ยนเฉพาะรายการที่เกี่ยวข้อง ไม่จัดรูปแบบทั้งไฟล์ข้ามงาน ก่อนรวมให้อ่าน diff ของอีกทีมที่เพิ่มจาก merge base ตรวจ caller ทั้งสองฝั่ง และเก็บพฤติกรรมทั้งสองชุด ห้ามเลือกทั้งไฟล์ด้วย ours/theirs เพื่อให้ conflict หาย หากสัญญาเปลี่ยนให้ระบุผู้ใช้เวอร์ชันเก่าที่ยังทำงานอยู่และช่วงเปลี่ยนผ่าน

**REQUIRED** ใช้ TypeScript และ pattern เดิมของโมดูล ส่งค่าด้วย parameter, validate ข้อมูลที่ server, ปฏิเสธสิทธิ์ที่พิสูจน์ไม่ได้ แยกข้อมูลจำลองไว้ใน test ใช้ component และรูปแบบตาม [Design System](DESIGN_SYSTEM.md) ห้ามสร้าง context, DB client หรือระบบเลขคู่ขนานเพื่อหลบปัญหาเฉพาะหน้า

## สิ่งที่ยังต้องพิสูจน์เมื่อใช้มาตรฐาน

- **REQUIRED** เมื่อตรวจ PR ให้ระบุส่วนที่ทดสอบไม่ถึง เช่น UI ใน browser จริง การบันทึกผ่าน API ตาม role จริง หรือการโจมตีข้ามโรงงานผ่านไฟล์ ไม่อนุมานจากการมี test หรือจากผลของอีกโมดูล
- **REQUIRED** สำหรับการแก้ Stock RM ตรวจเส้นทาง save_sheet และ import_confirm โดยตรง การทดสอบตัดวัตถุดิบจากใบสั่งไม่ครอบคลุมการนำเข้าทุกกรณี เช่นเดียวกับการตรวจ reference ใน domain ที่ไม่พิสูจน์ transaction ลบ Master จริง
- **REQUIRED** เมื่อแก้การทำงานข้ามระบบ ให้แยกผลกับ Hub checkout ออกจาก revision ที่รับ traffic จริง ตรวจขอบเขตการอนุมัติก่อนทดสอบภายนอก ข้อเสนอ CI อยู่ใน [PR Checklist](PR-CHECKLIST.md) ยังไม่มีการเปิดใช้จากงานเอกสารนี้

## Release ที่พัฒนาคู่กัน

**IMPLEMENTED** A คือ Foliar เดิม B คือ provisioning และระบบสร้างโรงงานจาก Template ทั้งสองใช้โมดูลร่วมกัน แต่ตรวจคนละ gate ตาม [Part 4](ROADMAP.md) ทั้งสองยัง BLOCKED ตาม [สถานะ](STATUS.md) ณ รอบตรวจนี้

**REQUIRED** แสดงว่า A ใช้งานได้เมื่อปิดสอง flags และไม่มีทรัพยากร B สำหรับเส้นทางที่แตะ แสดงว่า B ยังแยกโรงงานโดยใช้โค้ดเดียวกัน การผ่าน mock, การ merge และการตรวจเอกสารไม่อนุมัติ Migration, activation หรือ deployment
