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
const kinds = ["sample_submission_log", "qc_product_weight_check", "sample_submissions", "qc_organic_fertilizer"];
const prefixes = ["SA-", "QC-W-", "SS-", "QC-OF-"];
const date = "2026-12-04";
const reservationId = "01234567-89ab-4cde-8fab-0123456789ab";
const documentId = "01234567-89ab-4cde-8fab-0123456789ac";
const user = {id:"12",roles:[],modules:kinds};
for (const [index, kind] of kinds.entries()) {
  const prefix = prefixes[index];
  const input = {reservationId,documentId,date,documentNo:`${prefix}FF202612001`};
  const reservation = {id:reservationId,prefix,sequence:1,year_format:"YYYY",sequence_digits:3,warehouse_code:"C2-FF"};
  function database({collision=false,expired=false}={}) {
    const calls=[];
    return {calls, async query(sql,values) {
      calls.push({sql,values});
      if(sql.includes("FOR UPDATE")) return {rows: !expired && values[0]===reservationId && values[1]===kind && values[2]===user.id && values[3]===input.documentNo && values[4]===date ? [reservation] : []};
      if(sql.includes("qc_documents")) return {rows:collision?[{exists:1}]:[]};
      if(sql.startsWith("UPDATE")) return {rows:[{id:reservationId}]};
      throw new Error(`Unexpected SQL: ${sql}`);
    }};
  }
  test(`${kind}: verifies owner, date, kind and number; includes deleted documents`,async()=>{
    const db=database();
    await service.consumeNumber(db,user,kind,input);
    assert.deepEqual(db.calls[0].values,[reservationId,kind,user.id,input.documentNo,date]);
    assert.match(db.calls[0].sql,/expires_at>clock_timestamp\(\).*FOR UPDATE/);
    assert.deepEqual(db.calls[1].values,[kind,input.documentNo]);
    assert.doesNotMatch(db.calls[1].sql,/deleted_at/);
    assert.deepEqual(db.calls[2].values,[reservationId,documentId]);
    for(const [actor,changes,options] of [[user,{reservationId:undefined},{}],[user,{date:"2026-12-05"},{}],[user,{documentNo:"OTHER"},{}],[{...user,id:"99"},{},{}],[user,{}, {expired:true}],[user,{}, {collision:true}]]) {
      const rejected=database(options);
      await assert.rejects(service.consumeNumber(rejected,actor,kind,{...input,...changes}),{status:409});
      assert.ok(!rejected.calls.some(call=>call.sql.startsWith("UPDATE")));
    }
    const wrongType=database();
    await assert.rejects(service.consumeNumber(wrongType,user,kinds.find(value=>value!==kind),input),{status:409});
    assert.ok(!wrongType.calls.some(call=>call.sql.startsWith("UPDATE")));
    await assert.rejects(service.consumeNumber(database(),{...user,modules:[]},kind,input),{status:403});
  });
  test(`${kind}: monthly counter and legacy collision query use only this kind`,async()=>{
    const calls=[];
    const db={async query(sql,values){
      calls.push({sql,values});
      if(sql.includes("document_number_settings")) return {rows:[{prefix,year_format:"YYYY",sequence_digits:3,use_warehouse_code:false}]};
      if(sql.includes("settings_masters")) return {rows:[]};
      if(sql.includes("document_number_counters")) return {rows:[{last_seq:index+2}]};
      if(sql.includes("qc_documents")) return {rows:[]};
      if(sql.includes("document_number_reservations")) return {rows:[]};
      throw new Error(sql);
    }};
    const state=await service.readNumberState(user,kind,date,prefix,db);
    assert.equal(state.preview.sequence,index+3);
    assert.deepEqual(calls.find(c=>c.sql.includes("document_number_counters")).values,[kind,"202612"]);
    assert.equal(calls.find(c=>c.sql.includes("qc_documents")).values[0],kind);
  });
}
test("attachment request carries reservation for new documents and omits it for edits",async()=>{
  const contract=dataUrl(transpile(read("src/features/sample_submission_log/submission_log_attachment_contract.ts")));
  const client=await import(dataUrl(transpile(read("src/features/sample_submission_log/submission_log_attachment_client.ts")).replace(/(["'])\.\/submission_log_attachment_contract\1/,JSON.stringify(contract))));
  const file=new File(["%PDF-1.7"],"test.pdf",{type:"application/pdf"});
  for(const attachments of [[],[{id:documentId,name:file.name,mime:file.type,size:file.size,file}]]) {
    const body=await client.prepareSampleLogAttachments({id:"",attachments},null,reservationId);
    assert.equal(body.numberReservationId,reservationId);
    assert.equal(body.files.length,attachments.length);
    assert.deepEqual(body.document.attachments,attachments.map(a=>a.id));
  }
  assert.ok(!Object.hasOwn(await client.prepareSampleLogAttachments({id:documentId,attachments:[]},1),"numberReservationId"));
  assert.match(read("app/api/sample-submission-log/attachments/route.ts"),/writeQcDocument\(user,"sample_submission_log",\{ action, document, version, numberReservationId \}/);
});
test("shared persistence keeps reservation consumption in document transaction",()=>{
  const source=read("src/server/qc-documents.ts");
  assert.match(source,/BEGIN[\s\S]*?pg_advisory_xact_lock[\s\S]*?consumeNumber\(client, user, kind[\s\S]*?prepareSampleLogAttachments\(client[\s\S]*?INSERT INTO foliar_fertilizer.qc_documents[\s\S]*?COMMIT[\s\S]*?ROLLBACK/);
  assert.match(source,/saved.doc_no !== previous.payload.doc_no/);
});
