# Company and Factory Foundation • Phase 1

ตรวจและใช้ 0030_company_factory_foundation.up.sql เมื่อ 12 ธันวาคม 2569 ที่ ionflow-data-prod:asia-southeast3:ionflow-central-postgres ฐาน production เฉพาะ schema foliar_fertilizer บน PostgreSQL 18.7 ค่า SHA-256 ของไฟล์ที่ใช้คือ `c75bb56983e8233676b7899952c44367b9ff51eebf61fffb20fe659a8cbbcec8` ผลจาก Git และประวัติการติดตั้งฐานข้อมูลเป็นคนละส่วนกัน

## ขอบเขต

- companies.id และ factories.id ใช้ UUID ที่สร้างครั้งเดียวเมื่อ insert เท่านั้น การเปลี่ยน code ไม่ควรเปลี่ยน id
- code แต่ละตาราง unique ทั้งทะเบียน ใช้ A–Z, 0–9 ตามด้วย A–Z, 0–9, _ หรือ - ได้ ใช้ normalizeRegistryCode ตัดช่องว่างรอบนอกและแปลงเป็นตัวใหญ่ก่อน lookup หรือก่อนการเขียนในอนาคต ฐานปฏิเสธค่าที่ไม่ canonical แม้เขียน SQL โดยตรง
- บริษัทเริ่ม INACTIVE โรงงานเริ่ม DRAFT การอ่านสถานะจาก repository ไม่ได้ให้สิทธิ์ใช้งาน ผู้เขียนในอนาคตต้องรักษา updated_at เอง ไม่มี API เขียน ไม่มีการเปิดโรงงาน ไม่มี backfill
- ไม่ seed จากหัวเอกสารหรือ W1-FF ต้องมีแหล่งยืนยันชื่อและรหัสภายในของทั้งคู่ก่อน ควรใช้ seed แยกที่ตรวจรหัสกับเจ้าของเดิมและรักษา UUID เดิมเมื่อรันซ้ำ หากไม่ตรงให้หยุด

## หลักฐาน preflight และ postflight

ตรวจ branch main ที่ 54d14eeebe15509c56247eb534488fcf07c6715c, ตัวแปรจริงของ local proxy, PID ที่ฟัง 127.0.0.1:5433 และผลเทียบชื่อ instance ใน command line โดยไม่แสดง credentials ตรวจ backup อัตโนมัติสำเร็จ ID 1797008400000 และเปิด PITR ก่อนใช้ migration ไม่ได้ทดลอง restore ระบบจริง

ใน schema นี้ไม่พบ migration ledger ยืนยัน applied history แบบลำดับหรือ checksum ย้อนหลังไม่ได้ จึงตรวจสถานะวัตถุตามแนวทาง runner เดิม เทียบรายชื่อ 59 ตารางกับ 34 up migrations โดยใช้ mapping ของ scripts/migrate-0006-0009.mjs สำหรับ legacy 0007 ตรวจพบตาราง ดัชนี และการตั้งค่าเลขเอกสารของ 0029 ไม่พบ registry เดิมหรือเลข 0030 ในไฟล์และประวัติ branch ที่ตรวจได้ ไม่เปลี่ยนชื่อหรือประวัติ migration

ก่อนรัน 59 ตาราง 490 คอลัมน์ หลังรัน 61 ตาราง 503 คอลัมน์ ทั้งสองตารางใหม่ว่าง ตรวจความตรงกันของ OID, relfilenode, ACL, column metadata, constraint และ index definitions ของ 59 ตารางเดิม ไม่ใช่การเปรียบเทียบแถวธุรกิจหรือสำเนาข้อมูล production ชื่อและสิทธิ์เจ้าของเดิมตรงกัน เจ้าของคือ foliar_fertilizer_owner ส่วน foliar_fertilizer_app มี SELECT บนทะเบียนทั้งสอง ไม่มีสิทธิ์เขียน ตรวจอ่านผ่าน repository ทั้ง 5 methods ได้

## คำสั่ง migration ที่ใช้จากราก repository

คำสั่ง apply ต่อไปนี้บันทึกเพื่อการตรวจสอบเท่านั้น รันสำเร็จแล้ว ห้ามใช้ซ้ำ หากตรวจสภาพปัจจุบันให้ใช้ --check เท่านั้น ตัว runner ไม่ได้เชื่อม Google API เพื่อตรวจ backup หรือ process ของ proxy เอง ผู้ดำเนินการต้องยืนยันผลล่าสุดก่อนระบุ flag ทุกครั้ง

```powershell
gcloud sql instances describe ionflow-central-postgres --project=ionflow-data-prod --format="json(connectionName,state,databaseVersion,settings.backupConfiguration.enabled,settings.backupConfiguration.pointInTimeRecoveryEnabled,earliestRecoveryTime)"; gcloud sql backups list --instance=ionflow-central-postgres --project=ionflow-data-prod --limit=3 --format="table(id,status,type,endTime)"
node --env-file=.env.local scripts/migrate-company-factory-foundation.mjs --check
node --env-file=.env.local scripts/migrate-company-factory-foundation.mjs --apply --confirm-instance=ionflow-data-prod:asia-southeast3:ionflow-central-postgres --backup-verified
node --env-file=.env.local scripts/migrate-company-factory-foundation.mjs --check
```

## การทดสอบเฉพาะขอบเขต

Node v24.21.0 ใช้ test selector เป็นชื่อไฟล์ตรงตัว ไม่มีการข้ามข้อทดสอบ Unit 22/22 และ integration 16/16 ผ่านบน PostgreSQL 18 ชั่วคราวในเครื่อง ไม่รันชุด identity-access ที่มี baseline failure 45 กับ 43 จาก Phase 0 ซ้ำ เพราะไม่ได้แก้ navigation หรือ seed module

```powershell
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-foundation.unit.test.mjs scripts/factory-authorization.unit.test.mjs scripts/factory-database.unit.test.mjs
node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --strict --target ES2022 --module esnext --moduleResolution bundler --allowImportingTsExtensions --skipLibCheck --esModuleInterop --types node src/server/factories/repository.ts
node_modules/.bin/eslint.cmd src/server/factories/repository.ts scripts/factory-foundation.unit.test.mjs scripts/factory-foundation.integration.test.mjs scripts/migrate-company-factory-foundation.mjs
```

การทดสอบฐานใช้ process PowerShell แยกและไดเรกทอรีชั่วคราวใหม่ทุกครั้ง ชื่อ production ใน fixture ใช้เพื่อทดสอบ guard ของ SQL บน cluster ชั่วคราวเท่านั้น ห้ามตั้งค่าพอร์ตนี้ไปยัง proxy และห้ามใช้ credentials ของระบบกลาง

```powershell
$ErrorActionPreference='Stop'
$bin='C:/Program Files/PostgreSQL/18/bin'
$dir = Join-Path ([IO.Path]::GetTempPath()) ('registry-test-' + [guid]::NewGuid().ToString())
$env:PGPASSWORD=[guid]::NewGuid().ToString()
$env:PGHOST='127.0.0.1'
$env:PGPORT='59637'
$env:PGUSER='foliar_fertilizer_owner'
$env:PGDATABASE='production'
$pwfile = New-TemporaryFile
Set-Content -LiteralPath $pwfile.FullName -Value $env:PGPASSWORD -Encoding ascii
try { & "$bin/initdb.exe" -D $dir -U $env:PGUSER -A scram-sha-256 --pwfile=$($pwfile.FullName) --locale=C --encoding=UTF8 --no-sync } finally { Remove-Item -LiteralPath $pwfile.FullName }
if ($LASTEXITCODE) {throw "init failed"}
& "$bin/pg_ctl.exe" -D $dir -l "$dir/server.log" -o "-h 127.0.0.1 -p 59637" -w start
if ($LASTEXITCODE) { Get-Content "$dir/server.log"; throw "start failed" }
try {
& "$bin/createdb.exe" production
if ($LASTEXITCODE) {throw "db failed"}
$env:REGISTRY_TEST_PGDATA=$dir
$env:REGISTRY_TEST_PASSWORD=$env:PGPASSWORD
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-foundation.integration.test.mjs
if ($LASTEXITCODE) {throw "integration failed"}
} finally {
& "$bin/pg_ctl.exe" -D $dir -m fast -w stop
if ($LASTEXITCODE -eq 0 -and (Split-Path $dir -Leaf) -match '^registry-test-[a-f0-9-]{36}$' -and (Split-Path (Resolve-Path $dir).Path -Parent) -eq [IO.Path]::GetTempPath().TrimEnd('\')) {Remove-Item -LiteralPath $dir -Recurse -Force}
Write-Output "Fixture remaining: $(Test-Path -LiteralPath $dir)"
}
```

## Rollback และ forward-fix

- ก่อน commit หากคำสั่งใดผิดพลาดให้ ROLLBACK ที่ client เดิม ตรวจ schema อีกครั้ง การทดสอบ fixture บังคับให้ล้มเหลวก่อน commit และยืนยันว่าไม่มีทั้งสองตารางหลงเหลือ
- หาก connection ขาดขณะ commit ให้ตรวจ --check และ catalog ก่อนตัดสินใจ ห้าม replay อัตโนมัติ กรณีมีเพียงตารางเดียวหรือสิทธิ์ผิด ให้หยุดตรวจสาเหตุ
- หลัง commit ให้คงตารางไว้และคง application เดิมได้เพราะยังไม่มี business module อ้างถึง registry หากต้องแก้ให้ใช้ migration ใหม่หลังตรวจ target, owner, สิทธิ์, backup, dependencies และผลกระทบ ไม่ drop ตารางหรือแก้ไฟล์เก่าที่ใช้แล้ว
- กรณีต้องกู้จริงให้เจ้าของระบบอนุมัติจุดกู้และกระบวนการตรวจเทียบที่ไม่ทับข้อมูลปัจจุบันก่อน ไม่มีการทำ destructive down หรือ restore ใน Phase 1
