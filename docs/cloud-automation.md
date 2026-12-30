# Part 3 — การจัดเตรียม Cloud และการกู้คืน

27 ธันวาคม 2026 • [แผนงาน](ROADMAP.md) • [สถานะ](STATUS.md) • [ขั้นตอนก่อนเผยแพร่](DEPLOYMENT.md)

**ขอบเขตที่ตรวจแล้ว** ดู [ผลล่าสุดของ BIO-01](release-verification.md) แยกผล PostgreSQL 18.7 ชั่วคราวออกจากสิทธิ์ในฐานจริงและการตรวจ metadata ของ Cloud ไฟล์ Job และ Scheduler เป็นแม่แบบ ผู้ใช้เป็นผู้ deploy ห้ามนำผลทดสอบในเครื่องไปอนุมัติ release หรือเปิด flag

## BIO-01 • การเตรียมข้อมูลเชื่อมต่อหลัง 0008

### 30 ธ.ค. 2026 • ผลต่อเนื่องและขอบเขตที่อนุมัติ

**A DONE** เปิด `secretmanager.googleapis.com` เฉพาะ `ionflow-data-prod` (617077720920) แล้ว ตรวจหลังเปิดพบ 0 global secrets ในโครงการนี้ ไม่มีการสร้าง Secret, เพิ่ม version หรือเขียน IAM รอบนี้ กำหนดให้ชุด B/C รอเงื่อนไขด้านล่าง หลักฐานระบุว่า API ปิดในส่วนก่อนหน้าเป็นประวัติ

```powershell
gcloud help services enable
gcloud help services list
gcloud help secrets list
gcloud services enable secretmanager.googleapis.com --project=ionflow-data-prod --quiet
gcloud services list --project=ionflow-data-prod --enabled --filter='config.name=secretmanager.googleapis.com' --format='value(config.name)' --quiet
gcloud secrets list --project=ionflow-data-prod --format='value(name)' --quiet
```

ตรวจ help ของแต่ละคำสั่งก่อนใช้ รายการเปิด API ข้างต้นเป็นหลักฐาน ห้ามรันซ้ำโดยไม่มีเหตุผล คำสั่งนี้ไม่มี dry-run ราคา [Secret Manager](https://cloud.google.com/secret-manager/pricing) คิดรวมทุก project ใน billing account เดียวกัน หากใช้ automatic replication มี 4 versions เดือนเต็ม (3 ค่าระบบและ 1 ค่า Bio) ค่าจัดเก็บเพิ่มประมาณ USD 0–0.24 ตามโควตาฟรี 6 versions และ USD 0.03 ต่อการอ่าน 10,000 ครั้งหลัง 10,000 ครั้งแรกต่อเดือน รุ่น disabled ยังคิดเงิน ไม่รวม Job, Logs, Storage หรือภาษี ตรวจข้อกำหนดถิ่นจัดเก็บก่อนใช้ automatic replication

**B BLOCKED BY ACCESS** คำสั่ง `gcloud organizations get-iam-policy` ที่กรองเฉพาะ roles เกี่ยวข้องและ `gcloud asset analyze-iam-policy --organization=674730188706` ของ Provisioner ถูกปฏิเสธทั้งคู่ ให้ผู้ดูแลองค์กรตรวจเองและส่งผลแยกตามบัญชีทั้งสาม หรืออนุญาตผู้ตรวจอ่าน allow policy ด้วย `resourcemanager.organizations.getIamPolicy` เท่านั้น หากใช้ [Policy Analyzer](https://docs.cloud.google.com/policy-intelligence/docs/analyze-iam-policies) ให้ผู้มีสิทธิ์เดิมตรวจ analyzeIamPolicy, searchAllResources, searchAllIamPolicies ในกลุ่ม cloudasset.assets และการอ่าน role ที่เกี่ยวข้อง รวมกลุ่มและเงื่อนไข ตรวจ deny และสิทธิ์สวมบัญชีแยกด้วย ห้ามตีความผลที่ไม่ครบว่าไม่มีสิทธิ์

- ตรวจว่าเว็บ, build, ผู้ใช้อื่น และบัญชีสืบทอดอ่านรหัส Job หรือสวมบัญชี Job ไม่ได้ ตรวจว่า Provisioner อ่าน Session Key ไม่ได้ รวมถึงเส้นทาง `iam.serviceAccounts.actAs` ร่วมกับสิทธิ์แก้ Run Job และการออก token ตรง หยุดหากยืนยันไม่ได้
- เมื่อ B ผ่าน ให้ผูกเฉพาะ Provisioner กับ custom role `factoryProvisionerFirebaseLookup` ใน `ionflow-central-identity` ที่มี `includedPermissions: ["firebaseauth.users.get"]` เท่านั้น ขอบเขตผู้ใช้ทั้งโครงการ ห้ามใช้ role เว็บที่มี createSession คงการตรวจ enabled, verified email และ UID ของคำขอเดิมในแอป
- ที่ `ionflow-data-prod` แยกสิทธิ์สร้าง Secret ระดับ parent จากสิทธิ์ราย Secret ตามข้อ 4–5 ด้านล่าง สำหรับ Bio ให้เจาะจงชื่อจาก UUID ใน registry ด้วยเงื่อนไขเท่ากับชื่อ Secret หรือขึ้นต้นด้วยชื่อเดียวกันตามด้วย `/versions/` เว็บใช้เฉพาะ access ของ version ห้ามเปิด prefix ทั้งหมดอัตโนมัติ ตรวจ API และสิทธิ์สร้าง custom role ก่อนเพิ่มจริง ไม่ได้อนุมัติเปิด API อื่นในชุด A ห้ามสร้าง Runtime Secret แทน Worker

**C BLOCKED** ตรวจ session สอง login บน production แบบ READ ONLY และ ROLLBACK พบ 0 ทั้งคู่ ไม่มี pg_stat_statements ในฐานนี้ `gcloud logging read` ช่วง 30 วัน จำกัด 25 รายการต่อ login ไม่พบข้อความที่ตรงกับชื่อ ไม่ใช่หลักฐานว่ารหัสว่าง ให้ DBA ที่มีสิทธิ์เดิมตรวจเฉพาะสถานะด้านล่าง พร้อมยืนยันผู้ใช้จากระบบจัดการรหัสและการตั้งค่างานเดิม ห้ามขยายสิทธิ์เว็บ ถ้าอ่านไม่ได้ ขาดแถว มีรหัสอยู่ หรือไม่ทราบผู้ใช้งานให้หยุด

```sql
BEGIN READ ONLY;
SELECT rolname, rolpassword IS NOT NULL AS password_set
FROM pg_catalog.pg_authid
WHERE rolname IN ('platform_provisioning_worker_login','platform_schema_provisioner_login');
ROLLBACK;
```

เมื่อ B และ C ผ่านเท่านั้น ใช้ช่วงที่ไม่มีผู้ตั้งรหัสพร้อมกัน ตรวจซ้ำก่อนตั้งครั้งแรก แยกค่าจากตัวสุ่มปลอดภัยอย่างละ 32 ไบต์ รหัสสองตัวใช้ base64url คนละค่า Session ใช้ hex ตามตารางด้านล่าง ใช้ stdin แบบไม่เติม newline จาก process ที่ไม่บันทึกค่า ห้ามใช้ค่าใน argument, shell history, log, Git หรือ environment ของเว็บสำหรับรหัส Job ผูก accessor ระดับ Secret ทีละบัญชี พิสูจน์ allow/deny ก่อนใส่ค่า ใช้ช่องกรอกซ่อนค่าของผู้ดูแลสำหรับตั้งรหัส login ตรวจเลข version ที่เปิดจริงและทดสอบ SET LOCAL ROLE แล้ว ROLLBACK ไม่ claim งาน หากสร้างได้บางส่วนต้องตรวจ version และ login เดิมก่อนดำเนินการต่อ ห้ามสุ่มทับ

**Storage BLOCKED** `gcloud storage buckets get-iam-policy` พบ objectUser ไม่มีเงื่อนไข 3 ราย คือ Runtime และบัญชีบุคคล 2 ราย ทั้งสองมี Run Developer และ Service Account User ที่ project ด้วย ไม่พบ audit config ของ Storage ระดับ project และ `gcloud logging read` 30 วัน จำกัด 300 รายการไม่พบ object events ที่มองเห็น ยืนยันเจ้าของงานและสิทธิ์ที่ใช้จริงก่อนเสมอ

1. ตรวจงานเดิมและข้อมูลเก่าใน `warehouse-receipts/`, `sample-submission-log/` รวมทั้งการลบชดเชยเมื่อ transaction ล้มเหลวและการ list ที่จำเป็น ห้ามสรุปว่ามีเพียงสอง prefix จาก source
2. เตรียมสิทธิ์แบบมีเงื่อนไขเฉพาะ object ที่ใช้ ทดสอบกับบัญชีที่ไม่มี grant กว้างซ้อนอยู่ก่อนเปลี่ยนจริง และเตรียมคืน binding เดิมเฉพาะราย ตรวจทั้ง Foliar ที่ต้องเข้าถึงได้และ Bio ที่ต้องถูกปฏิเสธ การเพิ่ม allow แบบแคบไม่หักล้าง allow เดิม การ list ที่ bucket ไม่แยกด้วย object prefix
3. Job ต้องอ่าน bucket metadata และสร้าง/อ่านเฉพาะ `factories/<uuid>/.platform/owner.json` เว็บต้องตรวจ marker และอ่าน/เขียน object ที่ได้รับอนุญาตตาม context โดยใช้ token จำกัด object เดียวตาม [storage.ts](../src/server/factory-runtime/storage.ts) ห้ามถอน binding เก่าหรือเพิ่มสิทธิ์ Storage ในขอบเขต B/C

**Hub เป็นขั้นตอนแยกหลัง ACTIVE เมื่อใช้ 0009** ดู [การอนุมัติและลองซ้ำ](factory-services.md) เงื่อนไขต่อไปนี้ใช้เฉพาะงานเชื่อม Hub ตรวจ `gcloud run services list` เฉพาะ public origins แล้วพบว่า HUB_FACTORY_ALLOWED_HOSTS ที่เผยแพร่ยังไม่มี hostname ของ FACTORY_APP_ORIGIN ต้องเพิ่มโดยรักษารายการเดิมและยืนยัน origins ฝั่ง Hub รวมถึงสอง caller projects, สิทธิ์สร้าง/ตรวจบัญชีเฉพาะทิศทางและ mint OIDC เฉพาะบัญชีที่ใช้ก่อนเปิดงาน ยังไม่ได้อนุมัติแก้ Hub หรือ IAM ส่วนนั้น ดู [วิธีเตรียม Job](DEPLOYMENT.md)

### 30 ธ.ค. 2026 • ผลตรวจและการเปลี่ยน IAM ที่อนุมัติ

**DONE** โครงการ `ionflow-data-prod` เปลี่ยนเฉพาะ binding โดยตรงของ `factory-provisioner@ionflow-foliar-fertilizer.iam.gserviceaccount.com` ใน `roles/cloudsql.client` จากไม่มีเงื่อนไขเป็น `FactoryProvisionerCloudSqlAccess` ใช้นิพจน์เดียวกับ `FactoryPlatformCloudSqlAccess` ของ Runtime เดิม

```text
resource.name == "projects/ionflow-data-prod/instances/ionflow-central-postgres"
```

ตรวจ `gcloud help` ก่อนใช้ CLI รุ่นนี้ไม่มี `--dry-run` สำหรับ `projects set-iam-policy` จึงเปรียบเทียบ policy v3 ในเครื่องก่อนเขียน ตรวจ etag และผลต่างสองรายการของบัญชีเดียว ลบ binding เดิมและเพิ่มแบบมีเงื่อนไขในการเขียนครั้งเดียว อ่านกลับแล้วตรงกับชุดที่จำลองทุก binding และฟิลด์อื่นคงเดิม ยืนยันเฉพาะ project policy ห้ามสรุปว่าไม่มีสิทธิ์ที่สืบทอด

- `gcloud projects get-iam-policy ionflow-data-prod --project=ionflow-data-prod --format=json --quiet` ก่อนและหลัง `gcloud projects set-iam-policy ionflow-data-prod <temporary-policy.json> --project=ionflow-data-prod --quiet --format=none` ผล exit 0 ลบไฟล์ชั่วคราวแล้ว ห้ามใช้ policy เก่าทับการเปลี่ยนแปลงใหม่
- `gcloud sql instances describe` และ `gcloud sql users list` ยืนยัน instance ใน asia-southeast3, POSTGRES_18_7 และสอง login แบบ BUILT_IN ตรวจ production ผ่าน Proxy ใน transaction READ ONLY แล้ว ROLLBACK ทั้งสองคู่มี SET เท่านั้น เว็บไม่เป็นสมาชิก Job เดิม PENDING attempt 0 ไม่มี lease, schema หรือ secret reference พบ audit ตรงกับ Job หนึ่งรายการ อีเมลตรงและมี UID ตามรูปแบบ ยังไม่ได้ตรวจตัวตนกับ Firebase จริง
- **BLOCKED** `gcloud organizations get-iam-policy 674730188706 --billing-project=ionflow-foliar-fertilizer` ถูกปฏิเสธ บัญชีฐานเว็บไม่มีสิทธิ์ตรวจว่ารหัสตั้งไว้หรือไม่ผ่าน pg_authid หรือ pg_shadow ห้ามเดาหรือเขียนทับรหัส ไม่พบ Secret ทั้งสามในโครงการแอป Secret Manager API ฝั่งข้อมูลยังปิด ไม่พบ binding โดยตรงให้ Job อ่านผู้ใช้ใน ionflow-central-identity ห้ามใช้ role เว็บที่มี createSession แทน
- **BLOCKED** `gcloud storage buckets describe` และ `get-iam-policy` ยืนยัน uniform access และป้องกัน public แต่สิทธิ์ storage.objectUser ไม่จำกัด prefix มีสามบัญชีรวม Runtime ไม่มี binding โดยตรงของ Job ที่ bucket เดิม ห้ามใช้ bucket เก็บ source แทน `gcloud run jobs list --project=ionflow-foliar-fertilizer --region=asia-southeast3` พบ 0 งาน
- อนุมัติเฉพาะการจำกัด Cloud SQL ข้างต้น ไม่มีการเปิด API, สร้าง Secret, ตั้งรหัส, แก้ Runtime, เปลี่ยน Bucket, Deploy หรือ Execute Job

### ตั้งค่า Google Cloud โดยใช้โครงการเดิม

ตรวจจาก main 703ced5 วันที่ 29 ธ.ค. 2026 องค์กร `674730188706` เป็น parent โดยตรงของทั้งสองโครงการ ใช้บัญชีบริการเดิมใน `ionflow-foliar-fertilizer` (290053598029) ดังนี้

| บัญชี | สิทธิ์ที่ต้องตรวจ |
| --- | --- |
| `factory-platform-runtime@ionflow-foliar-fertilizer.iam.gserviceaccount.com` | เว็บอ่าน Session Key และ Runtime Secret ที่อนุญาต ห้ามอ่านรหัส Job |
| `factory-provisioner@ionflow-foliar-fertilizer.iam.gserviceaccount.com` | Job ต้องอ่านรหัส Worker และ Provisioner ห้ามอ่าน Session Key ปรับ Cloud SQL Client ระดับ project ให้มีเงื่อนไขเฉพาะ instance แล้วเมื่อ 30 ธ.ค. 2026 |
| `factory-platform-build@ionflow-foliar-fertilizer.iam.gserviceaccount.com` | ห้ามอ่าน Secret ทั้งสามและ Runtime Secret ไม่ใช้แทน Job |

1. ใน [IAM องค์กร](https://console.cloud.google.com/iam-admin/iam?organizationId=674730188706) ให้ผู้ดูแลองค์กรตรวจ allow, deny, กลุ่ม, เงื่อนไขและสิทธิ์สวมบัญชีของทั้งสามบัญชี ถ้าต้องการให้ผู้ตรวจอ่าน allow policy เอง ให้ผู้ดูแลกำหนดสิทธิ์อ่าน `resourcemanager.organizations.getIamPolicy` ที่ระดับองค์กรให้บัญชีผู้ตรวจเท่านั้น ไม่ต้องให้สิทธิ์นี้แก่เว็บ Build หรือ Worker สิทธิ์อ่านระดับ project ไม่ครอบคลุม parent ตาม [เอกสาร Resource Manager](https://docs.cloud.google.com/iam/docs/resource-hierarchy-access-control) หากใช้ [Policy Troubleshooter](https://docs.cloud.google.com/policy-intelligence/docs/troubleshoot-access) ให้ตรวจ `secretmanager.versions.access` ทีละคู่และหยุดเมื่อได้ UNKNOWN หรือข้อมูลไม่ครบ ไม่ต้องเปิด Troubleshooter เพื่ออ่าน policy โดยตรง
2. เมื่อผ่านการตรวจองค์กรแล้วจึงสร้าง Secret ทั้งสามใน [Secret Manager ฝั่งแอป](https://console.cloud.google.com/security/secret-manager?project=ionflow-foliar-fertilizer) ตามตารางด้านล่าง จำกัด `roles/secretmanager.secretAccessor` ที่แต่ละ Secret แยกกันตามผู้ใช้จริง ห้ามให้ทั้ง project ยืนยันผลอ่านและผลปฏิเสธก่อนตั้งรหัส PostgreSQL ไม่ใช้ worker credentials ในเว็บหรือ .env.local ของเว็บ
3. เปิด [Secret Manager API](https://console.cloud.google.com/apis/library/secretmanager.googleapis.com?project=ionflow-data-prod) สำหรับ Runtime Secret ใน `ionflow-data-prod` (617077720920) แล้ว แยกจากที่เก็บรหัสเว็บและ Job โดยใช้ Cloud SQL ตัวเดิม ตรวจข้อจำกัด data residency ของ automatic replication ก่อนใช้ ตั้ง `FACTORY_RUNTIME_SECRET_PROJECT_NUMBER=617077720920` ในเว็บและ Job เมื่อผ่านเงื่อนไข ห้ามใช้หมายเลขของโครงการเว็บแทน
4. ให้ผู้ดูแล [IAM ฝั่งข้อมูล](https://console.cloud.google.com/iam-admin/iam?project=ionflow-data-prod) ตรวจ custom role แยกสำหรับ `secretmanager.secrets.create` เฉพาะบัญชี Job บน project การสร้างตรวจที่ parent จึงจำกัดด้วย prefix ของ Secret ที่ยังไม่มีไม่ได้ หากมีงานอื่นใช้ Secret Manager ร่วมและรับขอบเขตนี้ไม่ได้ให้หยุด ส่วน `secretmanager.secrets.get`, `secretmanager.versions.list`, `secretmanager.versions.add` และ `secretmanager.versions.access` ให้ Job เฉพาะ Secret ของโรงงาน เว็บใช้เฉพาะ `secretmanager.versions.access` ไม่ให้สิทธิ์ลบหรือแก้ policy ดู [สิทธิ์ Secret Manager](https://docs.cloud.google.com/secret-manager/docs/access-control)
5. เงื่อนไขสำหรับรายการที่ตรวจบน Secret หรือ SecretVersion ใช้ [resource.name ตามรูปแบบ Google Cloud](https://docs.cloud.google.com/iam/docs/conditions-resource-attributes) เลือกหมายเลขโครงการ ห้ามใช้รหัสโรงงาน สงวน prefix นี้ให้ Platform เท่านั้น ตัวอย่างสำหรับชุดโรงงานที่อนุมัติให้ใช้ prefix ร่วมกัน ต้องทดสอบทั้งผลอนุญาตและการปฏิเสธชื่ออื่นก่อนใช้งาน

```text
resource.service == "secretmanager.googleapis.com" &&
resource.name.startsWith("projects/617077720920/secrets/ionflow-factory_")
```

6. ให้ [Worker](../src/server/platform-admin/provisioning/cloud-resources.ts) สร้าง `ionflow-factory_<UUID ไม่มีขีด>-db` เองด้วย labels ของ Job และ factory เดิม ห้ามสร้าง container ของ Bio หรือเพิ่ม version เอง ตรวจ bucket ที่ไม่มีสิทธิ์ข้ามระบบก่อนใช้ พบว่า bucket รูปเดิมมีสิทธิ์ object แบบไม่มีเงื่อนไขสำหรับหลายบัญชี จึงยังไม่อนุมัติใช้กับ Bio ตรวจ Storage, การเชื่อม Hub สองทิศทาง และ Gate ของ Template ตาม [ผลล่าสุด](release-verification.md) ก่อนเปิด Worker การตั้งค่า IAM ไม่เปลี่ยนสถานะ Job เอง

คำสั่งตรวจสิทธิ์แบบอ่านอย่างเดียวสำหรับผู้ดูแล ให้สรุปเฉพาะผลที่เกี่ยวข้อง ไม่ส่ง policy ทั้งชุดในแชต

```powershell
gcloud organizations get-iam-policy 674730188706 --format="value(bindings[].role)"
gcloud projects get-ancestors-iam-policy ionflow-foliar-fertilizer
gcloud projects get-ancestors-iam-policy ionflow-data-prod
```

### การแยกค่าระหว่างเว็บกับ Job

29 ธ.ค. 2026 • ผู้ใช้กำหนดให้หยุดก่อนสร้าง Secret จริงหากตรวจ IAM ที่สืบทอดจากองค์กรไม่ได้ จึงยังไม่มี Secret หรือ version ใหม่ ตารางนี้เสนอชื่อสำหรับตั้งค่าครั้งแรกหลังตรวจสิทธิ์ ห้ามใช้ชื่อในตารางเป็นหลักฐานว่ามีทรัพยากรอยู่แล้ว

| ผู้ใช้ค่า | ค่าในระบบ | การผูกที่ต้องตรวจ |
| --- | --- | --- |
| Provisioning Job เท่านั้น | `PROVISIONING_DB_PASSWORD` ของ `platform_provisioning_worker_login` | เสนอ `ionflow-provisioning-db-password` ใน ionflow-foliar-fertilizer กำหนด ID และ version แบบตัวเลขที่เปิดใช้จริงใน [Job](../deploy/jobs/provisioning.job.json) |
| Provisioning Job เท่านั้น | `SCHEMA_PROVISIONER_DB_PASSWORD` ของ `platform_schema_provisioner_login` | เสนอ `ionflow-schema-provisioner-db-password` ในโครงการเดียวกัน แยกรหัสและ version จาก Worker |
| เว็บเท่านั้น | `FACTORY_SESSION_KEY` | เสนอ `ionflow-factory-session-key` ในโครงการเดียวกัน สุ่มอิสระ 32 ไบต์ เข้ารหัสเป็น hex 64 ตัว ไม่มี newline ใช้ version เดียวกันใน revision ที่รับ session เดียวกัน ห้ามส่งเข้า Job หรือ client |
| เว็บและ Job ตามสิทธิ์ | `FACTORY_RUNTIME_SECRET_PROJECT_NUMBER` | 617077720920 หลังผ่าน gate B แยกจาก secret สามรายการข้างต้น ใช้ [cloud-resources.ts](../src/server/platform-admin/provisioning/cloud-resources.ts) ผูก UUID และ Job เดิม สร้าง version ผ่าน operation เดิมและเก็บเฉพาะ reference ที่ตรึง version ห้ามสร้างชื่อจากรหัส BIO-01 หรือตั้ง versions/latest |

ก่อนสร้างค่าจริง ให้ผู้ดูแลองค์กรตรวจสิทธิ์ที่มีผลจริงรวมกลุ่มและเงื่อนไขบน resource เป้าหมาย ยืนยันว่าเว็บและ build อ่านสองรหัส Job ไม่ได้ บัญชี Job ต้องเป็นคนละตัวกับเว็บและอ่าน session key ไม่ได้ ตรวจสิทธิ์เข้าถึงเฉพาะรายการของแต่ละฝ่าย แยก IAM ของ Job ออกจาก PostgreSQL role ห้ามเปิดสิทธิ์ทั้งโครงการเพื่อลัดขั้นตอน หากตรวจการตั้งรหัสครั้งแรกไม่ได้ให้ผู้ดูแลฐานยืนยันก่อน ไม่เขียนทับรหัสเดิม ตรวจ login ทั้งสองและ `SET LOCAL ROLE` ผ่าน [job-identity.ts](../src/server/platform-admin/provisioning/job-identity.ts) ในธุรกรรมอ่านอย่างเดียวแล้ว ROLLBACK โดยไม่เรียก claim

## การตั้งค่าครั้งแรกที่ต้องได้รับอนุมัติ

1. ยืนยัน project ID และ project number แยก environment, region, Cloud SQL socket, ชื่อฐาน, ผู้ดูแลการกู้คืน, private bucket, origin HTTPS ทั้งสองฝั่ง และบัญชีแยกสำหรับเว็บ, Provisioning Job, Outbox Job และ Scheduler ของแต่ละ Job เปิด API เฉพาะบริการที่ใช้หลังอนุมัติ ได้แก่ Cloud Run, Cloud Scheduler, Cloud SQL Admin, Secret Manager, IAM, IAM Credentials, Storage, Security Token Service และ Firebase Authentication/Identity Platform ตรวจสิทธิ์ข้าม project ก่อน
2. ตั้ง `FACTORY_RUNTIME_SECRET_PROJECT_NUMBER` สำหรับ secret ฐานโรงงานโดยเฉพาะ แยกจากที่เก็บ credential สองตัวของ Job และ secret เว็บ ตรวจนโยบายพื้นที่จัดเก็บของ Secret Manager ก่อนเลือก automatic replication ตัว adapter รุ่นนี้ปฏิเสธ policy คนละแบบ การตั้งค่า web, Firebase, session key และ credential ระดับระบบยังเป็นงานครั้งแรก ห้ามส่งค่าเหล่านี้ใน build args, Git, registry หรือ logs
3. ใช้ `FACTORY_PRIVATE_BUCKET` และ `FACTORY_STORAGE_PROJECT_NUMBER` เดิม เปิด uniform bucket-level access และ public access prevention แบบ enforced ตรวจการแลก token สำหรับสิทธิ์ object เดียว อ่าน [ข้อตกลง Storage](factory-services.md) ทุกโรงงานใช้ prefix `factories/<uuid>/` ใน bucket นี้
4. ตั้ง `FACTORY_HUB_CALLER_PROJECT` สำหรับ hf และ `FACTORY_EVENT_CALLER_PROJECT` สำหรับ fh ให้ตรงทั้งสองระบบ แยก project ตามทิศทางและ environment ห้ามใช้บัญชีส่ง event ของระบบเก่า ตั้ง `FACTORY_PLATFORM_ORIGIN` และ `FACTORY_SALES_HUB_ORIGIN` เป็น origin HTTPS คนละค่า ไม่มี path หรือ slash ต่อท้าย ตรวจ Hub allowed hosts และ environment ของ connection
5. ตรวจข้อจำกัด IAM ในตารางด้านล่างก่อนสร้างทรัพยากร ตรวจว่าบัญชีใหม่จะได้รับสิทธิ์ mint token ตามขอบเขตที่ต้องใช้จริงผ่าน policy ที่อนุมัติ หากทำแบบจำกัดขอบเขตไม่ได้ ให้หยุดที่ gate นี้ ห้ามเพิ่มสิทธิ์ทั้งโครงการรวมเพื่อแก้ปัญหา Worker ไม่เขียน IAM policy ไม่สร้าง key และไม่อนุมัติ Hub เอง
6. ตรวจ [แผน migration](#migration) และยืนยัน template ตาม [manifest](../migrations/factory-template/manifest.json) ชุดปัจจุบัน 46 ไฟล์ รวม digest ของ release และ catalog บน PostgreSQL รุ่นเป้าหมายตาม Part 4 ก่อนรันจริง สถานะใน Git ยังคง REVIEW_REQUIRED, executable=false และรายการ release ที่ไว้ใจว่างเปล่า

## แผนสิทธิ์ขั้นต่ำ

| ตัวตน | ขอบเขตที่ต้องตรวจ |
| --- | --- |
| Factory web | Cloud SQL Client เฉพาะ instance ผ่าน platform_admin_app และ runtime login เลือกตามทะเบียน มี secretmanager.versions.access เฉพาะกลุ่ม secret runtime และ secret เว็บที่จำเป็น ห้ามเข้าถึง Job, schema owner หรือ bootstrap มีสิทธิ์อ่าน/สร้าง object ตามโมดูลที่ใช้งานและ mint ID token ของ fh ที่อนุญาตสำหรับส่ง event |
| Provisioning Job | Cloud SQL Client และ access เฉพาะสอง secret ของ Job ที่แยกกัน ใช้ platform_provisioning_worker_login และ platform_schema_provisioner_login แบบ SET ROLE เดิม มี firebaseauth.users.get เฉพาะโปรเจกต์กลาง ตรวจ UID และบัญชีที่ยืนยันแล้ว ไม่ต้องมีสิทธิ์สร้างผู้ใช้บริหารแพลตฟอร์ม |
| Provisioning Job ใน project เก็บ runtime secrets | secretmanager.secrets.create, secretmanager.secrets.get, secretmanager.versions.list, secretmanager.versions.add และ secretmanager.versions.access จำกัด project สร้างแยกและ resource prefix สำหรับสิทธิ์ระดับ secret ที่รองรับ ไม่ให้ลบ ทำลาย หรือแก้นโยบาย |
| Provisioning Job สำหรับการเชื่อมต่อ | iam.serviceAccounts.create และ iam.serviceAccounts.get ในสอง project ที่แยกไว้ ตรวจข้อจำกัดการสร้างและ quota ล่วงหน้า ให้ iam.serviceAccounts.getOpenIdToken เฉพาะ fh ที่ใช้เรียก Hub ห้ามใช้สิทธิ์สร้าง key, actAs หรือ access token ทั่วไปเพื่อแทนสิทธิ์นี้ |
| Job และเว็บฝั่ง Storage | storage.buckets.get เมื่อจำเป็นต้องตรวจ bucket, storage.objects.create และ storage.objects.get บน prefix ที่ต้องใช้ ร่วมกับ [Credential Access Boundaries](https://cloud.google.com/iam/docs/downscoping-short-lived-credentials) ไม่ต้องให้ลบหรือเขียนทับทั้ง bucket |
| Hub และ Outbox Job | ใช้ iam.serviceAccounts.getOpenIdToken เฉพาะ hf ที่ส่งไป Factory, aud ตรง platform origin และ connection ที่ผ่านการอนุมัติ Outbox ใช้บัญชีฐานแบบอ่านเฉพาะ connection และ factory กับ secret DATABASE_URL ของ Job เท่านั้น ตรวจสิทธิ์ Cloud Run Invoker เฉพาะปลายทางถ้าใช้ IAM ที่ชั้นบริการ |
| Scheduler | แยกบัญชีต่อ Job ใช้ run.jobs.run เฉพาะ Job ของตน ไม่มี run.jobs.runWithOverrides ไม่มี secret, SQL หรือสิทธิ์ deploy ผู้ทำ rotation ต้องแยกสิทธิ์จาก Scheduler |
| ผู้ดูแล release | สิทธิ์สร้าง revision, Job และ Scheduler และผูก service account เฉพาะรายการที่อนุมัติ ตรวจ effective IAM และ audit ก่อนใช้งาน ไม่ใช้ Owner หรือ Editor |

ชื่อสิทธิ์อ้างอิง [Secret Manager](https://cloud.google.com/secret-manager/docs/access-control) และ [IAM](https://cloud.google.com/iam/docs/roles-permissions/iam) ตารางนี้เป็นแผนสำหรับตรวจสอบ ไม่ได้ยืนยัน grants จริงหรือเปลี่ยน IAM

## การสร้างและรับช่วงงาน

- [Worker](../src/server/platform-admin/provisioning/provisioning-worker.ts) รับครั้งละหนึ่งงานจาก registry เดิม งานเว็บไม่มีสิทธิ์เรียกฟังก์ชันจัดเตรียม เช็กทั้งสอง flag, template และความพร้อมก่อนรับงาน ใช้ [ธุรกรรมเดิม](provisioning-job-recovery.md) ตาม manifest เฉพาะฐานที่ยังไม่มี
- [Cloud resources](../src/server/platform-admin/provisioning/cloud-resources.ts) ใช้ ADC และชื่อ secret `projects/<number>/secrets/ionflow-factory_<uuid32>-db` สร้างเฉพาะเมื่อไม่พบ ตรวจ label โรงงานและ job กับ automatic replication ไม่รับทรัพยากรของงานอื่น เก็บ password สุ่ม 32 ไบต์ใน Secret Manager พร้อม UUID และรหัสปฏิบัติการ ไม่มี plaintext ใน SQL ส่งเฉพาะ SCRAM verifier ตามวิธีเดิม ห้ามเปิดการบันทึก bind parameters
- บันทึกคำขอด้วยคู่ job และ previous_ref ใน factory_cloud_operations แยก PREPARE, RESERVE, PIN และ PUBLISH ออกจากค่าลับ [addVersion](https://cloud.google.com/secret-manager/docs/reference/rest/v1/projects.secrets/addVersion) ทำครั้งเดียวหลัง commit การจอง หากคำตอบหาย ใช้ [รายการ version](https://cloud.google.com/secret-manager/docs/reference/rest/v1/projects.secrets.versions/list) หา candidate แล้วอ่านเลขรุ่นนั้นโดยตรงเพื่อตรวจ operation และ UUID ก่อน pin การใช้จริงอ่านเฉพาะ reference ในทะเบียน ปฏิเสธ latest, รุ่นศูนย์, project หรือ UUID ผิด และชื่อที่ response ส่งกลับไม่ตรง
- หาก Worker หยุดหลังจองแต่ก่อนส่ง หรือไม่พบหลักฐานว่าการเพิ่ม version สำเร็จ ห้ามส่ง addVersion ซ้ำโดยเดา ระบบลองตรวจซ้ำตามเพดานงานแล้วหยุดอย่างปลอดภัย ให้ตรวจ audit ของ Secret Manager, operation และเวลาที่จอง ถ้าไม่พบ version ตรงกันให้หยุดและจัดทำ forward fix ที่ได้รับอนุมัติ ไม่มีการรีเซ็ตงานหรือสร้าง secret สำรองโดยพลการ
- หลังตรวจ Firebase, login จริงและ membership ใช้ marker ใน private bucket พร้อมเงื่อนไขห้ามเขียนทับ หลัง ACTIVE และมีคำสั่งเชื่อม Hub จึงสร้าง [service accounts](https://cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts/create) hf และ fh ตาม UUID เท่านั้น บัญชีที่มีอยู่ต้องตรง project, email, description และไม่ disabled ตรวจ uniqueId ทั้งคู่ก่อน bind และตรวจซ้ำก่อน CONNECTED หากบัญชีถูกสร้างใหม่แทนของเดิมจะหยุด
- ก่อน ACTIVE ต้องตรวจ marker, bucket, ฐาน, template, secret, Firebase และ membership จริง การรออนุมัติ Hub ไม่เพิ่ม attempt และไม่เปลี่ยนสถานะโรงงาน

## การหมุนรหัสผ่านแบบมีช่วงระงับ

1. สำหรับโรงงานที่ใช้ credential แบบจัดการโดย Worker เท่านั้น ตรวจรุ่นปัจจุบันจาก registry สิทธิ์และ recovery ก่อน ขออนุมัติช่วงระงับ หยุดการรับข้อมูลใหม่และรอธุรกรรมเดิมจบ ใช้การระงับของ Super Admin จาก 0007 การปิดฐานเองหรือแก้ status ตรงไม่เพียงพอ
2. เจ้าหน้าที่ที่ได้รับอนุมัติเรียก Job เดิมด้วย arguments `--rotate-runtime <factory-uuid> <current-version-number>` ใน execution แยก ห้ามส่งรหัสผ่านหรือชื่อ secret ไม่ให้เว็บหรือ Scheduler ส่ง arguments ทับ
3. [rotate-runtime.ts](../src/server/platform-admin/provisioning/rotate-runtime.ts) ตรวจ job ที่จบแล้ว อายุการระงับ และ reference ปัจจุบัน สร้างรุ่นใหม่ ล็อกทะเบียนและ login ตรวจฐานและ role ก่อนเปลี่ยน SCRAM ตรวจ login ใหม่แล้วค่อยเปลี่ยน reference และเพิ่ม audit ในธุรกรรมเดียวกันของ registry หากผล ALTER ไม่แน่นอน ให้รัน arguments เดิมซ้ำ ระบบตรวจ login ด้วย candidate ก่อนเปลี่ยนอีกรอบ ขณะค้างอยู่ trigger ป้องกันเปิดโรงงานกลับ
4. ตรวจ audit FACTORY_CREDENTIAL_ROTATED และ reference ใหม่ก่อนเปิดโรงงานผ่าน Super Admin ตรวจ Dashboard และการเชื่อมต่อ จากนั้นให้ผู้รับผิดชอบปิดรุ่นเก่าตามนโยบายเก็บรักษาและการอนุมัติแยก Job ไม่ disable หรือ destroy version เอง การหมุนรุ่นนี้ไม่ใช่ zero downtime ห้ามย้อน reference อย่างเดียวเพราะ password ใน PostgreSQL อาจเปลี่ยนแล้ว
5. โรงงานเก่าที่มี reference เลขรุ่นเดิมยังอ่านได้ แม้ payload เก่ามีเพียง UUID และ password การรับ secret เดิมที่ไม่มี label เข้าสู่ automation ต้องตรวจ ownership ก่อน ไม่ยึดทรัพยากรเดิมอัตโนมัติ

## Migration

[0008_factory_cloud_operations.up.sql](../migrations/platform/0008_factory_cloud_operations.up.sql) ต่อจาก 0007 ใช้ platform_bootstrap_admin เฉพาะช่วง migration ที่อนุมัติ ตรวจ instance `ionflow-data-prod:asia-southeast3:ionflow-central-postgres`, database `production`, schema `platform_admin`, server version, history, checksum, ACL, backup, PITR และการทดสอบ restore ก่อนดำเนินการจริง ห้ามใช้ 0001 หรือ 0002 ซ้ำ หยุด Scheduler และตรวจว่าไม่มี RUNNING หรือ PENDING ที่เริ่มงานแล้ว รวมถึงงานรออนุมัติ ตรวจ UUID และ version เดิมก่อน VALIDATE CONSTRAINT เตรียมช่วงสำหรับ lock และ scan ของ config ไม่มีการแก้ข้อมูล Foliar

การตรวจหลังใช้ต้องยืนยัน constraint รับเฉพาะเลขรุ่นและ UUID ที่ตรงกัน ฟังก์ชันและ trigger มี owner ถูกต้อง worker ผ่าน SET ROLE และไม่มีสิทธิ์เขียนตารางโดยตรง เว็บไม่มีสิทธิ์อ่านหรือเรียก cloud operations ทดสอบ suspend, rotation และ recovery บนสำเนาที่อนุญาตก่อนเปิด Job หากล้มเหลวก่อน COMMIT ให้ rollback หลัง COMMIT ให้ผู้ดูแลหยุด Scheduler ของ Jobและรักษาทะเบียนกับ version ไว้เพื่อ forward fix ไม่ย้อนเป็นระบบที่อ่านได้เฉพาะรุ่น 1 หลังมีการหมุนแล้ว

## Job และการเฝ้าระวัง

- ใช้ [Dockerfile.provisioning](../Dockerfile.provisioning), [Cloud Run Job](../deploy/jobs/provisioning.job.json) และ [Scheduler](../deploy/jobs/provisioning.scheduler.json) ฝั่ง Factory ส่วน Hub ใช้ `Dockerfile.outbox` และ `deploy/jobs/outbox.{job,scheduler}.json` ใน checkout Hub แยกจาก image เว็บ ใช้ digest ที่ตรวจแล้วแทน placeholder ทุกตัว ห้ามใส่ secret value ลงไฟล์ ค่า secretKeyRef ใช้ ID และเลขรุ่นของ credential ระดับ Job ไม่ใช้ latest
- ผู้ดูแลตรวจ [Cloud Run v2 TaskTemplate](https://docs.cloud.google.com/run/docs/reference/rest/v2/TaskTemplate) และ [การตั้งเวลา Job](https://cloud.google.com/run/docs/execute/jobs-on-schedule) ใช้ project/region ที่อนุมัติ ใช้ jobId จากส่วนท้าย name ตรวจชื่อ Scheduler แยกกัน ส่ง OAuth POST ไปยัง [jobs.run](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.jobs/run) ด้วย body ว่างแบบ JSON ห้าม overrides การตอบรับของ API ยืนยันเพียงเริ่ม execution ต้องตรวจผล execution ด้วย
- Provisioning ใช้ 1 task, timeout 600 วินาที, maxRetries 0 ต่อ execution รอบเวลาหนึ่งนาที heartbeat แบบตรวจ job, attempt และ step เมื่อเข้าขั้นและต่อ lease เมื่อ ADVANCE อายุ lease 720 วินาที ยาวกว่า task จึงไม่ต้องมี timer ต่ออายุงานที่ค้าง รับช่วงหลังหมด lease โดยไม่ซ้ำ migration จำกัด 3 attempts ที่ registry
- Hub ใช้ 1 task, timeout 900 วินาที ขนานไม่เกิน 4 โรงงาน HTTP 55 วินาทีต่อโรงงาน lease 60 วินาทีต่อ event ตรวจขนาด backlog และเวลาทั้งรอบก่อนเลือกความถี่จริง หากรอบยาวกว่าช่วงเวลา ให้ตรวจการซ้อนและความครอบคลุมโรงงานท้ายรายการก่อนเปิดใช้งาน
- ปิด scheduler ไว้จนผ่าน Part 4 และผู้ใช้อนุมัติ ตรวจ BLOCKED, DEFERRED, FAILED, lease หมดอายุ, รออนุมัตินาน, การหมุนค้าง, failedFactories และอายุ event เก่าสุด เก็บเฉพาะรหัสงานและผลลัพธ์ ไม่มี token, password, SQL parameter หรือ response body ใน log หากผิดปกติหยุดรอบใหม่ก่อน ตรวจงานที่ทำไปแล้วและรักษาคิวเดิมตาม [outbox recovery](outbox-recovery.md)

## หลักฐานในเครื่อง

PASS Factory 20 จาก runner PostgreSQL รวมรายการแม่ และ 5 จากตัวตรวจ Job และ socket ส่วน Hub 17 จาก jiti ทดสอบ ack หายหลังสร้าง secret, เพิ่ม version และสร้างบัญชี, การเปลี่ยน uniqueId, บัญชี disabled, label ต่างโรงงาน, stale heartbeat, การถอน Firebase และการกู้คืนหลัง ALTER สำเร็จแต่ขาดคำตอบ ตัวตรวจ config ใช้ parser ของ Hub กับค่าทดสอบ ตรวจ TypeScript และ ESLint เฉพาะส่วนผ่าน CLI เมื่อปิด flag รายงาน DISABLED และ Hub visited=0

PostgreSQL เป็นฐานชั่วคราวกับ registry fixture และบัญชีจริงในเครื่อง ส่วน Firebase, Secret Manager, IAM, GCS, OIDC, HTTP และ Prisma ในชุดทดสอบเป็นตัวจำลอง NOT RUN สำหรับ Cloud จริง, การ build image และ Production Build ไม่มีการ deploy หรือแก้ IAM

เริ่มแต่ละบรรทัดจาก Factory root ใน PowerShell

```powershell
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; $env:PG18_BIN='C:\Program Files\PostgreSQL\18\bin'; node --conditions=react-server --experimental-strip-types --experimental-test-module-mocks --test --test-skip-pattern='real logins cannot read|read-only checks never create|rejects a shared privileged|late migration failure|pre-commit drift|connection lost before COMMIT|lost COMMIT reply|unavailable reconciliation|two concurrent calls|partial objects and unexpected|retry refuses history' scripts/provisioning-worker.postgres.test.mjs scripts/factory-gateway.postgres.test.mjs
$env:SALES_HUB_CHECKOUT=(Resolve-Path ../ionflow-sales-hub).Path; node --conditions=react-server --experimental-strip-types --test --test-isolation=none scripts/cloud-jobs.unit.test.mjs scripts/job-database.unit.test.mjs
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-outbox.unit.test.ts
Set-Location ../ionflow-sales-hub; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/factory-events.unit.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node node_modules/jiti/lib/jiti-cli.mjs scripts/platform-factories.unit.test.ts
$env:FACTORY_SERVICES_ENABLED='false'; $env:FACTORY_PROVISIONING_ENABLED='false'; node --conditions=react-server --experimental-strip-types scripts/run-provisioning.mjs
Set-Location ../ionflow-sales-hub; $env:FACTORY_SERVICES_ENABLED='false'; $env:JITI_FS_CACHE='false'; node node_modules/jiti/lib/jiti-cli.mjs scripts/recover-platform-outbox.ts
node -e 'const ts=require("typescript"), c=ts.readConfigFile("tsconfig.json",ts.sys.readFile).config, options=ts.convertCompilerOptionsFromJson(c.compilerOptions,process.cwd()).options; const p=ts.createProgram(process.argv.slice(1),{...options,incremental:false}); const d=ts.getPreEmitDiagnostics(p); console.log(ts.formatDiagnostics(d,{getCurrentDirectory:process.cwd,getCanonicalFileName:x=>x,getNewLine:()=>"\n"})); process.exitCode=d.length?1:0' src/server/platform-admin/provisioning/provisioning-worker.ts src/server/platform-admin/provisioning/rotate-runtime.ts src/server/factory-runtime/admin.ts
node node_modules/eslint/bin/eslint.js scripts/run-provisioning.mjs scripts/cloud-jobs.unit.test.mjs scripts/fixtures/cloud-automation.mjs scripts/fixtures/cloud-resources.mjs src/server/factory-runtime/secret.ts src/server/factory-runtime/admin.ts src/server/platform-admin/provisioning/cloud-resources.ts src/server/platform-admin/provisioning/rotate-runtime.ts src/server/platform-admin/provisioning/runtime-access.ts src/server/platform-admin/provisioning/provisioning-worker.ts src/server/platform-admin/provisioning/factory-services.ts src/server/platform-admin/provisioning/job-identity.ts scripts/fixtures/job-identities.mjs scripts/provisioning-worker.postgres.test.mjs
```
