BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0005', 0));

DO $$
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
     OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
     OR NOT pg_has_role('platform_provisioning_worker_login','platform_provisioning_worker','SET')
     OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
  THEN RAISE EXCEPTION 'INVALID_ACCESS_TARGET'; END IF;
END $$;

SET LOCAL ROLE platform_admin_owner;
LOCK TABLE platform_admin.factory_provisioning_jobs IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF to_regprocedure('platform_admin.claim_factory_job()') IS NULL
     OR EXISTS (SELECT 1 FROM platform_admin.factory_provisioning_jobs
             WHERE status='RUNNING' OR (status='PENDING' AND current_step IS NOT NULL))
  THEN RAISE EXCEPTION 'ACCESS_QUEUE_NOT_IDLE'; END IF;
END $$;

-- Extend the original authorization predicate without changing the 0004 API.
-- Older requests without a verified UID need explicit review, never backfill by email.
ALTER VIEW platform_admin.authorized_factory_jobs RENAME TO authorized_factory_requests;
CREATE VIEW platform_admin.authorized_factory_jobs WITH (security_barrier=true) AS
SELECT j.id, min(a.details->>'adminUid') AS admin_uid
FROM platform_admin.authorized_factory_requests q
JOIN platform_admin.factory_provisioning_jobs j ON j.id=q.id
JOIN platform_admin.factories f ON f.id=j.factory_id
JOIN platform_admin.factory_audit_logs a ON a.factory_id=f.id AND a.created_at=j.created_at
  AND a.action='FACTORY_CREATED' AND a.details->>'jobId'=j.id::text
WHERE f.admin_email IS NOT NULL
GROUP BY j.id,f.admin_email
HAVING count(*)=1 AND min(a.details->>'adminEmail')=f.admin_email
  AND min(a.details->>'adminUid') ~ '^[a-zA-Z0-9_-]{1,128}$';
REVOKE ALL ON platform_admin.authorized_factory_jobs FROM PUBLIC, platform_admin_app, platform_provisioning_worker;

-- Scope this constraint to UUID-derived factories. Do not rewrite legacy rows.
ALTER TABLE platform_admin.factory_database_configs ADD CONSTRAINT factory_runtime_secret_reference
  CHECK (schema_name !~ '^factory_[a-f0-9]{32}$' OR (
    schema_name='factory_' || replace(factory_id::text,'-','')
    AND secret_reference IS NOT NULL AND secret_reference ~
      ('^projects/[1-9][0-9]{5,19}/secrets/ionflow-' || schema_name || '-db/versions/1$')
  )) NOT VALID;

-- Hold these locks on the worker connection while the provisioner commits.
CREATE FUNCTION platform_admin.lock_factory_access(
  p_job uuid, p_factory uuid, p_attempt integer, p_step text, p_email text, p_uid text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF session_user <> 'platform_provisioning_worker_login' THEN
    RAISE EXCEPTION 'INVALID_WORKER_SESSION';
  END IF;
  PERFORM j.id FROM platform_admin.factory_provisioning_jobs j
    JOIN platform_admin.factories f ON f.id=j.factory_id
    WHERE j.id=p_job AND j.factory_id=p_factory AND j.attempt=p_attempt
      AND j.status='RUNNING' AND j.current_step=p_step AND f.status='PROVISIONING'
      AND p_step IN ('CONFIGURING_ACCESS','CONFIGURING_STORAGE','CONFIGURING_SALES_HUB','VERIFYING')
      AND f.admin_email=p_email
    FOR UPDATE OF j,f;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM platform_admin.authorized_factory_jobs a
    JOIN platform_admin.factory_provisioning_jobs j ON j.id=a.id
    WHERE a.id=p_job AND j.lease_until > clock_timestamp()
  ) THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM platform_admin.authorized_factory_jobs
                 WHERE id=p_job AND admin_uid=p_uid)
  THEN RAISE EXCEPTION 'FACTORY_ADMIN_UID_MISMATCH'; END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION platform_admin.lock_factory_access(uuid,uuid,integer,text,text,text)
  FROM PUBLIC, platform_admin_app;
GRANT EXECUTE ON FUNCTION platform_admin.lock_factory_access(uuid,uuid,integer,text,text,text)
  TO platform_provisioning_worker;
COMMIT;
