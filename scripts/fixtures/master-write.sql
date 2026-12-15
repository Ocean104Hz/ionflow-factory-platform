BEGIN;
SET LOCAL search_path=foliar_fertilizer,pg_catalog;
DO $$ BEGIN
 IF current_database()<>'factory_preview' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR inet_server_port()<>59637 OR current_setting('data_directory') !~ 'registry-test-[0-9a-f-]{36}$'
 OR current_setting('cluster_name') !~ '^preview-[0-9a-f]{32}$'
 THEN RAISE EXCEPTION 'Verified disposable preview required'; END IF;
END $$;
GRANT USAGE ON SCHEMA foliar_fertilizer TO preview_master,preview_reference;
GRANT SELECT ON companies,factories,user_factory_access,user_factory_roles,app_roles,app_role_modules,app_modules,app_user_roles,factory_modules TO preview_master,preview_reference;
GRANT SELECT(id,firebase_uid,is_active) ON app_users TO preview_master,preview_reference;
GRANT SELECT,INSERT(factory_id,id,kind,code,payload,source_ref,version,updated_at),UPDATE(payload,revision)
 ON factory_scoped_masters TO preview_master;
GRANT SELECT,INSERT(actor_user_id,factory_id,master_id,kind,action,before_data,after_data) ON factory_master_audit TO preview_master;
GRANT SELECT(factory_id,id,kind,code,name,active,parent_id,revision) ON factory_scoped_masters TO preview_reference;

CREATE FUNCTION preview_master_access(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog AS $$
 SELECT current_setting('ionflow.operation',true)='site_warehouse_master.manage'
 AND foliar_fertilizer.fixture_visible(target) AND EXISTS (
 SELECT FROM foliar_fertilizer.user_factory_roles fr JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id
 WHERE fr.factory_id=target AND fr.user_id::text=current_setting('ionflow.user_id',true)
 AND r.is_active AND r.is_system AND r.code='factory_admin')
$$;
REVOKE ALL ON FUNCTION preview_master_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION preview_master_access(uuid) TO preview_master;
CREATE POLICY preview_directory ON factory_scoped_masters FOR SELECT TO preview_master USING(preview_master_access(factory_id));
CREATE POLICY preview_create ON factory_scoped_masters FOR INSERT TO preview_master
 WITH CHECK(preview_master_access(factory_id) AND source_ref='preview:'||factory_id::text||':'||id AND revision=1 AND version=1);
CREATE POLICY preview_edit ON factory_scoped_masters FOR UPDATE TO preview_master
 USING(preview_master_access(factory_id)) WITH CHECK(preview_master_access(factory_id));
CREATE POLICY preview_audit ON factory_master_audit FOR INSERT TO preview_master WITH CHECK(
 preview_master_access(factory_id) AND actor_user_id::text=current_setting('ionflow.user_id',true));
CREATE POLICY preview_history ON factory_master_audit FOR SELECT TO preview_master USING(preview_master_access(factory_id));
CREATE POLICY preview_pr_use ON factory_scoped_masters FOR SELECT TO preview_reference USING(
 current_setting('ionflow.operation',true)='site_warehouse_master.use' AND ((kind='warehouses' AND active) OR (kind='sites' AND id=current_setting('ionflow.parent_site',true)))
 AND fixture_visible(factory_id) AND EXISTS (
 SELECT FROM user_factory_roles fr JOIN app_roles r ON r.id=fr.role_id AND r.is_active
 JOIN app_role_modules rm ON rm.role_id=r.id AND rm.module_key=current_setting('ionflow.consumer',true) AND rm.module_key IN ('pr','purchase_orders')
 JOIN app_modules m ON m.module_key=rm.module_key AND m.is_active
 JOIN factory_modules fm ON fm.factory_id=fr.factory_id AND fm.module_key=m.module_key AND fm.is_enabled
 WHERE fr.factory_id=factory_scoped_masters.factory_id AND fr.user_id::text=current_setting('ionflow.user_id',true)));
COMMIT;
