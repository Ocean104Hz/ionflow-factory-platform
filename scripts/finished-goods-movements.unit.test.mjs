import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

const ts = createRequire(import.meta.url)("typescript");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function compile(path, imports = {}) {
  const { outputText } = ts.transpileModule(read(path), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, { exports, Response, Buffer, require(id) { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; } });
  return exports;
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const domain = compile("src/features/finished-goods-movements/movement-report-domain.ts");
let numberError = null;
const server = compile("src/server/finished-goods-movements.ts", {
  "server-only": {}, "node:crypto": { randomUUID },
  "./auth/access-repository.ts": { getFactoryDatabasePool() { throw Error("unexpected live database access"); } },
  "./auth/auth-service.ts": { requireFactoryModule(user, key) { if (!user.modules.includes(key)) throw Error("ACCESS_DENIED"); } },
  "./document-number/service.ts": { async consumeNumber(client, actor, type, input) { if (numberError) throw numberError; await client.query("CONSUME", [actor.id, type, input]); } },
  "../lib/document-number/contract.ts": compile("src/lib/document-number/contract.ts"),
  "../features/finished-goods-movements/movement-report-domain.ts": domain,
});
const user = { id: "42", modules: ["finished_goods_movements"] };
const id = "11111111-1111-4111-8111-111111111111";
const line = (patch = {}) => ({ group: "IAT", groupCode: "", code: "LNIA01L004", name: "ปุ๋ยเคมี", unit: "กล่อง", opening: "18", produced: "240", issued: "", remark: "", ...patch });
const report = (patch = {}) => ({ documentNumber: "FGM2612001", date: "2026-12-26", productType: "ODM", preparedBy: "A", checkedBy: "B", lines: [line()], ...patch });

function database({ revision = 1, duplicate = false } = {}) {
  const calls = [];
  const client = { release() {}, async query(sql, args = []) {
    const q = sql.replace(/\s+/g, " ").trim();
    calls.push({ q, args });
    if (q.startsWith("SELECT revision")) return { rows: revision ? [{ revision, document_no: "FGM2612001", date: "2026-12-26" }] : [] };
    if (duplicate && q.startsWith("INSERT INTO foliar_fertilizer.finished_goods_movement_reports(")) throw Object.assign(Error("dup"), { code: "23505", constraint: "finished_goods_movement_reports_live_key" });
    if (q.startsWith("SELECT r.id")) return { rows: [{ id: args[0] ?? id, document_no: "FGM2612001", date: "2026-12-26", product_type: "ODM", prepared_by: "A", checked_by: "B", revision: 1,
      lines: [{ ...line(), opening: 18, produced: 240, issued: null, remaining: 258 }] }] };
    return { rows: [], rowCount: 1 };
  } };
  return { connect: async () => client, calls };
}

test("remaining follows the paper: empty stays empty, decimals are exact", () => {
  const remaining = (opening, produced, issued) => domain.remainingOf({ opening, produced, issued });
  assert.equal(remaining("18", "240", ""), "258");
  assert.equal(remaining("", "", ""), "");
  assert.equal(remaining("0", "", ""), "0");
  assert.equal(remaining("0.1", "0.2", ""), "0.3");
  assert.equal(remaining("5", "", "8"), "-3");
  assert.equal(remaining("-3", "10", ""), "7");
  for (const bad of ["x", "1.2345", "-1", "1e3"]) assert.equal(remaining("", bad, ""), null);
});

test("one group prints as the original page: a heading and 35 numbered rows", () => {
  const [page, ...rest] = domain.paperPages([line(), line()]);
  assert.equal(rest.length, 0); assert.equal(page.length, 36);
  assert.deepEqual(plain(page[0]), { kind: "group", name: "IAT" });
  assert.equal(page.at(-1).no, 35); assert.equal(page.at(-1).line, null);
  const long = domain.paperPages(Array.from({ length: 36 }, () => line()));
  assert.equal(long.length, 2); assert.equal(long[1][0].name, "IAT"); assert.equal(long[1][1].no, 36);
  const many = domain.paperPages([...Array.from({ length: 34 }, () => line()), line({ group: "KA" })]);
  assert.equal(many[0].length, 35); assert.equal(many[1][0].name, "KA");
});

test("saving writes the header and lines in one transaction; empty quantities stay NULL", async () => {
  const db = database();
  const saved = await server.saveMovementReport(user, { report: report() }, db.connect);
  assert.equal(saved.lines[0].remaining, "258"); assert.equal(saved.lines[0].issued, "");
  assert.equal(db.calls[0].q, "BEGIN READ WRITE"); assert.equal(db.calls.at(-1).q, "COMMIT");
  const [stored] = JSON.parse(db.calls.find(({ q }) => q.includes("_report_lines (report_id")).args[1]);
  assert.equal(stored.issued, null); assert.equal(stored.line_no, 1); assert.equal(stored.remaining, undefined);
});

test("a group keeps the brand code and name it was saved with; an older client may leave the code out", async () => {
  const stored = async (patch) => {
    const db = database();
    await server.saveMovementReport(user, { report: report({ lines: [line(patch)] }) }, db.connect);
    const insert = db.calls.find(({ q }) => q.includes("_report_lines (report_id"));
    assert.match(insert.q, /group_name,group_code,/);
    return JSON.parse(insert.args[1])[0];
  };
  const kept = await stored({ group: "ฟ้าสยาม", groupCode: "SAT" });
  assert.deepEqual([kept.group, kept.groupCode], ["ฟ้าสยาม", "SAT"]);
  assert.equal((await stored({ groupCode: undefined })).groupCode, "");
  await assert.rejects(stored({ groupCode: "x".repeat(101) }), (error) => error.status === 400);
  assert.deepEqual(plain(domain.groupLines([line({ groupCode: "A" }), line({ groupCode: "A" }), line({ groupCode: "B" })]).map(({ code, lines }) => [code, lines.length])), [["A", 2], ["B", 1]]);
});

test("stock products carry their remaining quantity; text that is not a number is left empty", async () => {
  let sql = "";
  const connect = async () => ({ release() {}, async query(q) {
    if (!q.includes("m_stock_items")) return { rows: [] };
    sql = q;
    return { rows: ["12", "0", "-3", "1,250.5", "", "หมด"].map((balance) => ({ group: "", code: "", name: "x", unit: "ขวด", balance })) };
  } });
  const products = await server.listMovementProducts(user, connect);
  assert.match(sql, /remaining_quantity/);
  assert.deepEqual(plain(products.map(({ balance }) => balance)), ["12", "0", "-3", "1250.5", "", ""]);
});

test("bad input, duplicates, stale edits and missing access are refused", async () => {
  const save = (patch, options, command = {}) => { const db = database(options); return { db, result: server.saveMovementReport(user, { report: report(patch), ...command }, db.connect) }; };
  for (const patch of [{ documentNumber: "" }, { date: "2026-02-30" }, { productType: "x" }, { lines: [] }, { lines: [line({ name: " " })] }, { lines: [line({ unit: "" })] }, { lines: [line({ issued: "-1" })] }])
    await assert.rejects(save(patch).result, (error) => error.status === 400);
  const duplicate = save({}, { duplicate: true });
  await assert.rejects(duplicate.result, (error) => error.status === 409 && /แล้ว/.test(error.message));
  assert.equal(duplicate.db.calls.at(-1).q, "ROLLBACK");
  const stale = save({}, { revision: 2 }, { id, revision: 1 });
  await assert.rejects(stale.result, (error) => error.status === 409);
  assert.ok(!stale.db.calls.some(({ q }) => /^(UPDATE|DELETE|INSERT)/.test(q)));
  await assert.rejects(server.deleteMovementReport(user, { id, revision: 1 }, database({ revision: 0 }).connect), (error) => error.status === 404);
  await assert.rejects(server.listMovementReports({ ...user, modules: [] }), /ACCESS_DENIED/);
});

test("a new report uses its reserved number; an edit keeps number and date", async () => {
  const db = database();
  const saved = await server.saveMovementReport(user, { report: report(), numberReservationId: "r1" }, db.connect);
  assert.equal(saved.documentNumber, "FGM2612001");
  const [, type, input] = db.calls.find(({ q }) => q === "CONSUME").args;
  const insert = db.calls.find(({ q }) => q.includes("_reports(id"));
  assert.equal(type, "finished_goods_movements");
  assert.deepEqual([input.reservationId, input.documentNo, input.date, input.documentId], ["r1", "FGM2612001", "2026-12-26", insert.args[0]]);
  assert.ok(db.calls.findIndex(({ q }) => q.includes("hashtext")) < db.calls.findIndex(({ q }) => q === "CONSUME"));

  numberError = Error("expired");
  const failed = database();
  await assert.rejects(server.saveMovementReport(user, { report: report() }, failed.connect), /expired/);
  numberError = null;
  assert.equal(failed.calls.at(-1).q, "ROLLBACK"); assert.ok(!failed.calls.some(({ q }) => q.startsWith("INSERT")));

  const edit = database();
  await server.saveMovementReport(user, { id, revision: 1, report: report({ productType: "FACTORY" }) }, edit.connect);
  assert.ok(!edit.calls.some(({ q }) => q === "CONSUME"));
  for (const patch of [{ date: "2026-12-25" }, { documentNumber: "FGM2612002" }]) {
    const changed = database();
    await assert.rejects(server.saveMovementReport(user, { id, revision: 1, report: report(patch) }, changed.connect), (error) => error.status === 400);
    assert.ok(!changed.calls.some(({ q }) => /^(UPDATE|DELETE)/.test(q)));
  }
});

test("every field of FR-P2-07 is on the form and the paper", () => {
  const form = read("src/features/finished-goods-movements/movement-report-form.tsx");
  const paper = read("src/features/finished-goods-movements/movement-report-paper.tsx");
  for (const label of ["NO.", "รหัส", "รายการ", "หน่วย", "ยอดยกมา", "ผลิต (+)", "จ่าย (-)", "คงเหลือ", "หมายเหตุ", "วันที่", "ผู้จัดทำ", "ผู้ตรวจสอบ"]) {
    assert.ok(form.includes(label), `form: ${label}`); assert.ok(paper.includes(label), `paper: ${label}`);
  }
  const branding = compile("src/lib/branding.ts");
  assert.deepEqual(plain(branding.legacyPaperHeading), { company: "บริษัท ไอออนิค จำกัด", factoryName: "โรงงานกาญจนบุรี 2" });
  for (const source of [form, paper]) {
    assert.match(source, /const \{ company, factoryName \} = useDocumentHeading\(\)/);
    assert.doesNotMatch(source, /กาญจนบุรี|ไอออนิค/);
  }
  assert.match(form, /\[company, factoryName\]/);
  assert.match(paper, /<p>\{factoryName\}<\/p>/);
  assert.ok(paper.includes("ใบรายงานการบันทึก รับ-จ่าย สินค้าสำเร็จรูป")); assert.ok(paper.includes("FR-P2-07/Rev.01"));
  assert.deepEqual(plain(domain.productTypes), { FACTORY: "สินค้าโรงงาน", ODM: "สินค้า ODM" });
});

test("scoped API dispatch binds the session and preserves movement and QC permissions", async () => {
  const a = randomUUID(), b = randomUUID();
  const auth = compile("src/server/auth/auth-service.ts", { "server-only": {}, "node:crypto": {} });
  const routes = compile("src/lib/business-modules.ts");
  const {moduleUrl} = compile("src/lib/factory-path.ts");
  let member = {modules: [], roles: []};
  const reads = [];
  const http = {
    SESSION_COOKIE: "test",
    assertTrustedAuthRequest() {},
    assertCsrf(req) { if (!req.csrf) throw new auth.FactoryAuthError("ACCESS_DENIED",403); },
    authErrorResponse(error) { return Response.json({}, {status:error.status}); },
  };
  const next = {NextResponse:Response};
  const session = {readCurrentFactoryUser:async()=>member};
  const movementService = compile("src/server/finished-goods-movements.ts", {
    "server-only": {}, "node:crypto": {randomUUID},
    "./auth/access-repository.ts": {getFactoryDatabasePool:()=>({
      async connect() {
        reads.push("movement");
        return {query:async()=>({rows:[]}),release(){}};
      },
    })},
    "./auth/auth-service.ts": auth, "./document-number/service.ts": {},
    "../lib/document-number/contract.ts": {}, "../features/finished-goods-movements/movement-report-domain.ts": domain,
  });
  const movement = compile("app/api/finished-goods-movements/route.ts", {
    "next/server":next, "@/src/server/auth/auth-http.ts":http,
    "@/src/server/auth/auth-service.ts":auth, "@/src/server/auth/server-auth.ts":session,
    "@/src/server/document-number/service.ts":{DocumentNumberError:class extends Error {}},
    "@/src/server/finished-goods-movements.ts":movementService,
  });
  const qc = compile("app/api/qc-raw-material-paper/materials/route.ts", {
    "next/server":next, "@/src/server/auth/auth-http":http,
    "@/src/server/auth/auth-service":auth, "@/src/server/auth/server-auth":session,
    "@/src/server/database/config":{}, "@/src/server/raw-material-inspections/paper-repository":{
      listPaperRawMaterials:async()=>{reads.push("qc");return [];},
    },
  });
  const dispatcher = compile("app/api/factories/[factoryId]/modules/[...path]/route.ts", {
    "@/src/lib/business-modules":routes, "@/src/server/auth/auth-http":http,
    "@/src/server/auth/auth-service":auth, "@/src/server/auth/auth-boundary":{FactoryAuthBoundaryError:class extends Error {}},
    "@/src/server/factory-runtime/session":{isFactorySession:s=>s===a},
    "@/src/server/factory-runtime/business":{async withBusinessSession(s,id,write,work) {
      if (s!==id) throw new auth.FactoryAuthError("ACCESS_DENIED",403);
      return work({user:member});
    }},
    "@/app/api/finished-goods-movements/route":movement,
    "@/app/api/qc-raw-material-paper/materials/route":qc,
  });
  const call = (path,factoryId=a,search="",method="GET",cookie=a) => dispatcher[method]({
    method,cookies:{get:()=>({value:cookie})},nextUrl:{searchParams:new URLSearchParams(search)},
  },{params:Promise.resolve({path:path.split("/"),factoryId})});
  const reports="finished-goods-movements", materials="qc-raw-material-paper/materials";
  for (const path of [reports,materials]) {
    const url="/api/"+path;
    assert.equal(moduleUrl(url,"/dashboard"),url);
    assert.equal(moduleUrl(url,"/factories/"+a+"/qc_raw_material"),"/api/factories/"+a+"/modules/"+path);
    assert.equal((await call(path,a,"","GET","")).status,401);
    assert.equal((await call(path,a,"schema=other")).status,400);
    assert.equal((await call(path)).status,403);
  }
  member={modules:["finished_goods_movements","qc_raw_material"],roles:[]};
  assert.equal((await call(materials)).status,403);
  assert.equal((await call(reports,a,"","POST")).status,403);
  member.roles=["factory_admin"];
  for(const path of [reports,materials]) assert.equal((await call(path,b)).status,403);
  assert.deepEqual(reads,[]);
  for(const path of [reports,materials]) {
    const res=await call(path);
    assert.equal(res.status,200);
    assert.equal(res.headers.get("cache-control"),"private, no-store");
  }
  assert.deepEqual(reads,["movement","qc"]);
});

test("pending packing uses independent drafts and no master permission", () => {
  const key="production_pending_packing";
  const routes=compile("src/lib/business-modules.ts");
  assert.equal(routes.modulePage([key]),key);
  assert.equal(routes.modulePage([key,"other"]),undefined);
  assert.equal(routes.canReadMasters([key]),false);
  const packing=compile("src/features/production_pending_packing/production_pending_packing_domain.ts");
  const period=packing.DEFAULT_PRODUCTION_PENDING_PACKING_FILTERS.period;
  const a=packing.blankProductionPendingPackingSheet(period);
  const b=packing.blankProductionPendingPackingSheet(period);
  a.rows.push({code:"private"});
  assert.equal(b.rows.length,0);
  assert.notEqual(a.period,b.period);
  assert.match(read("app/(factory)/production_pending_packing/page.tsx"),/requireAuthenticatedFactoryModule\("production_pending_packing"\)/);
  assert.match(read("app/factories/[factoryId]/[...path]/page.tsx"),/<ProductionPendingPackingWorkspace key=\{factoryId\}/);
});
