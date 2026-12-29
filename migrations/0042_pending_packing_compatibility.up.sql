-- Existing Foliar only. New tenants already receive this contract in 0041.
-- Forward-only. Do not restore NOT NULL after legacy codes have been used.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';

DO $target$
BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR session_user <> current_user OR current_setting('server_version_num')::int <> 180007
    OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='foliar_fertilizer'
        AND nspowner=current_user::regrole)
    OR (SELECT count(*) FROM pg_class WHERE relnamespace='foliar_fertilizer'::regnamespace
        AND relkind='r' AND relowner=current_user::regrole AND NOT relrowsecurity
        AND relname IN ('production_pending_packing_items','production_pending_packing_movements',
          'production_pending_packing_history')) <> 3
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='foliar_fertilizer_app'
        AND NOT rolsuper AND NOT rolcreaterole AND NOT rolbypassrls)
    OR pg_has_role('foliar_fertilizer_app',current_user,'SET')
  THEN RAISE EXCEPTION '0042_TARGET_OR_OWNER'; END IF;
  IF NOT pg_try_advisory_xact_lock(20261203,35) OR NOT pg_try_advisory_xact_lock(20261203,41)
  THEN RAISE EXCEPTION '0042_WRITER_ACTIVE'; END IF;
END $target$;

LOCK TABLE foliar_fertilizer.production_pending_packing_items IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE foliar_fertilizer.production_pending_packing_movements,
  foliar_fertilizer.production_pending_packing_history IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $check$
DECLARE
  items constant regclass := 'foliar_fertilizer.production_pending_packing_items';
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid=items AND attname IN ('code_new','code_old')
        AND NOT attisdropped AND atttypid='text'::regtype AND attnotnull=(attname='code_new')) <> 2
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid=items AND contype='u'
        AND pg_get_constraintdef(oid)='UNIQUE (code_new)')
    OR EXISTS (SELECT FROM pg_constraint WHERE conrelid=items
        AND conname IN ('production_pending_packing_items_code_old_check','pending_packing_item_has_code'))
    OR to_regclass('foliar_fertilizer.pending_packing_items_old_only_idx') IS NOT NULL
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='foliar_fertilizer.production_pending_packing_movements'::regclass
        AND conname='pending_packing_source_unique' AND convalidated AND contype='u')
  THEN RAISE EXCEPTION '0042_UNEXPECTED_OR_ALREADY_APPLIED'; END IF;
  -- Table ACLs alone do not account for a separate SET ROLE path.
  IF EXISTS (SELECT FROM pg_auth_members WHERE member='foliar_fertilizer_app'::regrole)
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid IN (items,
         'foliar_fertilizer.production_pending_packing_movements'::regclass,
         'foliar_fertilizer.production_pending_packing_history'::regclass)
         AND attnum>0 AND NOT attisdropped AND attacl IS NOT NULL)
  THEN RAISE EXCEPTION '0042_UNEXPECTED_ACCESS_PATH'; END IF;
  IF EXISTS (SELECT FROM foliar_fertilizer.production_pending_packing_items
    WHERE (code_new IS NULL AND code_old IS NULL) OR code_old='' OR code_old<>upper(btrim(code_old))
       OR code_new='' OR code_new<>upper(btrim(code_new)))
    OR EXISTS (SELECT FROM foliar_fertilizer.production_pending_packing_items
        WHERE code_new IS NULL GROUP BY code_old HAVING count(*)>1)
  THEN RAISE EXCEPTION '0042_INVALID_ITEM_DATA'; END IF;
END $check$;

ALTER TABLE foliar_fertilizer.production_pending_packing_items
  ADD CONSTRAINT production_pending_packing_items_code_old_check
    CHECK (code_old <> '' AND code_old = upper(btrim(code_old))),
  ADD CONSTRAINT pending_packing_item_has_code CHECK (code_new IS NOT NULL OR code_old IS NOT NULL);
CREATE UNIQUE INDEX pending_packing_items_old_only_idx
  ON foliar_fertilizer.production_pending_packing_items(code_old) WHERE code_new IS NULL;
ALTER TABLE foliar_fertilizer.production_pending_packing_items ALTER COLUMN code_new DROP NOT NULL;

REVOKE UPDATE, DELETE ON foliar_fertilizer.production_pending_packing_items,
  foliar_fertilizer.production_pending_packing_movements FROM foliar_fertilizer_app RESTRICT;
REVOKE UPDATE, DELETE ON foliar_fertilizer.production_pending_packing_history
  FROM foliar_fertilizer_app RESTRICT;

-- SELECT FOR UPDATE requires UPDATE on at least one column. Never grant
-- edits to item identity, movement keys, creation metadata or audit history.
GRANT UPDATE (updated_at) ON foliar_fertilizer.production_pending_packing_items TO foliar_fertilizer_app;
GRANT UPDATE (item_id,movement_date,quantity,source_document_no,status,remark,updated_at)
  ON foliar_fertilizer.production_pending_packing_movements TO foliar_fertilizer_app;

DO $verify$
DECLARE
  t regclass;
  p text;
  app constant name := 'foliar_fertilizer_app';
  history constant regclass := 'foliar_fertilizer.production_pending_packing_history';
BEGIN
  FOREACH t IN ARRAY ARRAY['foliar_fertilizer.production_pending_packing_items'::regclass,
      'foliar_fertilizer.production_pending_packing_movements'::regclass,history] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
      IF has_table_privilege(app,t,p) IS DISTINCT FROM
          (p IN ('SELECT','INSERT'))
        OR has_table_privilege(app,t,p||' WITH GRANT OPTION')
      THEN RAISE EXCEPTION '0042_UNEXPECTED_ACCESS % %',t,p; END IF;
    END LOOP;
    IF EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=t AND a.attnum>0 AND NOT a.attisdropped
         AND has_column_privilege(app,t,a.attnum,'UPDATE') IS DISTINCT FROM
           (CASE WHEN t=history THEN false
                 WHEN t='foliar_fertilizer.production_pending_packing_items'::regclass THEN a.attname='updated_at'
                 ELSE a.attname IN ('item_id','movement_date','quantity','source_document_no','status','remark','updated_at') END))
      OR has_any_column_privilege(app,t,'REFERENCES')
      OR has_any_column_privilege(app,t,'SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, UPDATE WITH GRANT OPTION')
    THEN RAISE EXCEPTION '0042_UNEXPECTED_COLUMN_ACCESS %',t; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_index WHERE indexrelid='foliar_fertilizer.pending_packing_items_old_only_idx'::regclass
      AND indisvalid AND indisready AND indisunique)
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='foliar_fertilizer.production_pending_packing_items'::regclass
      AND attname='code_new' AND attnotnull)
  THEN RAISE EXCEPTION '0042_POSTFLIGHT'; END IF;
END $verify$;
COMMIT;
