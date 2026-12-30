# การเตรียมเผยแพร่

**ก่อนใช้ Worker รุ่นนี้** ตรวจ [0009 และ recovery](release-verification.md) แล้วหยุดตัวเรียก Worker รุ่นเก่าไว้จนยืนยันว่ารุ่นใหม่ใช้ API ของ 0009 การคืน Worker รุ่นเก่าต้องตรวจฐานที่เข้ากันได้ก่อน ห้ามรัน 0003–0008 ซ้ำ

การเชื่อม Hub ภายหลังต้องกำหนด FACTORY_HUB_CALLER_PROJECT และ FACTORY_EVENT_CALLER_PROJECT คนละโครงการ พร้อมตรวจ FACTORY_PLATFORM_ORIGIN และ FACTORY_SALES_HUB_ORIGIN ตรงกับ allowlist และ OIDC ทั้งสองฝั่ง [คำสั่งเชื่อมต่อ](factory-services.md) ใช้ Job ที่มี configuration และสิทธิ์อนุมัติแยกแล้วเท่านั้น ไม่ใช้คำสั่งสร้าง Job ซ้ำ

การเผยแพร่แอปอยู่ในความดูแลของผู้ใช้ ตรวจ [สถานะ](STATUS.md) ก่อนวางแผน เอกสารนี้ไม่ได้อนุมัติให้ deploy

ก่อนเตรียม revision ให้ตรวจ [ผล Part 4 และเงื่อนไขหยุด](release-verification.md) รวมการอนุมัติ template, เมนู Foliar, สิทธิ์และหลักฐานกู้คืน แยกการเปิดตัวรับ Hub ออกจากการส่ง event และคง Job หยุดไว้จนกว่าจะตรวจความเข้ากันได้ครบ

## เว็บ

[Dockerfile](../Dockerfile) สร้าง Next.js standalone คัดลอก static และ public เข้า runtime Node.js 24 แล้วรัน `node server.js` ด้วยผู้ใช้ `node` ที่พอร์ตเริ่มต้น 8080 ตรวจการเลือก proxy กับ Cloud SQL socket ตาม [เป้าหมายฐานข้อมูล](DATABASE.md) แยกจากการทดสอบในเครื่อง

## Cloud Run Job และ Scheduler

ดู [คู่มือ Part 3](cloud-automation.md) และ [Job](../deploy/jobs/provisioning.job.json), [Scheduler](../deploy/jobs/provisioning.scheduler.json) กับ [Dockerfile เฉพาะ Worker](../Dockerfile.provisioning) แยกจาก image เว็บ ค่า placeholder ต้องผ่านการตรวจและอนุมัติก่อนใช้ ฝั่ง Hub ใช้ Dockerfile.outbox กับ deploy/jobs/outbox.*.json ใน checkout ของ Hub ทั้งสอง Job ยังไม่ได้ deploy

## ค่าพื้นฐานที่เสนอ

| รายการ | ค่าที่เสนอ ยังไม่ได้ยืนยันใช้งาน |
| --- | --- |
| ชื่อ | `ionflow-factory-provisioner` |
| Project / region | `ionflow-foliar-fertilizer` / `asia-southeast3` |
| ทรัพยากร | 1 task, 1 CPU, 512 MiB |
| เวลาและการลองใหม่ | 10 นาที, retries 0 ส่วน lease 12 นาที มี heartbeat เมื่อเข้าขั้นและจำกัด 3 attempts ใน registry |

เตรียม artifact ของงานให้มี migration ครบ ใช้บัญชีและ secret แยกจากเว็บ จำกัดผู้เรียกงาน ตรวจ log และการปิด connection เมื่อจบงาน

### สร้าง Provisioning Job ครั้งแรกโดยผู้ดูแล

**ยัง BLOCKED** ต้องผ่าน [เงื่อนไข IAM, Credential, Storage และ 0009](cloud-automation.md) กับการอนุมัติ Template ก่อน ใช้ [ตัวเตรียม argument](../scripts/release/provisioning-job.mjs) สำหรับ project และ region ในตาราง อ่าน [แม่แบบ v2](../deploy/jobs/provisioning.job.json) แล้วสร้างรายการ argument ของ CLI ในเครื่องเท่านั้น ห้ามส่งไฟล์ v2 ให้ `jobs replace` หรือใช้ image เว็บแทน Worker ตรวจ `gcloud help` ก่อนใช้ทุกคำสั่ง CLI ที่ตรวจไม่มี dry-run สำหรับ jobs create ไม่สั่ง execute และไม่ผูก Scheduler

1. ใช้ checkout ที่ผ่านการตรวจ บนเครื่องที่มี Docker, Node 24 และเข้าถึง Artifact Registry เดิมด้วยบัญชีที่ได้รับอนุมัติแล้ว ตรวจสิทธิ์เขียน image, สร้าง Job และ actAs เฉพาะ Service Account งาน ตรวจว่าไม่มีผู้ใช้อื่นใช้ Job เป็นช่องทางอ่านรหัส

```powershell
gcloud help artifacts docker images describe
gcloud help run jobs create
gcloud help run jobs describe
$image = 'asia-southeast3-docker.pkg.dev/ionflow-foliar-fertilizer/factory-platform-images/ionflow-factory-provisioner'
$tag = Read-Host 'Release tag'
if ($tag -notmatch '^[a-z0-9][a-z0-9._-]{0,100}$' -or $tag -eq 'latest') { throw 'Invalid release tag' }
docker build --platform linux/amd64 -f Dockerfile.provisioning -t "${image}:$tag" .
if ($LASTEXITCODE) { throw 'Image build failed' }
docker push "${image}:$tag"
if ($LASTEXITCODE) { throw 'Push failed' }
gcloud artifacts docker images describe "${image}:$tag" --project=ionflow-foliar-fertilizer
if ($LASTEXITCODE) { throw 'Image not verified' }
```

2. เทียบ digest ที่ push กับ registry และหลักฐาน review ป้อนเฉพาะ metadata ห้ามป้อนรหัสผ่าน ใช้ version ตัวเลขสถานะ ENABLED ที่ทดสอบ login แล้ว สำหรับการเปิดโรงงานอย่างเดียว ให้เว้นตัวแปร caller ทั้งสองใน shell นี้ ตรวจ preview ว่าไม่มีค่า origin หรือ caller ของ Hub

```powershell
$env:IMAGE_DIGEST = Read-Host 'Reviewed SHA-256 (64 lowercase hex characters only)'
$env:PROVISIONING_DB_PASSWORD_VERSION = Read-Host 'Worker secret version number'
$env:SCHEMA_PROVISIONER_DB_PASSWORD_VERSION = Read-Host 'Provisioner secret version number'
if ($null -ne $env:FACTORY_HUB_CALLER_PROJECT -or $null -ne $env:FACTORY_EVENT_CALLER_PROJECT) { throw "Use a clean shell for activation only" }
$jobArgs = $null
$preview = node scripts/release/provisioning-job.mjs
if ($LASTEXITCODE) { throw 'Job configuration blocked' }
$jobArgs = @($preview | ConvertFrom-Json)
$jobArgs
```

3. ตรวจผลใน PowerShell เดิมก่อนสั่งจริง ต้องเป็น create ของ Job ใหม่เท่านั้น สอง flags เป็น false และมีเพียงสอง secret references ไม่มี Session Key, bootstrap หรือค่ารหัส ถ้ามี Job เดิมให้หยุดตรวจ config ก่อน ห้ามเขียนทับ

```powershell
if (!$jobArgs -or $jobArgs.Count -ne 17 -or ($jobArgs[0..3] -join ' ') -ne 'run jobs create ionflow-factory-provisioner') { throw 'Invalid preview' }
gcloud @jobArgs
if ($LASTEXITCODE) { throw 'Create failed, inspect before retry' }
gcloud run jobs describe ionflow-factory-provisioner --project=ionflow-foliar-fertilizer --region=asia-southeast3 --format='yaml(metadata.name,spec.template.spec.taskCount,spec.template.spec.parallelism,spec.template.spec.template.spec.serviceAccountName,spec.template.spec.template.spec.timeoutSeconds,spec.template.spec.template.spec.maxRetries,spec.template.spec.template.spec.containers.image)'
```

การสร้าง Job ที่ปิด flags ไม่เปลี่ยนสถานะ BIO-01 ขั้นตอนนี้สิ้นสุดก่อนเปิด flags, trigger และ execution

## ก่อนเปิด worker

1. ตรวจสิทธิ์ เป้าหมาย migration ประวัติการเปลี่ยนแปลง และความพร้อมกู้คืนตาม [กฎโครงการ](../AGENTS.md)
2. ตรวจคิว สิทธิ์หลัง migration และการกู้คืนเมื่อ worker หมดเวลา ตาม [คู่มือกู้คืนงาน](provisioning-job-recovery.md)
3. ตรวจผล [การทดสอบ](TESTING.md) และการอนุมัติเทมเพลตตาม [แผนงาน](ROADMAP.md) หากหลักฐานยังไม่ครบให้คงการปิด provisioning
