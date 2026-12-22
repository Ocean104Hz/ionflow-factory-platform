import { readFile } from 'node:fs/promises';
import pg from 'pg';
const mode=process.argv[2];
if(!['--check','--apply'].includes(mode)||process.argv.length!==3)throw Error('Expected --check or --apply');
if(!process.env.FACTORY_DB_OWNER_PASSWORD || process.env.NODE_ENV==='production')throw Error('Local DB owner password required');
const client=new pg.Client({host:'127.0.0.1',port:5433,database:'production',user:'foliar_fertilizer_owner',password:process.env.FACTORY_DB_OWNER_PASSWORD,ssl:false,application_name:'nan-receiving-delete-migration'});
await client.connect();
try {
 const {rows:[target]}=await client.query(`SELECT current_database() AS db,current_user AS role,
 to_regclass('foliar_fertilizer.warehouse_receipts') IS NOT NULL AS receipt_exists,
 EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='warehouse_receipts' AND column_name='deleted_at') AS applied`);
 console.log('Target:',target);
 if(target.db!=='production'||target.role!=='foliar_fertilizer_owner'||!target.receipt_exists)throw Error('Target preflight failed');
 if(mode==='--check')console.log('Preflight OK; no changes made.');
 else if(target.applied)console.log('Already applied.');
 else {
   await client.query(await readFile('migrations/0032_warehouse_receipts_soft_delete.up.sql','utf8'));
   const {rows:[verified]}=await client.query(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='warehouse_receipts' AND column_name='deleted_at') AS applied`);
   if(!verified.applied)throw Error('Verification failed');
   console.log('Migration 0032 applied and verified.');
 }
} finally {await client.end();}
