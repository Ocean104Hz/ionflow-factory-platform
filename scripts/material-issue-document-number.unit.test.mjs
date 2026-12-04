import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
const access = new URL("../src/server/auth/access-repository.ts", import.meta.url).href;
const database = new URL("../src/server/material-issues/material-issue-database.ts", import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: "data:text/javascript,export%20{}", shortCircuit: true };
  if (context.parentURL?.startsWith("file:") && specifier.startsWith(".")) {
    let url = new URL(specifier, context.parentURL).href;
    if (!url.endsWith(".ts")) url += ".ts";
    if (url === access) return { url: "data:text/javascript,export%20function%20getFactoryDatabasePool()%7Bthrow%20new%20Error('Unexpected%20live%20database')%7D", shortCircuit: true };
    if (url === database) return { url: "data:text/javascript,export%20function%20withMaterialIssueReadTransaction()%7Bthrow%20new%20Error('Unexpected%20live%20database')%7D%3Bexport%20const%20withMaterialIssueWriteTransaction%3DwithMaterialIssueReadTransaction", shortCircuit: true };
    return nextResolve(url, context);
  }
  return nextResolve(specifier, context);
}});
const { consumeMaterialIssueNumber } = await import("../src/server/document-number/service.ts");
const { createMaterialIssue } = await import("../src/server/material-issues/material-issue-repository.ts");
hooks.deregister();
const user = { id: "12", roles: ["factory_admin"], modules: ["material_issues"] };
const input = { reservationId: "01234567-89ab-4cde-8fab-0123456789ab", documentNo: "MI-202612001", date: "2026-12-04", documentId: "01234567-89ab-4cde-8fab-0123456789ac" };
function fake({ missing = false, collision = false } = {}) {
  const calls = [];
  return { calls, async query(sql, values) {
    calls.push({sql,values});
    if (sql.includes("pg_advisory_xact_lock")) return {rows:[]};
    if (sql.includes("FOR UPDATE")) {
      assert.deepEqual(values,[input.reservationId,"material_issues",user.id,input.documentNo,input.date]);
      assert.match(sql,/expires_at>clock_timestamp\(\)/);
      return {rows:missing?[]:[{prefix:"MI-",sequence:1,year_format:"YYYY",sequence_digits:3,warehouse_code:""}]};
    }
    if (sql.includes("SELECT 1 FROM foliar_fertilizer.m_material_issues")) {
      assert.doesNotMatch(sql,/archived_at/);
      return {rows:collision?[{exists:1}]:[]};
    }
    if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return {rows:[{id:input.reservationId}]};
    if (sql.includes("INSERT INTO foliar_fertilizer.m_material_issues")) throw new Error("insert failed");
    throw new Error(`Unexpected SQL: ${sql}`);
  }};
}
test("material issue reservation locks, checks owner/date/expiry and consumes UUID", async()=>{
  const tx=fake(); await consumeMaterialIssueNumber(tx,user,input);
  assert.match(tx.calls[0].sql,/20261125/);
  assert.deepEqual(tx.calls.at(-1).values,[input.reservationId,input.documentId]);
});
test("missing or expired reservation and archived collision reject without consume", async()=>{
  for(const tx of [fake({missing:true}),fake({collision:true})]) {
    await assert.rejects(consumeMaterialIssueNumber(tx,user,input),{status:409});
    assert.ok(!tx.calls.some(c=>c.sql.startsWith("UPDATE")));
  }
});
test("module and admin role required", async()=>{
  for(const actor of [{...user,roles:[]},{...user,modules:[]}]) {
    const tx=fake(); await assert.rejects(consumeMaterialIssueNumber(tx,actor,input),{status:403});
    assert.equal(tx.calls.length,0);
  }
});
test("create consumes before insert using same transaction and UUID portion",async()=>{
  const tx=fake(); let rollback=false;
  const transaction=async work=>{try{return await work(tx);}catch(error){rollback=true;throw error;}};
  const draft={header:{location:"โรงงานกาญ 2",issueDate:input.date},items:[],signers:{}};
  await assert.rejects(createMaterialIssue(draft,input.documentNo,{id:user.id,displayName:"Test"},user,input.reservationId,transaction),/insert failed/);
  const consume=tx.calls.find(c=>c.sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
  const insert=tx.calls.find(c=>c.sql.includes("INSERT INTO foliar_fertilizer.m_material_issues"));
  assert.ok(tx.calls.indexOf(consume)<tx.calls.indexOf(insert));
  assert.equal(insert.values[0],`mi-${consume.values[1]}`);
  assert.ok(rollback);
});

test("form keeps six fields and passes reservation to the create request", async()=>{
  const { readFileSync } = await import("node:fs");
  const header=readFileSync(new URL("../src/features/material-issues/material-issue-header.tsx",import.meta.url),"utf8");
  const workspace=readFileSync(new URL("../src/features/material-issues/material-issue-workspace.tsx",import.meta.url),"utf8");
  assert.match(header,/lg:grid-cols-6/);
  for(const field of ["issueDate","location","productName","quantity","department"]) assert.ok(header.includes(`values.${field}`));
  assert.match(header,/id="issue-document-no"[^\n]*readOnly/);
  assert.match(header,/type="material_issues"/);
  assert.match(workspace,/reservationId: numberReservation\?\.id/);
  assert.match(workspace,/onNumberApply=\{handleNumberApply\}/);
  assert.match(workspace,/numberMatchesDraft\(numberReservation/);
});
