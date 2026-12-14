BEGIN;
SET LOCAL search_path=foliar_fertilizer,pg_catalog;
DO $$ BEGIN
 IF current_database()<>'factory_preview' OR inet_server_port()<>59637
 OR current_setting('data_directory') !~ 'registry-test-[0-9a-f-]{36}$'
 OR current_setting('cluster_name') !~ '^preview-[0-9a-f]{32}$'
 THEN RAISE EXCEPTION 'Disposable preview only'; END IF;
END $$;
-- Disposable registry entries absent from the minimal 0001 fixture. No role grants.
INSERT INTO app_modules(module_key,title,group_key,href,sort_order) VALUES
('stock_customer_materials','วัสดุคงเหลือลูกค้า','WAREHOUSE','/stock_customer_materials',500),
('finished_goods_orders','ใบสั่งผลิตสินค้าสำเร็จรูป','PRODUCTION','/finished-goods-orders',501),
('material_receiving_inspection','ใบบันทึกการตรวจรับวัสดุ','QC','/material-receiving-inspection',502),
('stock_raw_material_codes','ทะเบียนรหัสวัตถุดิบ RM','WAREHOUSE','/stock_raw_material_codes',503),
('stock_products_bio','สต็อกสินค้า BIO','WAREHOUSE','/stock_products_bio',504);
UPDATE app_modules SET is_active=false WHERE module_key IN ('bulk_production_orders','production_receipts');
REVOKE CREATE,TEMPORARY ON DATABASE factory_preview FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA foliar_fertilizer TO preview_manager;
GRANT SELECT ON app_modules,factory_modules TO preview_manager;
GRANT INSERT(factory_id,module_key,is_enabled), UPDATE(is_enabled,updated_at) ON factory_modules TO preview_manager;
GRANT SELECT ON companies,factories,platform_admins,factory_settings,user_factory_access,user_factory_roles TO preview_manager;
GRANT SELECT(id,display_name,firebase_uid,is_active) ON app_users TO preview_manager;
GRANT SELECT(id,name,code,is_active,is_system) ON app_roles TO preview_manager;
GRANT INSERT(code,name),UPDATE(name,status,updated_at) ON companies TO preview_manager;
GRANT INSERT(code,name,company_id),UPDATE(name,status,updated_at) ON factories TO preview_manager;
GRANT INSERT(factory_id,timezone,primary_color),UPDATE(timezone,primary_color,updated_at) ON factory_settings TO preview_manager;
GRANT INSERT(user_id,factory_id),UPDATE(is_active,updated_at) ON user_factory_access TO preview_manager;
GRANT INSERT(user_id,factory_id,role_id) ON user_factory_roles TO preview_manager;
GRANT INSERT(actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data) ON factory_management_audit_logs TO preview_manager;
CREATE VIEW management_history AS SELECT * FROM factory_management_audit_logs;
GRANT SELECT ON management_history TO preview_manager;
-- Exact removal only. No DELETE grant on the assignment table.
CREATE FUNCTION remove_preview_roles(actor bigint, site uuid, member bigint, keep bigint[]) RETURNS void
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM foliar_fertilizer.user_factory_roles
 WHERE factory_id=site AND user_id=member AND NOT(role_id=ANY(keep))
 AND cardinality(keep)>0 AND EXISTS (SELECT FROM foliar_fertilizer.platform_admins p
 JOIN foliar_fertilizer.app_users u ON p.user_id=u.id WHERE u.id=actor AND u.is_active AND p.is_active)
$$;
REVOKE ALL ON FUNCTION remove_preview_roles(bigint,uuid,bigint,bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION remove_preview_roles(bigint,uuid,bigint,bigint[]) TO preview_manager;
INSERT INTO platform_admins(user_id,is_active) SELECT id,firebase_uid='alice' FROM app_users WHERE firebase_uid IN ('alice','reader');
INSERT INTO app_user_roles SELECT u.id,r.id FROM app_users u CROSS JOIN app_roles r WHERE u.firebase_uid='eve' AND r.code='factory_admin';
INSERT INTO user_factory_roles(user_id,factory_id,role_id) SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r WHERE u.firebase_uid='bob' AND f.code='B' AND r.code='factory_admin';
INSERT INTO app_roles(code,name,is_active) VALUES ('inactive_role','Disabled',false);
COMMIT;
