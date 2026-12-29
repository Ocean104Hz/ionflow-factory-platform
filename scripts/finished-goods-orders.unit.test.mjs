import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
const ts=createRequire(import.meta.url)('typescript');
function compile(path,imports={}){
  const compiled=ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'),{fileName:path,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(compiled.diagnostics?.filter(d=>d.category===ts.DiagnosticCategory.Error).length??0,0,path);
  const exports={};runInNewContext(compiled.outputText,{exports,require(id){assert.ok(Object.hasOwn(imports,id),id);return imports[id];},Date,Number,String,Set,Map,Array,Object,JSON,Math,Error,Intl,RegExp},{filename:path});return exports;
}
const type='finished_goods_orders',user={id:'42',modules:[type],roles:['factory_admin']},date='2026-12-09',number='FG-2612001',rid='11111111-1111-4111-8111-111111111111';
const auth={requireFactoryModule(u,m){if(!u.modules.includes(m))throw Error('ACCESS_DENIED');},requireFactoryRole(){throw Error('unexpected role check');}};
const noLiveDb={getFactoryDatabasePool(){throw Error('unexpected live database access');}};
const contract=compile('src/lib/document-number/contract.ts');
const numbers=compile('src/server/document-number/service.ts',{'server-only':{},'node:crypto':{randomUUID},'../auth/access-repository.ts':noLiveDb,'../auth/auth-service.ts':auth,'../../lib/document-number/contract.ts':contract});
// Stock posting has its own tests; these cases cover the document itself.
const postings={'./finished-goods-orders-bio-stock.ts':{syncFinishedGoodsBioStock:async()=>[]},'./finished-goods-orders-stock-shared.ts':{FinishedGoodsStockError:class extends Error{}},'./finished-goods-orders-pending-packing.ts':{postFinishedGoodsToPendingPacking:async()=>{},cancelFinishedGoodsPendingPacking:async()=>{}},'./finished-goods-orders-product-stock.ts':{syncFinishedGoodsProductStock:async()=>[]},'./production-pending-packing.ts':{PendingPackingError:class extends Error{}}};
const fg=compile('src/server/finished-goods-orders.ts',{...postings,'server-only':{},'node:crypto':{randomUUID},'./auth/access-repository.ts':noLiveDb,'./auth/auth-service.ts':auth,'./document-number/service.ts':numbers,'../lib/document-number/contract.ts':contract});
const empty={id:2,code:'',name:'',quantity:'',unit:'',note:''};
const draft=()=>({location:'site-1',date,documentNumber:number,stock:true,order:false,other:false,otherReason:'',items:[{id:1,code:'A',name:'Product A',quantity:'1.250',unit:'unit-1',note:''},empty],responsible:{name:'',date:''},approver:{name:'',date:''}});
const command=(patch={},reservationId=rid)=>({action:'save',numberReservationId:reservationId,document:{...draft(),...patch}});
function db({owner=user.id,expired=false,collision=false,failInsert=false,wrongType=false,missingMaster=false}={}){
 let used=false,saved=null,before;const calls=[];
 const client={async query(sql,args=[]){const q=sql.replace(/\s+/g,' ').trim();calls.push(q);
   if(q==='BEGIN'){before={used,saved};return {rows:[]};}
   if(q==='ROLLBACK'){({used,saved}=before);return {rows:[]};}
   if(q==='COMMIT'||q.includes('pg_advisory_xact_lock'))return {rows:[]};
   if(q.includes('FROM foliar_fertilizer.settings_masters'))return {rows:missingMaster?[]:[{id:'site-1',kind:'sites',name:'Plant'},{id:'unit-1',kind:'units',name:'kg'}]};
   if(q.startsWith('SELECT id,document_no,document_date::text,prefix'))return {rows:!used&&!expired&&!wrongType&&args[0]===rid&&args[1]===type&&args[2]===owner&&args[3]===number&&args[4]===date?[{id:rid,document_no:number,document_date:date,prefix:'FG-',sequence:1,expires_at:new Date('2099-01-01'),status:'reserved',year_format:'YY',sequence_digits:3,warehouse_code:''}]:[]};
   if(q.startsWith('SELECT 1 FROM foliar_fertilizer.finished_goods_orders'))return {rows:collision?[{exists:1}]:[]};
   if(q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')){used=true;return {rows:[{id:rid}]};}
   if(q.startsWith('INSERT INTO foliar_fertilizer.finished_goods_orders')){assert.equal(used,true);if(failInsert)throw Error('insert failed');saved=JSON.parse(args[3]);return {rows:[],rowCount:1};}
   if(q.startsWith('SELECT payload FROM foliar_fertilizer.finished_goods_orders'))return {rows:saved?[{payload:saved}]:[]};
   throw Error('Unexpected SQL: '+q);
 },release(){}};return {connect:async()=>client,client,calls,get used(){return used;},get saved(){return saved;}};
}
test('FG uses its own type, validates blank rows and preserves real document number',async()=>{assert.equal(contract.documentNumberTypes.includes(type),true);assert.equal(contract.formatDocumentNumber('FG-',date,1),number);const d=db();const saved=await fg.createFinishedGoodsOrder(user,command(),d.connect);assert.equal(saved.items.length,1);assert.equal(saved.documentNumber,number);assert.equal(saved.locationName,'Plant');assert.equal(saved.unitNames['unit-1'],'kg');assert.equal(d.used,true);assert.equal(d.calls.at(-1),'COMMIT');assert.equal((await fg.readFinishedGoodsOrders(user,d.client))[0].id,saved.id);});
test('missing, expired, foreign, wrong-type, wrong-date and wrong-number reservation reject without insert',async()=>{for(const [opts,input] of [[{},command({},'')],[{expired:true},command()],[{owner:'99'},command()],[{wrongType:true},command()],[{},command({date:'2026-12-10'})],[{},command({documentNumber:'FG-2612002'})]]){const d=db(opts);await assert.rejects(fg.createFinishedGoodsOrder(user,input,d.connect),e=>e.status===409);assert.equal(d.saved,null);assert.equal(d.used,false);assert.equal(d.calls.at(-1),'ROLLBACK');}});
test('collision and insert failure roll back the entire transaction',async()=>{for(const opts of [{collision:true},{failInsert:true}]){const d=db(opts);await assert.rejects(fg.createFinishedGoodsOrder(user,command(),d.connect));assert.equal(d.used,false);assert.equal(d.saved,null);assert.equal(d.calls.at(-1),'ROLLBACK');}});
test('missing module denies both operations before DB access',async()=>{const denied={...user,modules:[]};await assert.rejects(fg.createFinishedGoodsOrder(denied,command()),/ACCESS_DENIED/);await assert.rejects(fg.readFinishedGoodsOrders(denied),/ACCESS_DENIED/);});
test('reject invalid quantity, partial row, missing reason and invalid master',async()=>{for(const patch of [{stock:false},{items:[{...draft().items[0],quantity:'0'}]},{items:[{...empty,note:'partial'}]},{items:[draft().items[0],draft().items[0]]}])await assert.rejects(fg.createFinishedGoodsOrder(user,command(patch)),e=>e.status===400);const d=db({missingMaster:true});await assert.rejects(fg.createFinishedGoodsOrder(user,command(),d.connect),e=>e.status===400);assert.equal(d.used,false);});
