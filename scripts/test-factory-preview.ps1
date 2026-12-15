param([switch]$Browser, [switch]$Interactive, [switch]$Management, [switch]$MasterPilot, [switch]$MasterWorkspace, [switch]$MasterActions, [switch]$Cutover)
$env:TEST_CUTOVER=if ($Cutover) {'1'} else {'0'}
if ($Cutover) { $MasterActions=$true }
$env:TEST_MASTER_ACTIONS=if ($MasterActions) {'1'} else {'0'}
if ($MasterActions) { $MasterWorkspace=$true }
if ($MasterWorkspace -and ($Management -or $MasterPilot)) { throw 'Use one test selector' }
$env:TEST_MASTER_WORKSPACE=if ($MasterWorkspace) {'1'} else {'0'}
if ($MasterPilot -and ($Browser -or $Interactive -or $Management)) { throw 'Master pilot is a standalone database test' }
$env:TEST_MANAGEMENT=if ($Management) {'1'} else {'0'}
$ErrorActionPreference='Stop'
if ($Interactive) { $Browser = $true }
$env:PREVIEW_INTERACTIVE=if ($Interactive) {'1'} else {'0'}
$env:PREVIEW_BROWSER=if ($Browser) {'1'} else {'0'}
if ($Browser) {
  if (!$env:PREVIEW_PLAYWRIGHT -and (Test-Path 'node_modules/.cache/phase3-pw-1591/package')) {
    $env:PREVIEW_PLAYWRIGHT=(Resolve-Path 'node_modules/.cache/phase3-pw-1591/package').Path
  }
  $env:PREVIEW_SHOTS=Join-Path (Get-Location) '.next/phase3-evidence'
}
$env:NODE_ENV='test'
$env:FACTORY_PREVIEW_CLUSTER='preview-'+[guid]::NewGuid().ToString('N')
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
& "$bin/pg_ctl.exe" -D $dir -l "$dir/server.log" -o "-h 127.0.0.1 -p 59637 -c cluster_name=$env:FACTORY_PREVIEW_CLUSTER" -w start
if ($LASTEXITCODE) { throw "start failed for $dir" }
try {
& "$bin/createdb.exe" production
if ($LASTEXITCODE) {throw "db failed"}
$env:REGISTRY_TEST_PGDATA=$dir
$env:REGISTRY_TEST_PASSWORD=$env:PGPASSWORD
if ($MasterPilot) {
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-master-pilot.integration.test.mjs
} else {
node --conditions=react-server --experimental-transform-types --test --test-isolation=none scripts/factory-preview.integration.test.mjs
}
if ($LASTEXITCODE) {throw "integration failed"}
} finally {
& "$bin/pg_ctl.exe" -D $dir -m fast -w stop
if ($LASTEXITCODE -eq 0 -and (Split-Path $dir -Leaf) -match '^registry-test-[a-f0-9-]{36}$' -and (Split-Path (Resolve-Path $dir).Path -Parent) -eq [IO.Path]::GetTempPath().TrimEnd('\')) {Remove-Item -LiteralPath $dir -Recurse -Force}
Write-Output "Fixture remaining: $(Test-Path -LiteralPath $dir)"
}
