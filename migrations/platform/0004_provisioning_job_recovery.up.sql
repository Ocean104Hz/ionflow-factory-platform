BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0004', 0));

DO $$
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
     OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
     OR NOT pg_has_role('platform_provisioning_worker_login','platform_provisioning_worker','SET')
     OR NOT pg_has_role('platform_schema_provisioner_login','platform_schema_provisioner','SET')
     OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
  THEN RAISE EXCEPTION 'INVALID_QUEUE_TARGET'; END IF;
END $$;

SET LOCAL ROLE platform_admin_owner;
LOCK TABLE platform_admin.factory_provisioning_jobs IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM platform_admin.factory_provisioning_jobs
             WHERE status='RUNNING' OR (status='PENDING' AND current_step IS NOT NULL))
    OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid='platform_admin.factory_one_pending_job'::regclass
        AND indisunique AND indisvalid AND indrelid='platform_admin.factory_provisioning_jobs'::regclass)
  THEN RAISE EXCEPTION 'QUEUE_PREFLIGHT_FAILED'; END IF;
END $$;

ALTER TABLE platform_admin.factory_provisioning_jobs
  ADD COLUMN attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  ADD COLUMN lease_until timestamptz,
  ADD COLUMN retry_after timestamptz,
  ADD CONSTRAINT job_lease_state CHECK ((status='RUNNING') = (lease_until IS NOT NULL)),
  ADD CONSTRAINT job_retry_state CHECK (retry_after IS NULL OR status='PENDING');

-- The web service writes all three rows in one transaction using now() defaults.
-- Do not accept a later audit entry, changed metadata or a disabled requester.
CREATE VIEW platform_admin.authorized_factory_jobs WITH (security_barrier=true) AS
SELECT j.id FROM platform_admin.factory_provisioning_jobs j
JOIN platform_admin.factories f ON f.id=j.factory_id
WHERE f.status='PROVISIONING' AND f.created_at=j.created_at AND f.updated_at=f.created_at
  AND NOT EXISTS (SELECT 1 FROM platform_admin.factory_database_configs c WHERE c.factory_id=f.id)
  AND EXISTS (
    SELECT 1 FROM platform_admin.factory_audit_logs a
    JOIN platform_admin.platform_admins u ON u.firebase_uid=a.actor_uid AND u.is_active
    WHERE a.factory_id=f.id AND a.created_at=j.created_at AND a.action='FACTORY_CREATED'
      AND a.details->>'jobId'=j.id::text AND a.details->>'status'='PROVISIONING'
      AND a.details->>'code'=f.code AND a.details->>'name'=f.name
  );
REVOKE ALL ON platform_admin.authorized_factory_jobs FROM PUBLIC, platform_admin_app, platform_provisioning_worker;

-- The worker can inspect state, but cannot bypass the attempt/step checks with DML.
REVOKE UPDATE(status,updated_at) ON platform_admin.factories FROM platform_provisioning_worker;
REVOKE UPDATE(status,current_step,error_code,started_at,completed_at)
  ON platform_admin.factory_provisioning_jobs FROM platform_provisioning_worker;
REVOKE INSERT ON platform_admin.factory_database_configs, platform_admin.factory_audit_logs
  FROM platform_provisioning_worker;

CREATE FUNCTION platform_admin.claim_factory_job()
RETURNS TABLE(job_id uuid, factory_id uuid, factory_code text, factory_name text,
              admin_email text, attempt integer, step text, exhausted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  candidate record;
  expired boolean;
BEGIN
  IF session_user <> 'platform_provisioning_worker_login' THEN
    RAISE EXCEPTION 'INVALID_WORKER_SESSION';
  END IF;
  SELECT j.id,j.factory_id,j.status,j.attempt,j.current_step,f.code,f.name,f.admin_email
    INTO candidate FROM platform_admin.factory_provisioning_jobs j
    JOIN platform_admin.factories f ON f.id=j.factory_id
    WHERE f.status='PROVISIONING' AND (
      (j.status='PENDING' AND (j.retry_after IS NULL OR j.retry_after <= clock_timestamp()))
      OR (j.status='RUNNING' AND j.lease_until <= clock_timestamp()))
      AND EXISTS (SELECT 1 FROM platform_admin.authorized_factory_jobs a WHERE a.id=j.id)
    ORDER BY j.created_at,j.id LIMIT 1 FOR UPDATE OF j,f SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  expired := candidate.status='RUNNING';
  exhausted := candidate.attempt >= 3;
  job_id := candidate.id;
  factory_id := candidate.factory_id;
  factory_code := candidate.code;
  factory_name := candidate.name;
  admin_email := candidate.admin_email;
  step := coalesce(candidate.current_step,'PROVISIONING_DATABASE');
  IF exhausted THEN
    attempt := candidate.attempt;
    UPDATE platform_admin.factory_provisioning_jobs j SET status='FAILED',
      error_code='LEASE_EXHAUSTED', completed_at=clock_timestamp(), lease_until=NULL, retry_after=NULL
      WHERE j.id=candidate.id;
    UPDATE platform_admin.factories f SET status='FAILED',updated_at=clock_timestamp()
      WHERE f.id=candidate.factory_id;
  ELSE
    UPDATE platform_admin.factory_provisioning_jobs j
      SET status='RUNNING',current_step=step,attempt=j.attempt+1,
          started_at=clock_timestamp(),lease_until=clock_timestamp()+interval '12 minutes',
          retry_after=NULL,error_code=NULL
      WHERE j.id=candidate.id RETURNING j.attempt INTO attempt;
  END IF;
  INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
    VALUES (candidate.factory_id,'system:provisioning-worker',
      CASE WHEN exhausted THEN 'FACTORY_PROVISIONING_EXHAUSTED'
           WHEN expired THEN 'FACTORY_PROVISIONING_RECLAIMED' ELSE 'FACTORY_PROVISIONING_CLAIMED' END,
      jsonb_build_object('jobId',job_id,'attempt',attempt,'step',step));
  RETURN NEXT;
END $$;

CREATE FUNCTION platform_admin.transition_factory_job(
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
      WHEN 'CONFIGURING_STORAGE' THEN 'CONFIGURING_SALES_HUB'
      WHEN 'CONFIGURING_SALES_HUB' THEN 'VERIFYING' END;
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

REVOKE ALL ON FUNCTION platform_admin.claim_factory_job(),
  platform_admin.transition_factory_job(uuid,uuid,integer,text,text,text,text)
  FROM PUBLIC,platform_admin_app;
GRANT EXECUTE ON FUNCTION platform_admin.claim_factory_job(),
  platform_admin.transition_factory_job(uuid,uuid,integer,text,text,text,text)
  TO platform_provisioning_worker;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE c.relnamespace='platform_admin'::regnamespace AND c.relkind='r'
      AND a.attnum>0 AND NOT a.attisdropped
      AND (has_column_privilege('platform_provisioning_worker',c.oid,a.attnum,'INSERT,UPDATE')
        OR has_table_privilege('platform_provisioning_worker',c.oid,'DELETE,TRUNCATE'))
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p WHERE p.pronamespace='platform_admin'::regnamespace
      AND p.proname IN ('claim_factory_job','transition_factory_job')
      AND (has_function_privilege('platform_admin_app',p.oid,'EXECUTE')
        OR has_function_privilege('platform_provisioning_worker_login',p.oid,'EXECUTE')
        OR NOT has_function_privilege('platform_provisioning_worker',p.oid,'EXECUTE'))
  ) THEN RAISE EXCEPTION 'UNSAFE_QUEUE_GRANTS'; END IF;
END $$;
COMMIT;
