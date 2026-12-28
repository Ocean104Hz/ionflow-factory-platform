-- Legacy path only. Inspect without listing users or changing permissions.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $check$
BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_app'
  THEN RAISE EXCEPTION 'UNEXPECTED_LEGACY_CONTEXT'; END IF;
END $check$;
WITH stock(module_key) AS (
  VALUES ('stock_raw_material_codes'), ('stock_customer_materials')
)
SELECT coalesce(m.module_key,s.module_key) AS module_key, m.href,
       m.module_key IS NOT NULL AS registered, m.is_active,
       count(r.id) FILTER (WHERE r.is_active) AS active_roles,
       coalesce(bool_or(r.code='factory_admin' AND r.is_active),false) AS admin_grant
FROM foliar_fertilizer.app_modules m
FULL JOIN stock s ON s.module_key=m.module_key
LEFT JOIN foliar_fertilizer.app_role_modules rm ON rm.module_key=m.module_key
LEFT JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id
GROUP BY m.module_key,s.module_key,m.href,m.is_active
ORDER BY 1;
ROLLBACK;
