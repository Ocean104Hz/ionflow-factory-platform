BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0009',0));
DO $$ BEGIN
 IF session_user <> 'platform_bootstrap_admin' OR current_user <> session_user
    OR current_database() <> 'production' OR current_setting('server_version_num')::int/10000 <> 18
    OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
 THEN RAISE EXCEPTION 'INVALID_ACTIVATION_TARGET'; END IF;
END $$;
SET LOCAL ROLE platform_admin_owner;
LOCK TABLE platform_admin.factory_provisioning_jobs IN ACCESS EXCLUSIVE MODE;
-- This rollout is for the verified 0008 registry with no completed platform
-- factories. Never infer Hub approval for an existing or in-flight provisioning.
DO $$ BEGIN
 IF to_regprocedure('platform_admin.cloud_operation(uuid,uuid,integer,text,text,text)') IS NULL
 OR to_regprocedure('platform_admin.transition_factory_job(uuid,uuid,integer,text,text,text,text)') IS NULL
 OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='platform_admin.factory_database_configs'::regclass
    AND tgname='factory_credential_guard' AND tgenabled='O'
    AND tgfoid='platform_admin.guard_factory_credential()'::regprocedure)
 OR EXISTS (SELECT FROM platform_admin.factory_provisioning_jobs j WHERE status IN ('RUNNING','COMPLETED')
   OR (status='PENDING' AND (attempt<>0 OR current_step IS NOT NULL OR started_at IS NOT NULL
     OR lease_until IS NOT NULL OR retry_after IS NOT NULL OR error_code IS NOT NULL OR completed_at IS NOT NULL
     OR NOT EXISTS (SELECT FROM platform_admin.authorized_factory_jobs a WHERE a.id=j.id))))
 OR EXISTS (SELECT FROM platform_admin.factory_cloud_operations)
 THEN RAISE EXCEPTION 'ACTIVATION_BASELINE_CONFLICT'; END IF;
END $$;

ALTER TABLE platform_admin.factory_provisioning_jobs
 ADD COLUMN hub_status text NOT NULL DEFAULT 'DISCONNECTED',
 ADD COLUMN hub_claim uuid,
 ADD COLUMN hub_lease_until timestamptz,
 ADD CONSTRAINT independent_hub_state CHECK (
   hub_status IN ('DISCONNECTED','CLAIMED','CONNECTING','WAITING_APPROVAL','CONNECTED','FAILED')
   AND (hub_status='DISCONNECTED' OR (status='COMPLETED' AND current_step IS NOT DISTINCT FROM 'COMPLETED'))
   AND (hub_status IN ('CLAIMED','CONNECTING'))=(hub_claim IS NOT NULL)
   AND (hub_status IN ('CLAIMED','CONNECTING'))=(hub_lease_until IS NOT NULL));

-- Preserve the 0004 transaction, attempt fence, retry policy and audit.
-- Storage advances directly to internal verification.
CREATE OR REPLACE FUNCTION platform_admin.transition_factory_job(
  p_job uuid, p_factory uuid, p_attempt integer, p_step text,
  p_action text, p_error text, p_secret text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  target text;
  outcome text;
  base_name text;
BEGIN
  IF session_user <> 'platform_provisioning_worker_login' THEN
    RAISE EXCEPTION 'INVALID_WORKER_SESSION';
  END IF;
  PERFORM j.id FROM platform_admin.factory_provisioning_jobs j
    JOIN platform_admin.factories f ON f.id=j.factory_id
    WHERE j.id=p_job AND j.factory_id=p_factory AND j.attempt=p_attempt
      AND j.status='RUNNING' AND j.current_step=p_step AND f.status='PROVISIONING'
    FOR UPDATE OF j,f;
  IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM platform_admin.authorized_factory_jobs a
      JOIN platform_admin.factory_provisioning_jobs j ON j.id=a.id
      WHERE a.id=p_job AND j.lease_until > clock_timestamp()
  ) THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;

  target := p_step;
  IF p_action='ADVANCE' AND p_error IS NULL AND p_secret IS NULL THEN
    target := CASE p_step
      WHEN 'PROVISIONING_DATABASE' THEN 'CONFIGURING_ACCESS'
      WHEN 'CONFIGURING_ACCESS' THEN 'CONFIGURING_STORAGE'
      WHEN 'CONFIGURING_STORAGE' THEN 'VERIFYING' END;
    IF target IS NULL THEN RAISE EXCEPTION 'INVALID_JOB_STEP'; END IF;
    outcome := 'RUNNING';
  ELSIF p_action IN ('FAIL','RETRY') AND p_error=p_step || '_FAILED' AND p_secret IS NULL THEN
    outcome := CASE WHEN p_action='RETRY' AND p_attempt<3 THEN 'PENDING' ELSE 'FAILED' END;
  ELSIF p_action='COMPLETE' AND p_step='VERIFYING' AND p_error IS NULL
    AND p_secret ~ '^projects/[a-z0-9-]+/secrets/[A-Za-z0-9_-]+/versions/[1-9][0-9]*$' THEN
    base_name := 'factory_' || replace(p_factory::text,'-','');
    IF NOT EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles o ON o.oid=n.nspowner
        JOIN pg_roles a ON a.rolname=base_name || '_app'
        WHERE n.nspname=base_name AND o.rolname=base_name || '_owner'
          AND has_schema_privilege(a.oid,n.oid,'USAGE')
          AND NOT has_schema_privilege(a.oid,n.oid,'CREATE')) THEN
      RAISE EXCEPTION 'FACTORY_DATABASE_NOT_READY';
    END IF;
    INSERT INTO platform_admin.factory_database_configs
      (factory_id,instance_connection_name,database_name,schema_name,owner_role,app_role,secret_reference)
      VALUES (p_factory,'ionflow-data-prod:asia-southeast3:ionflow-central-postgres','production',
              base_name,base_name || '_owner',base_name || '_app',p_secret);
    outcome := 'COMPLETED';
    target := 'COMPLETED';
  ELSE
    RAISE EXCEPTION 'INVALID_JOB_TRANSITION';
  END IF;

  UPDATE platform_admin.factory_provisioning_jobs
    SET status=outcome,current_step=target,error_code=p_error,
        lease_until=CASE WHEN outcome='RUNNING' THEN clock_timestamp()+interval '12 minutes' END,
        retry_after=CASE WHEN outcome='PENDING' THEN clock_timestamp()+p_attempt*interval '1 minute' END,
        completed_at=CASE WHEN outcome IN ('FAILED','COMPLETED') THEN clock_timestamp() END
    WHERE id=p_job AND lease_until>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;
  IF outcome IN ('FAILED','COMPLETED') THEN
    UPDATE platform_admin.factories SET status=CASE WHEN outcome='FAILED' THEN 'FAILED' ELSE 'ACTIVE' END,
      updated_at=clock_timestamp() WHERE id=p_factory AND status='PROVISIONING';
    IF NOT FOUND THEN RAISE EXCEPTION 'FACTORY_STATUS_CONFLICT'; END IF;
  END IF;
  INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
    VALUES (p_factory,'system:provisioning-worker','FACTORY_PROVISIONING_' ||
      CASE outcome WHEN 'PENDING' THEN 'RETRY' WHEN 'RUNNING' THEN 'ADVANCED' ELSE outcome END,
      jsonb_build_object('jobId',p_job,'attempt',p_attempt,'step',target,'errorCode',p_error));
  RETURN CASE WHEN outcome='RUNNING' THEN target ELSE outcome END;
END $$;

CREATE OR REPLACE FUNCTION platform_admin.guard_factory_credential()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.schema_name ~ '^factory_[0-9a-f]{32}$' THEN
   UPDATE platform_admin.factory_cloud_operations op SET published_at=clock_timestamp()
     FROM platform_admin.factory_provisioning_jobs j
     WHERE op.factory_id=NEW.factory_id AND op.job_id=j.id AND j.factory_id=NEW.factory_id
     AND j.status='RUNNING' AND j.current_step='VERIFYING' AND j.lease_until>clock_timestamp()
     AND j.hub_status='DISCONNECTED' AND op.requested_at IS NOT NULL
     AND op.previous_ref='' AND op.candidate=NEW.secret_reference AND op.published_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CLOUD_PROOF'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- A separate, operator-requested connection uses the original job as the
-- external idempotency key. Only the current lease holder may publish a result.
CREATE FUNCTION platform_admin.factory_hub_link(p_job uuid,p_factory uuid,p_claim uuid,p_action text,p_pin text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 link record;
 next_status text;
BEGIN
 IF session_user <> 'platform_provisioning_worker_login' OR p_claim IS NULL OR p_action IS NULL
 THEN RAISE EXCEPTION 'INVALID_HUB_WORKER'; END IF;
 SELECT j.hub_status,j.hub_claim,j.hub_lease_until,j.attempt,f.code,f.name,op.identities
 INTO link FROM platform_admin.factory_provisioning_jobs j
 JOIN platform_admin.factories f ON f.id=j.factory_id
 JOIN platform_admin.factory_database_configs c ON c.factory_id=f.id
 JOIN platform_admin.factory_cloud_operations op ON op.job_id=j.id AND op.factory_id=f.id
    AND op.previous_ref='' AND op.published_at IS NOT NULL
 WHERE j.id=p_job AND f.id=p_factory AND f.status='ACTIVE'
   AND j.status='COMPLETED' AND j.current_step='COMPLETED' AND j.completed_at IS NOT NULL
   AND j.error_code IS NULL AND j.lease_until IS NULL AND j.attempt BETWEEN 1 AND 3
   AND c.database_name=current_database()
   AND c.instance_connection_name='ionflow-data-prod:asia-southeast3:ionflow-central-postgres'
   AND c.schema_name='factory_'||replace(p_factory::text,'-','')
   AND c.app_role=c.schema_name||'_app' AND c.owner_role=c.schema_name||'_owner'
   AND c.secret_reference IS NOT NULL
 FOR UPDATE OF j,f,op;
 IF NOT FOUND THEN RAISE EXCEPTION 'HUB_FACTORY_NOT_ACTIVE'; END IF;
 IF p_action='CLAIM' AND p_pin IS NULL THEN
   IF link.hub_status='CONNECTED' THEN RETURN jsonb_build_object('status','CONNECTED'); END IF;
   IF link.hub_lease_until>clock_timestamp() THEN RAISE EXCEPTION 'HUB_LINK_BUSY'; END IF;
   next_status := 'CLAIMED';
 ELSE
   IF link.hub_status NOT IN ('CLAIMED','CONNECTING') OR link.hub_claim IS DISTINCT FROM p_claim
     OR link.hub_lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'HUB_FENCE_REJECTED'; END IF;
   IF p_action='PIN' AND link.hub_status='CLAIMED' THEN
     IF p_pin IS NULL OR p_pin !~ '^[0-9]{6,30}:[0-9]{6,30}$'
       OR split_part(p_pin,':',1)=split_part(p_pin,':',2)
       OR (link.identities IS NOT NULL AND link.identities<>p_pin)
     THEN RAISE EXCEPTION 'IDENTITY_CONFLICT'; END IF;
     UPDATE platform_admin.factory_cloud_operations SET identities=p_pin
       WHERE job_id=p_job AND factory_id=p_factory AND previous_ref='';
     UPDATE platform_admin.factory_provisioning_jobs SET hub_status='CONNECTING' WHERE id=p_job;
     RETURN jsonb_build_object('status','PINNED');
   ELSIF link.hub_status='CONNECTING' AND p_action IN ('CONNECTED','WAITING_APPROVAL')
     AND p_pin IS NOT NULL AND link.identities=p_pin THEN
     next_status := p_action;
   ELSIF p_action='FAILED' AND p_pin IS NULL THEN
     next_status := 'FAILED';
   ELSE RAISE EXCEPTION 'INVALID_HUB_TRANSITION'; END IF;
 END IF;
 UPDATE platform_admin.factory_provisioning_jobs
 SET hub_status=next_status,
     hub_claim=CASE WHEN next_status='CLAIMED' THEN p_claim END,
     hub_lease_until=CASE WHEN next_status='CLAIMED' THEN clock_timestamp()+interval '12 minutes' END
 WHERE id=p_job AND factory_id=p_factory;
 INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
 VALUES(p_factory,'system:provisioning-worker','FACTORY_HUB_'||next_status,jsonb_build_object('jobId',p_job));
 RETURN jsonb_build_object('status',next_status,'attempt',link.attempt,'factoryCode',link.code,
     'factoryName',link.name,'identities',link.identities);
END $$;
REVOKE EXECUTE ON FUNCTION platform_admin.factory_hub_approval(uuid,uuid,integer,text) FROM platform_provisioning_worker;
REVOKE ALL ON FUNCTION platform_admin.factory_hub_link(uuid,uuid,uuid,text,text) FROM PUBLIC,platform_admin_app;
GRANT EXECUTE ON FUNCTION platform_admin.factory_hub_link(uuid,uuid,uuid,text,text) TO platform_provisioning_worker;
DO $$ BEGIN
 IF has_function_privilege('platform_admin_app','platform_admin.factory_hub_link(uuid,uuid,uuid,text,text)','EXECUTE')
 OR has_function_privilege('platform_provisioning_worker_login','platform_admin.factory_hub_link(uuid,uuid,uuid,text,text)','EXECUTE')
 OR NOT has_function_privilege('platform_provisioning_worker','platform_admin.factory_hub_link(uuid,uuid,uuid,text,text)','EXECUTE')
 OR has_column_privilege('platform_admin_app','platform_admin.factory_provisioning_jobs','hub_status','UPDATE')
 OR has_column_privilege('platform_provisioning_worker','platform_admin.factory_provisioning_jobs','hub_status','UPDATE')
 THEN RAISE EXCEPTION 'INVALID_HUB_GRANTS'; END IF;
END $$;
COMMIT;
