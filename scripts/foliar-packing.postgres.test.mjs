import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";
import { saveProduction } from "../src/server/production-v1.ts";
import { savePendingPackingMovement, cancelPendingPackingSource } from "../src/server/production-pending-packing.ts";

const sql = name => readFileSync(new URL("../migrations/"+name+".up.sql",import.meta.url),"utf8");
const migration = sql("0042_pending_packing_compatibility");
const items = "foliar_fertilizer.production_pending_packing_items";
const moves = "foliar_fertilizer.production_pending_packing_movements";
const audit = "foliar_fertilizer.production_pending_packing_history";

test("0042 on a private PostgreSQL 18.7 fixture only", async t => {
  const scratch = await scratchDatabase(t);
  const root = await scratch();
  const ownerPass=randomUUID(),appPass=randomUUID();
  const owners=scratch.pool("foliar_fertilizer_owner",ownerPass);
  const apps=scratch.pool("foliar_fertilizer_app",appPass);
  t.after(async()=>{await Promise.all([root.end(),owners.end(),apps.end()])});
  assert.equal((await root.query("SHOW server_version_num")).rows[0].server_version_num,"180007");
  await root.query(`CREATE ROLE foliar_fertilizer_owner LOGIN PASSWORD '${ownerPass}';
    CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD '${appPass}';
    CREATE SCHEMA foliar_fertilizer AUTHORIZATION foliar_fertilizer_owner`);
  for (const pool of [owners,apps]) pool.on("connect",c=>{void c.query("SET default_transaction_read_only=off")});
  const owner = s=>owners.query(s);
  const app = s=>apps.query(s);
  await owner(`GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA foliar_fertilizer GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO foliar_fertilizer_app;
    CREATE TABLE foliar_fertilizer.app_users(id bigint PRIMARY KEY);
    INSERT INTO foliar_fertilizer.app_users VALUES (1);
    CREATE TABLE foliar_fertilizer.app_modules(module_key text,is_active boolean);
    CREATE TABLE foliar_fertilizer.settings_masters(kind text,code text,payload jsonb,version int);
    CREATE TABLE foliar_fertilizer.production_order_doc_no_reservations(id uuid PRIMARY KEY,doc_no text,seq int,yy text,mm text,
      reserved_by bigint,status text,expires_at timestamptz,used_at timestamptz,updated_at timestamptz,production_order_id uuid);
    CREATE TABLE foliar_fertilizer.document_number_reservations(document_type text,document_no text,period_key text,sequence int)`);
  await owner(sql("0003_factory_production_v1"));
  await owner(sql("0041_production_pending_packing"));
  const catalog=async()=> (await owner(`SELECT conname n,pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid='${items}'::regclass
    UNION ALL SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='foliar_fertilizer' AND tablename='production_pending_packing_items' ORDER BY 1,2`)).rows;
  const fresh=await catalog();
  // Reproduce the older 0035 shape without importing production data.
  await owner(`DROP INDEX foliar_fertilizer.pending_packing_items_old_only_idx;
    ALTER TABLE ${items} DROP CONSTRAINT pending_packing_item_has_code,
    DROP CONSTRAINT production_pending_packing_items_code_old_check, ALTER COLUMN code_new SET NOT NULL;
    INSERT INTO ${items}(code_new,code_old,name,unit) VALUES ('EXISTING','bad ','existing','kg')`);
  async function failMigration(error){
    const db=await owners.connect();
    try {await assert.rejects(db.query(migration),error)}
    finally {await db.query("ROLLBACK");db.release()}
  }
  await t.test("invalid data, blocked writers and excessive effective rights roll back",async()=>{
    await failMigration(/0042_INVALID_ITEM_DATA/);
    await owner(`UPDATE ${items} SET code_old='OK'`);
    await root.query("BEGIN; SELECT pg_advisory_xact_lock(20261203,35)");
    try {await failMigration(/0042_WRITER_ACTIVE/)} finally {await root.query("ROLLBACK")}
    await root.query(`BEGIN; SELECT 1 FROM ${items}`);
    try {await failMigration({code:"55P03"})} finally {await root.query("ROLLBACK")}
    await root.query(`CREATE ROLE unexpected_writer; GRANT UPDATE ON ${audit} TO unexpected_writer;
      GRANT unexpected_writer TO foliar_fertilizer_app`);
    await failMigration(/0042_UNEXPECTED_ACCESS_PATH/);
    await root.query("REVOKE unexpected_writer FROM foliar_fertilizer_app");
    await root.query(`GRANT UPDATE (action) ON ${audit} TO foliar_fertilizer_app`);
    await failMigration(/0042_UNEXPECTED_ACCESS_PATH/);
    await root.query(`REVOKE UPDATE (action) ON ${audit} FROM foliar_fertilizer_app`);
    await owner(`GRANT TRUNCATE ON ${audit} TO foliar_fertilizer_app`);
    await failMigration(/0042_UNEXPECTED_ACCESS/);
    await owner(`REVOKE TRUNCATE ON ${audit} FROM foliar_fertilizer_app`);
    assert.equal((await app(`SELECT has_table_privilege('${items}','DELETE') d FROM ${items}`)).rows[0].d,true);
    await assert.rejects(app(`INSERT INTO ${items}(code_old,name,unit) VALUES('A','a','kg')`),{code:"23502"});
  });
  await t.test("same item catalog as 0041, no data loss, reapply refused, app DML restricted",async()=>{
    const prior=(await app(`SELECT * FROM ${items}`)).rows;
    await owner(migration);
    await failMigration(/0042_UNEXPECTED_OR_ALREADY_APPLIED/);
    assert.deepEqual(await catalog(),fresh);
    assert.deepEqual((await app(`SELECT * FROM ${items}`)).rows,prior);
    for(const table of [items,moves,audit]) await assert.rejects(app(`DELETE FROM ${table} WHERE false`),{code:"42501"});
    await assert.rejects(app(`UPDATE ${audit} SET action='UPDATE' WHERE false`),{code:"42501"});
    await assert.rejects(app(`UPDATE ${items} SET code_old='B' WHERE false`),{code:"42501"});
    await assert.rejects(app(`UPDATE ${moves} SET source_line_id='forged' WHERE false`),{code:"42501"});
    for (const value of ["NULL","''","'bad '"]) await assert.rejects(app(`INSERT INTO ${items}(code_old,name,unit) VALUES(${value},'a','kg')`),{code:"23514"});
    await app(`INSERT INTO ${items}(code_old,name,unit) VALUES('A','a','kg')`);
    await assert.rejects(app(`INSERT INTO ${items}(code_old,name,unit) VALUES('A','b','kg')`),{code:"23505"});
  });
  await t.test("order create, retry, edit, rollback on negative balance and soft delete under the real app role",async()=>{
    const reservationId=randomUUID();
    const user={id:"1",displayName:"Tester",modules:["product_production_orders_v1"]};
    const row={date:"2026-11-20",location:"test",amount:"2",note:"",mixingReference:"",formulaId:"f",rows:[],
      signers:{preparedBy:"",qaOfficer:"",productionOfficer:"",manager:""},reservationId};
    await owner(`INSERT INTO foliar_fertilizer.production_bom(payload) VALUES
      ('{"masters":[{"id":"p","code":"FG","name":"product"}],"formulas":[{"id":"f","code":"F","version":"1","name":"formula","unit":"kg","status":"ACTIVE","masterId":"p","batchSize":5,"ingredients":[],"packaging":[]}]}');
      INSERT INTO foliar_fertilizer.production_order_doc_no_reservations(id,doc_no,seq,yy,mm,reserved_by,status,expires_at)
      VALUES ('${reservationId}','PRD-2611001',1,'26','11',1,'reserved',now()+interval '10 minutes')`);
    const save=cmd=>saveProduction(user,"order",cmd,()=>apps.connect());
    const created=await save({action:"save",row});
    const balance=async()=> (await app(`SELECT sum(CASE WHEN movement_type='RECEIVED' THEN quantity ELSE -quantity END)::int n FROM ${moves} WHERE status='CONFIRMED'`)).rows[0].n;
    assert.equal(await balance(),10);
    await assert.rejects(save({action:"save",row}),{status:409});
    const edit={action:"edit",id:created.id,expectedRevision:created.revision,row:{...row,amount:"3"}};
    const edited=await save(edit);
    await assert.rejects(save(edit),{status:409});
    assert.equal(edited.documentNumber,created.documentNumber);
    assert.equal(await balance(),15);
    const remove={action:"delete",id:edited.id,expectedRevision:edited.revision};
    async function transaction(work){
      const db=await apps.connect();
      try{await db.query("BEGIN");await work(db);await db.query("COMMIT")}
      catch(e){await db.query("ROLLBACK");throw e}finally{db.release()}
    }
    const issue={item:{codeOld:"FG",name:"product",unit:"kg"},sourceType:"MANUAL",sourceDocumentId:"m",sourceLineId:"m",
      actorId:"1",movementType:"OTHER_ISSUES",movementDate:row.date,quantity:"3"};
    await assert.rejects(transaction(db=>savePendingPackingMovement(db,{...issue,
      item:{...issue.item,codeNew:"REPLACEMENT"}})),{status:409});
    await transaction(db=>savePendingPackingMovement(db,issue));
    await transaction(db=>savePendingPackingMovement(db,{...issue,quantity:"3.00"}));
    assert.equal(await balance(),12);
    await assert.rejects(save(remove),{status:409});
    assert.equal(await balance(),12);
    assert.equal((await app(`SELECT count(*)::int n FROM ${audit}`)).rows[0].n,3);
    await transaction(db=>cancelPendingPackingSource(db,issue));
    await assert.rejects(transaction(db=>savePendingPackingMovement(db,issue)),{status:409});
    await save(remove);
    await assert.rejects(save(remove),{status:404});
    assert.equal(await balance(),null);
    assert.equal((await app(`SELECT count(*)::int n FROM ${moves} WHERE status='CANCELLED'`)).rows[0].n,2);
    assert.deepEqual((await app(`SELECT action FROM ${audit} ORDER BY action`)).rows.map(x=>x.action),["CANCEL","CANCEL","CREATE","CREATE","UPDATE"]);
    assert.equal((await app("SELECT payload ? 'deletedAt' AS deleted FROM foliar_fertilizer.production_v1_documents")).rows[0].deleted,true);
  });
  await t.test("one product code can match either column but cannot split or mix balances",async()=>{
    const db=await apps.connect();
    const receive=codeOld=>savePendingPackingMovement(db,{item:{codeOld,name:"existing",unit:"kg"},
      sourceType:"PRODUCTION_ORDER",sourceDocumentId:"test",sourceLineId:"test",
      actorId:"1",movementType:"RECEIVED",movementDate:"2026-11-20",quantity:"1"});
    try {
      await db.query("BEGIN");
      const id=(await db.query(`SELECT id FROM ${items} WHERE code_new='EXISTING'`)).rows[0].id;
      assert.equal((await receive("EXISTING")).item_id,id);
      assert.equal((await receive("OK")).item_id,id);
      await db.query(`INSERT INTO ${items}(code_new,code_old,name,unit) VALUES ('DIFFERENT','OK','other','kg')`);
      await assert.rejects(receive("OK"),{status:409});
    } finally {await db.query("ROLLBACK");db.release()}
  });
});
