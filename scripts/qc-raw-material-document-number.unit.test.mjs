import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
const read = path => readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
const dataUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const transpile = source => ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const contractUrl = dataUrl(transpile(read("src/lib/document-number/contract.ts")));
const authUrl = dataUrl(transpile(read("src/server/auth/auth-service.ts")).replace(/import ["']server-only["'];?/,""));
const accessUrl = dataUrl('export function getFactoryDatabasePool(){throw new Error("Unexpected live database access");}');
const service = await import(dataUrl(transpile(read("src/server/document-number/service.ts"))
  .replace(/import ["']server-only["'];?/,"")
  .replace(/(["'])\.\.\/auth\/access-repository\.ts\1/,JSON.stringify(accessUrl))
  .replace(/(["'])\.\.\/auth\/auth-service\.ts\1/,JSON.stringify(authUrl))
  .replace(/(["'])\.\.\/\.\.\/lib\/document-number\/contract\.ts\1/,JSON.stringify(contractUrl))));
const user = {id:"12",firebaseUid:"test",email:"test@example.invalid",displayName:"QC",roles:["factory_admin"],modules:["qc_raw_material"]};
const reservationId = "01234567-89ab-4cde-8fab-0123456789ab";
const documentId = "01234567-89ab-4cde-8fab-0123456789ac";
const input = {reservationId,documentId,date:"2026-12-04",documentNo:"QA-FF202612001"};
const reservation = {id:reservationId,prefix:"QA-",sequence:1,year_format:"YYYY",sequence_digits:3,warehouse_code:"C2-FF"};
function fakeTx({missing=false,collision=false,expired=false}={}) {
  const calls=[];
  return {calls, async query(sql,values) {
    calls.push({sql,values});
    if(sql.includes("pg_advisory_xact_lock")) return [];
    if(sql.includes("FOR UPDATE")) return missing||values[0]!==reservationId||values[2]!==user.id||values[3]!==input.documentNo||values[4]!==input.date?[]:[reservation];
    if(sql.includes("m_qc_receiving_sheet")) return collision?[{"?column?":1}]:[];
    if(sql.startsWith("UPDATE")) return expired?[]:[{id:reservationId}];
    throw new Error(`Unexpected SQL: ${sql}`);
  }};
}
test("QC numbering requires module access and the existing administrator role",async()=>{
  const tx=fakeTx();
  for(const denied of [{...user,roles:[]},{...user,modules:[]}]) {
    await assert.rejects(service.consumePaperNumber(tx,denied,input),{status:403});
    await assert.rejects(service.readNumberState(denied,"qc_raw_material",undefined,undefined,{query(){throw new Error("Unexpected query");}}),{status:403});
    await assert.rejects(service.reserveNumber(denied,"qc_raw_material",{},()=>{throw new Error("Unexpected connection");}),{status:403});
  }
  assert.equal(tx.calls.length,0);
});
test("QC consumes a matching reservation under the same type lock, checking both live and archived tables",async()=>{
  const tx=fakeTx();
  await service.consumePaperNumber(tx,user,input);
  assert.match(tx.calls[0].sql,/pg_advisory_xact_lock/);
  assert.deepEqual(tx.calls[0].values,["qc_raw_material"]);
  assert.deepEqual(tx.calls[1].values,[reservationId,"qc_raw_material",user.id,input.documentNo,input.date]);
  assert.match(tx.calls[1].sql,/expires_at>clock_timestamp\(\).*FOR UPDATE/);
  assert.match(tx.calls[2].sql,/m_qc_receiving_sheet/);
  assert.match(tx.calls[2].sql,/m_qc_raw_material/);
  assert.doesNotMatch(tx.calls[2].sql,/archived_at/);
  assert.deepEqual(tx.calls[3].values,[reservationId,documentId]);
  assert.match(tx.calls[3].sql,/RETURNING id/);
});
test("QC rejects missing, foreign, expired, changed and colliding reservations",async()=>{
  for(const [changes,options] of [[{reservationId:undefined},{}],[{date:"2026-12-05"},{}],[{documentNo:"QA-OTHER"},{}],[{},{missing:true}],[{},{collision:true}]]) {
    const tx=fakeTx(options);
    await assert.rejects(service.consumePaperNumber(tx,user,{...input,...changes}),{status:409});
    assert.ok(!tx.calls.some(c=>c.sql.startsWith("UPDATE")));
  }
  await assert.rejects(service.consumePaperNumber(fakeTx(),{...user,id:"99"},input),{status:409});
  await assert.rejects(service.consumePaperNumber(fakeTx({expired:true}),user,input),{status:409});
});
test("QC paper keeps the existing write transaction and saved numbers; generator is shared with NC",()=>{
  const repo=read("src/server/raw-material-inspections/paper-repository.ts");
  const ui=read("src/features/raw-material-inspections/raw-material-paper-workspace.tsx");
  const route=read("app/api/qc-raw-material-paper/route.ts");
  assert.match(repo,/createPaperRecord[\s\S]*?getDevelopmentDatabase\(\)\.write\(async tx[\s\S]*?consumePaperNumber\(tx,[\s\S]*?INSERT INTO \$\{HEADER\}[\s\S]*?saveLines\(tx,[\s\S]*?audit\(tx,/);
  assert.match(repo,/input\.number !== before\.number/);
  assert.match(route,/createPaperRecord\(input,actor,body\.numberReservationId\)/);
  assert.match(ui,/<DocumentNumberGeneratorDialog type="qc_raw_material"/);
  assert.match(ui,/สร้างเลขที่เอกสาร/);
  assert.match(read("src/components/factory/document-number-generator.tsx"),/settingsInitiallyOpen=\{type === "qc_raw_material" \|\| type === "sample_submission_log" \|\| type === "qc_product_weight_check"\}/);
  assert.match(ui,/setReservation\(null\); setNumber\(""\)/);
  assert.match(ui,/numberReservationId: reservation\?\.id/);
});
