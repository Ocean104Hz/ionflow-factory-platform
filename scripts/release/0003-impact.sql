-- Run only against the independently verified instance. Catalog access only.
-- No SET ROLE, changes to defaults, user data, session text or function bodies in output.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '12s';

SELECT current_database() AS db, current_user AS principal, session_user AS login,
       current_setting('server_version') AS version, current_setting('transaction_read_only') AS ro,
       pg_is_in_recovery() AS replica;

-- Compare direct edges with effective privileges. required_edges counts matching
-- explicit grants only. 0003 still has to perform and verify the actual SET pair.
WITH roles AS (
  SELECT 'platform_provisioning_worker'::regrole AS worker,
         'platform_bootstrap_admin'::regrole AS bootstrap
)
SELECT pg_has_role(bootstrap,worker,'MEMBER') AS member,
       pg_has_role(bootstrap,worker,'MEMBER WITH ADMIN OPTION') AS can_admin,
       pg_has_role(bootstrap,worker,'SET') AS can_set,
       pg_has_role(bootstrap,worker,'USAGE') AS inherited,
       (SELECT count(*) FROM pg_auth_members WHERE roleid=worker AND member=bootstrap
         AND admin_option AND NOT (set_option OR inherit_option)) AS required_edges,
       (SELECT count(*) FROM pg_auth_members WHERE roleid=worker OR member=worker) AS all_edges,
       NOT (r.rolcanlogin OR r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb
            OR r.rolreplication OR r.rolbypassrls) AS worker_attributes_ok,
       pg_has_role('platform_admin_app',worker,'MEMBER') AS web_member,
       has_schema_privilege(worker,'public','USAGE') AS worker_public_usage,
       has_schema_privilege(worker,'public','CREATE') AS worker_public_create,
       (SELECT count(*) FROM pg_class obj WHERE obj.relnamespace='public'::regnamespace AND
         CASE WHEN obj.relkind='S' THEN has_sequence_privilege(worker,obj.oid,'USAGE,SELECT,UPDATE')
              WHEN obj.relkind IN ('r','p','v','m','f') THEN
                has_table_privilege(worker,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                OR has_any_column_privilege(worker,obj.oid,'SELECT,INSERT,UPDATE,REFERENCES')
              ELSE false END) AS worker_public_objects,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
         AND has_function_privilege(worker,p.oid,'EXECUTE')) AS worker_public_execute,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
         AND p.prosecdef AND has_function_privilege(worker,p.oid,'EXECUTE')) AS worker_public_definers,
       (SELECT count(*) FROM pg_roles WHERE rolname IN ('platform_schema_provisioner',
         'platform_provisioning_worker_login','platform_schema_provisioner_login')) AS new_roles
FROM roles JOIN pg_roles r ON r.oid=worker;

WITH access AS (
  SELECT n.oid, n.nspname, n.nspowner, a.grantee, a.privilege_type
  FROM pg_namespace n CROSS JOIN LATERAL
    aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
)
SELECT count(DISTINCT oid) FILTER (WHERE grantee=0 AND nspname<>'public') AS other_public_schemas,
       bool_or(grantee=0 AND privilege_type='USAGE') FILTER (WHERE nspname='public') AS public_usage,
       bool_or(grantee=0 AND privilege_type='CREATE') FILTER (WHERE nspname='public') AS public_create,
       count(*) FILTER (WHERE nspname='public' AND grantee NOT IN (0,nspowner)) AS explicit_other_grants,
       (SELECT nspowner='pg_database_owner'::regrole FROM pg_namespace WHERE nspname='public') AS db_owner_managed
FROM access;

-- Reviewed logins only. A missing row, changed access or any other exposed
-- login requires a new review. Do not print unreviewed account names.
-- BEGIN reviewed accounts
WITH ns AS (
  SELECT oid,nspowner,coalesce(nspacl,acldefault('n',nspowner)) AS acl
  FROM pg_namespace WHERE nspname='public'
), exposure AS (
  SELECT r.oid, r.rolname, r.rolcanlogin AND has_database_privilege(r.oid,current_database(),'CONNECT') AS login,
         has_schema_privilege(r.oid,ns.oid,'USAGE') AS can_use,
         has_schema_privilege(r.oid,ns.oid,'CREATE') AS can_create,
         r.rolsuper OR pg_has_role(r.oid,ns.nspowner,'USAGE') OR EXISTS (
           SELECT FROM aclexplode(ns.acl) a WHERE a.privilege_type='USAGE'
             AND CASE WHEN a.grantee<>0 THEN pg_has_role(r.oid,a.grantee,'USAGE') ELSE false END
         ) AS separate_usage
  FROM pg_roles r CROSS JOIN ns
), reviewed(principal,kind,home) AS (
  VALUES ('foliar_fertilizer_app','runtime','foliar_fertilizer'),
         ('foliar_fertilizer_owner','owner','foliar_fertilizer'),
         ('ionflow_sales_hub_app','runtime','ionflow_sales_hub'),
         ('ionflow_sales_hub_owner','owner','ionflow_sales_hub'),
         ('iflow_asset_fleet_app','runtime','iflow_asset_fleet'),
         ('iflow_asset_fleet_owner','owner','iflow_asset_fleet'),
         ('ifoam_app','runtime','ifoam'),
         ('ifoam_owner','owner','ifoam'),
         ('platform_admin_app','runtime','platform_admin'),
         ('cloudsqlconnpooladmin','managed',NULL),
         ('cloudsqlobservability','managed',NULL),
         ('cloudsqlreplica','managed',NULL)
), scoped AS (
  SELECT coalesce(v.principal,'other_logins') AS principal,coalesce(v.kind,'unreviewed') AS kind,
         v.home,e.*,n.nspowner=e.oid AS owns_home,
         has_schema_privilege(e.oid,n.oid,'USAGE') AS home_usage,
         has_schema_privilege(e.oid,n.oid,'CREATE') AS home_create,
         has_schema_privilege(e.oid,to_regnamespace('shared'),'USAGE') AS shared_usage
  FROM reviewed v FULL JOIN exposure e ON e.rolname=v.principal
  LEFT JOIN pg_namespace n ON n.nspname=v.home
  WHERE v.principal IS NOT NULL OR (e.login AND e.can_use AND NOT e.separate_usage)
)
SELECT principal,kind,home,count(oid) AS roles,count(*) FILTER (WHERE login) AS logins,
       count(*) FILTER (WHERE login AND can_use AND NOT separate_usage) AS public_only,
       bool_or(can_use) AS effective_public_usage,
       count(*) FILTER (WHERE can_create) AS creators,
       bool_or(owns_home) AS owns_home,bool_or(home_usage) AS home_usage,
       bool_or(home_create) AS home_create,bool_or(shared_usage) AS shared_usage,
       bool_or(pg_has_role(oid,'platform_provisioning_worker','MEMBER WITH ADMIN OPTION')) AS worker_admin
FROM scoped GROUP BY principal,kind,home ORDER BY principal;
-- END reviewed accounts

SELECT (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace) AS relations,
       (SELECT count(*) FROM pg_type WHERE typnamespace='public'::regnamespace) AS types,
       (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace) AS routines,
       (SELECT count(*) FROM pg_operator WHERE oprnamespace='public'::regnamespace) AS operators,
       (SELECT array_agg(extname ORDER BY extname) FROM pg_extension
          WHERE extnamespace='public'::regnamespace) AS extensions,
       (SELECT count(*) FROM pg_default_acl WHERE defaclnamespace='public'::regnamespace) AS scoped_defaults;

-- Dependencies on objects in public, including views, triggers and defaults.
-- Textual/dynamic SQL needs a separate source and runtime review.
WITH namespaces AS (
  SELECT oid,nspname FROM pg_namespace WHERE nspname IN
    ('foliar_fertilizer','ionflow_sales_hub','platform_admin','shared','iflow_asset_fleet','ifoam')
), refs AS (
  SELECT classid,objid FROM pg_depend
  WHERE refclassid='pg_namespace'::regclass AND refobjid='public'::regnamespace
), deps AS (
  SELECT DISTINCT d.classid,d.objid FROM pg_depend d JOIN refs r
    ON d.refclassid=r.classid AND d.refobjid=r.objid
), owners AS (
  SELECT 'pg_class'::regclass AS cat,oid,relnamespace AS ns FROM pg_class
  UNION ALL SELECT 'pg_proc'::regclass,oid,pronamespace FROM pg_proc
  UNION ALL SELECT 'pg_type'::regclass,oid,typnamespace FROM pg_type
  UNION ALL SELECT 'pg_constraint'::regclass,oid,connamespace FROM pg_constraint
  UNION ALL SELECT 'pg_rewrite'::regclass,v.oid,c.relnamespace FROM pg_rewrite v JOIN pg_class c ON c.oid=v.ev_class
  UNION ALL SELECT 'pg_trigger'::regclass,t.oid,c.relnamespace FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  UNION ALL SELECT 'pg_attrdef'::regclass,a.oid,c.relnamespace FROM pg_attrdef a JOIN pg_class c ON c.oid=a.adrelid
)
SELECT n.nspname, (SELECT count(*) FROM owners o JOIN deps d ON d.classid=o.cat AND d.objid=o.oid
                   WHERE o.ns=n.oid) AS catalog_deps,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=n.oid AND p.prosrc ~* '"?public"?[[:space:]]*\.') AS explicit_public,
       (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=n.oid AND p.prosrc ~* '\mEXECUTE\M') AS dynamic_candidates
FROM namespaces n ORDER BY 1;

-- No application rows are read. An absent role, table or schema yields NULL.
WITH apps(principal, home, other_schema, probe) AS (
  VALUES ('foliar_fertilizer_app','foliar_fertilizer','ionflow_sales_hub','app_modules'),
         ('ionflow_sales_hub_app','ionflow_sales_hub','foliar_fertilizer','factory_orders')
)
SELECT a.principal, has_schema_privilege(r.oid,n.oid,'USAGE') AS home_usage,
       has_schema_privilege(r.oid,n.oid,'CREATE') AS home_create,
       has_schema_privilege(r.oid,o.oid,'USAGE,CREATE') AS cross_schema,
       has_table_privilege(r.oid,c.oid,'SELECT') AS probe_select,
       pg_has_role(r.oid,'platform_provisioning_worker','MEMBER') AS worker_member
FROM apps a LEFT JOIN pg_roles r ON r.rolname=a.principal
LEFT JOIN pg_namespace n ON n.nspname=a.home
LEFT JOIN pg_namespace o ON o.nspname=a.other_schema
LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=a.probe
ORDER BY 1;

-- Other databases share role memberships. Only count them, do not enumerate names.
SELECT (SELECT count(*) FROM pg_database WHERE datallowconn AND NOT datistemplate
        AND datname<>current_database()) AS other_databases,
       (SELECT count(*) FROM pg_depend WHERE refclassid='pg_namespace'::regclass
        AND refobjid='public'::regnamespace) AS public_namespace_refs,
       (SELECT count(*) FROM pg_roles r WHERE NOT r.rolcanlogin AND r.rolname !~ '^pg_'
        AND has_schema_privilege(r.oid,'public','USAGE')) AS non_login_with_usage,
       (SELECT count(*) FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) cfg
        WHERE s.setdatabase IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
        AND cfg ~* '^search_path=.*\mpublic\M') AS explicit_public_search_paths;

-- Administrative capability, direct membership, and authority over public
-- are distinct. Include the target even when its ADMIN check is false.
WITH candidates AS (
  SELECT r.oid, r.rolcanlogin, r.rolsuper, r.rolcreaterole,
         CASE WHEN r.rolname IN ('postgres','platform_bootstrap_admin') THEN r.rolname::text
              WHEN r.rolname IN ('cloudsqladmin','cloudsqlagent','cloudsqlimportexport',
                   'cloudsqllogical','cloudsqlsuperuser') THEN 'cloud_sql_managed'
              ELSE 'other_candidate' END AS principal,
         pg_has_role(r.oid,w.oid,'MEMBER WITH ADMIN OPTION') AS effective_admin,
         pg_has_role(r.oid,w.oid,'MEMBER') AS worker_member,
         pg_has_role(r.oid,w.oid,'SET') AS worker_set,
         pg_has_role(r.oid,w.oid,'USAGE') AS worker_inherit,
         pg_has_role(r.oid,'platform_admin_owner','SET') AS registry_owner_set,
         has_database_privilege(r.oid,current_database(),'CONNECT') AS can_connect,
         has_database_privilege(r.oid,current_database(),'CREATE WITH GRANT OPTION') AS db_create_grant,
         has_database_privilege(r.oid,current_database(),'CONNECT WITH GRANT OPTION') AS db_connect_grant,
         EXISTS (SELECT FROM pg_auth_members m WHERE m.roleid=w.oid AND m.member=r.oid
                 AND m.admin_option) AS direct_admin,
         pg_has_role(r.oid,to_regrole('cloudsqlsuperuser'),'MEMBER') AS cloud_member,
         has_schema_privilege(r.oid,'public','USAGE WITH GRANT OPTION') AS public_grant,
         pg_has_role(r.oid,n.nspowner,'USAGE') AS public_owner_access
  FROM pg_roles r CROSS JOIN pg_roles w CROSS JOIN pg_namespace n
  WHERE w.rolname='platform_provisioning_worker' AND n.nspname='public'
)
-- Boolean columns for a masked group are aggregates, not an individual grantor.
SELECT principal,count(*) AS roles, count(*) FILTER (WHERE rolcanlogin AND can_connect) AS logins,
       bool_or(rolsuper) AS superuser,
       bool_or(rolcreaterole) AS create_role, bool_or(effective_admin) AS effective_admin,
       bool_or(worker_member) AS worker_member, bool_or(worker_set) AS worker_set,
       bool_or(worker_inherit) AS worker_inherit, bool_or(registry_owner_set) AS registry_owner_set,
       bool_or(db_create_grant) AS db_create_grant, bool_or(db_connect_grant) AS db_connect_grant,
       bool_or(direct_admin) AS direct_admin, bool_or(cloud_member) AS cloud_member,
       bool_or(public_grant) AS public_grant, bool_or(public_owner_access) AS public_owner_access
FROM candidates WHERE principal IN ('postgres','platform_bootstrap_admin') OR effective_admin OR direct_admin
GROUP BY principal ORDER BY principal;

ROLLBACK;
