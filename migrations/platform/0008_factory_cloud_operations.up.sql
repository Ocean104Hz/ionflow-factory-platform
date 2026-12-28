BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0008',0));
DO $$ BEGIN
 IF session_user<>'platform_bootstrap_admin' OR current_user<>session_user OR current_database()<>'production'
 OR current_setting('server_version_num')::integer/10000<>18
 OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
 THEN RAISE EXCEPTION 'INVALID_AUTOMATION_TARGET'; END IF;
END $$;
SET LOCAL ROLE platform_admin_owner;
LOCK TABLE platform_admin.factory_provisioning_jobs IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF to_regprocedure('platform_admin.set_factory_suspended(uuid,text,boolean,timestamptz)') IS NULL
 OR EXISTS (SELECT FROM platform_admin.factory_provisioning_jobs
   WHERE status='RUNNING' OR (status='PENDING' AND current_step IS NOT NULL))
 THEN RAISE EXCEPTION 'AUTOMATION_QUEUE_NOT_READY'; END IF;
END $$;

ALTER TABLE platform_admin.factory_database_configs
 DROP CONSTRAINT factory_runtime_secret_reference,
 ADD CONSTRAINT factory_runtime_secret_reference CHECK (schema_name !~ '^factory_[a-f0-9]{32}$' OR (
   schema_name='factory_'||replace(factory_id::text,'-','') AND secret_reference IS NOT NULL
   AND secret_reference ~ ('^projects/[1-9][0-9]{5,19}/secrets/ionflow-'||schema_name||'-db/versions/[1-9][0-9]{0,18}$')
 )) NOT VALID;
ALTER TABLE platform_admin.factory_database_configs VALIDATE CONSTRAINT factory_runtime_secret_reference;

-- Only references and opaque operation identifiers. Never store credentials.
CREATE TABLE platform_admin.factory_cloud_operations (
 job_id uuid NOT NULL REFERENCES platform_admin.factory_provisioning_jobs(id),
 factory_id uuid NOT NULL REFERENCES platform_admin.factories(id),
 previous_ref text NOT NULL,
 operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 requested_at timestamptz,
 candidate text UNIQUE,
 published_at timestamptz,
 identities text,
 PRIMARY KEY(job_id,previous_ref)
);
REVOKE ALL ON platform_admin.factory_cloud_operations FROM PUBLIC,platform_admin_app,platform_provisioning_worker;

CREATE FUNCTION platform_admin.heartbeat_factory_job(p_job uuid,p_factory uuid,p_attempt int,p_step text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF session_user<>'platform_provisioning_worker_login' THEN RAISE EXCEPTION 'INVALID_WORKER_SESSION'; END IF;
 UPDATE platform_admin.factory_provisioning_jobs j SET lease_until=clock_timestamp()+interval '12 minutes'
 WHERE j.id=p_job AND j.factory_id=p_factory AND j.attempt=p_attempt AND j.current_step=p_step
 AND j.status='RUNNING' AND j.lease_until>clock_timestamp()
 AND EXISTS(SELECT FROM platform_admin.authorized_factory_jobs WHERE id=p_job)
 AND EXISTS(SELECT FROM platform_admin.factories WHERE id=p_factory AND status='PROVISIONING');
 RETURN FOUND;
END $$;

-- RESERVE commits before the single non-idempotent addVersion call.
-- A rotation must keep the factory suspended through login verification.
CREATE FUNCTION platform_admin.cloud_operation(p_job uuid,p_factory uuid,p_attempt int,p_previous text,p_action text,p_value text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 op platform_admin.factory_cloud_operations%ROWTYPE;
 sent boolean:=false;
 current_ref text;
 current_step_name text;
BEGIN
 IF session_user<>'platform_provisioning_worker_login' OR p_previous IS NULL OR p_action IS NULL
 THEN RAISE EXCEPTION 'INVALID_WORKER_SESSION'; END IF;
 IF p_previous='' THEN
   SELECT j.current_step INTO current_step_name FROM platform_admin.factory_provisioning_jobs j
    JOIN platform_admin.factories f ON f.id=j.factory_id
    WHERE j.id=p_job AND j.factory_id=p_factory AND j.attempt=p_attempt AND j.status='RUNNING'
    AND f.status='PROVISIONING' AND j.lease_until>clock_timestamp()
    AND j.current_step IN ('CONFIGURING_ACCESS','CONFIGURING_STORAGE','CONFIGURING_SALES_HUB','VERIFYING')
    FOR UPDATE OF j,f;
   IF NOT FOUND OR NOT EXISTS (SELECT FROM platform_admin.authorized_factory_jobs WHERE id=p_job)
      OR (p_action IN ('PREPARE','RESERVE','PIN') AND current_step_name<>'CONFIGURING_ACCESS')
      OR (p_action='IDENTITIES' AND current_step_name<>'CONFIGURING_SALES_HUB')
   THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;
 ELSE
   SELECT c.secret_reference INTO current_ref FROM platform_admin.factories f
     JOIN platform_admin.factory_database_configs c ON c.factory_id=f.id
     JOIN platform_admin.factory_provisioning_jobs j ON j.factory_id=f.id
     JOIN platform_admin.factory_suspensions s ON s.factory_id=f.id AND s.job_id=j.id
     WHERE f.id=p_factory AND f.status='INACTIVE' AND s.suspended_at=f.updated_at
       AND j.id=p_job AND j.status='COMPLETED' AND j.current_step='COMPLETED'
       AND c.schema_name='factory_'||replace(p_factory::text,'-','')
       AND c.app_role=c.schema_name||'_app' AND c.owner_role=c.schema_name||'_owner'
       AND c.database_name=current_database()
       AND c.instance_connection_name='ionflow-data-prod:asia-southeast3:ionflow-central-postgres'
     FOR UPDATE OF f,c;
   IF NOT FOUND OR p_action='IDENTITIES' THEN RAISE EXCEPTION 'ROTATION_NOT_SUSPENDED'; END IF;
   IF current_ref IS DISTINCT FROM p_previous THEN
     SELECT * INTO op FROM platform_admin.factory_cloud_operations
       WHERE job_id=p_job AND factory_id=p_factory AND previous_ref=p_previous AND candidate=current_ref AND published_at IS NOT NULL;
     IF FOUND AND p_action='PREPARE' THEN RETURN jsonb_build_object('published',true,'ref',op.candidate); END IF;
     RAISE EXCEPTION 'ROTATION_VERSION_CONFLICT';
   END IF;
 END IF;
 IF p_action='PREPARE' THEN
   INSERT INTO platform_admin.factory_cloud_operations(job_id,factory_id,previous_ref) VALUES(p_job,p_factory,p_previous)
     ON CONFLICT (job_id,previous_ref) DO NOTHING;
 END IF;
 SELECT * INTO STRICT op FROM platform_admin.factory_cloud_operations
 WHERE job_id=p_job AND factory_id=p_factory AND previous_ref=p_previous FOR UPDATE;
 IF p_action='RESERVE' AND op.requested_at IS NULL THEN
   UPDATE platform_admin.factory_cloud_operations SET requested_at=clock_timestamp() WHERE operation_id=op.operation_id;
   sent:=true;
 ELSIF p_action='PIN' THEN
   IF op.requested_at IS NULL OR p_value IS NULL OR p_value !~
      ('^projects/[1-9][0-9]{5,19}/secrets/ionflow-factory_'||replace(p_factory::text,'-','')||'-db/versions/[1-9][0-9]{0,18}$')
     OR (op.candidate IS NOT NULL AND op.candidate<>p_value)
     OR (p_previous<>'' AND (split_part(p_previous,'/versions/',1)<>split_part(p_value,'/versions/',1)
       OR split_part(p_previous,'/versions/',2)::numeric>=split_part(p_value,'/versions/',2)::numeric))
   THEN RAISE EXCEPTION 'INVALID_CREDENTIAL_VERSION'; END IF;
   UPDATE platform_admin.factory_cloud_operations SET candidate=p_value WHERE operation_id=op.operation_id;
 ELSIF p_action='IDENTITIES' THEN
   IF op.candidate IS NULL OR p_value IS NULL OR p_value !~ '^[0-9]{6,30}:[0-9]{6,30}$'
      OR (op.identities IS NOT NULL AND op.identities<>p_value) THEN RAISE EXCEPTION 'IDENTITY_CONFLICT'; END IF;
   UPDATE platform_admin.factory_cloud_operations SET identities=p_value WHERE operation_id=op.operation_id;
 ELSIF p_action='PUBLISH' THEN
   IF p_previous='' OR op.candidate IS NULL OR op.candidate IS DISTINCT FROM p_value THEN RAISE EXCEPTION 'ROTATION_VERSION_CONFLICT'; END IF;
   UPDATE platform_admin.factory_database_configs SET secret_reference=op.candidate
      WHERE factory_id=p_factory AND secret_reference=p_previous;
   IF NOT FOUND THEN RAISE EXCEPTION 'ROTATION_VERSION_CONFLICT'; END IF;
   UPDATE platform_admin.factory_cloud_operations SET published_at=clock_timestamp() WHERE operation_id=op.operation_id;
   INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
     VALUES(p_factory,'system:provisioning-worker','FACTORY_CREDENTIAL_ROTATED',jsonb_build_object('operation',op.operation_id));
 ELSIF p_action NOT IN ('PREPARE','READ','RESERVE') THEN RAISE EXCEPTION 'INVALID_CLOUD_ACTION';
 END IF;
 RETURN jsonb_build_object('operation',op.operation_id,'ref',op.candidate,'send',sent,
   'requested',op.requested_at IS NOT NULL,'identities',op.identities);
END $$;

CREATE FUNCTION platform_admin.guard_factory_credential()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.schema_name ~ '^factory_[0-9a-f]{32}$' THEN
   UPDATE platform_admin.factory_cloud_operations op SET published_at=clock_timestamp()
     FROM platform_admin.factory_provisioning_jobs j
     WHERE op.factory_id=NEW.factory_id AND op.job_id=j.id AND j.factory_id=NEW.factory_id
     AND j.status='RUNNING' AND j.current_step='VERIFYING' AND j.lease_until>clock_timestamp()
     AND op.previous_ref='' AND op.candidate=NEW.secret_reference AND op.published_at IS NULL AND op.identities IS NOT NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CLOUD_PROOF'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER factory_credential_guard BEFORE INSERT ON platform_admin.factory_database_configs
 FOR EACH ROW EXECUTE FUNCTION platform_admin.guard_factory_credential();
REVOKE ALL ON FUNCTION platform_admin.guard_factory_credential() FROM PUBLIC,platform_admin_app;

CREATE FUNCTION platform_admin.guard_factory_rotation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM platform_admin.factory_cloud_operations WHERE factory_id=OLD.factory_id
      AND previous_ref<>'' AND published_at IS NULL) THEN RAISE EXCEPTION 'ROTATION_PENDING'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER factory_rotation_guard BEFORE DELETE ON platform_admin.factory_suspensions
 FOR EACH ROW EXECUTE FUNCTION platform_admin.guard_factory_rotation();
REVOKE ALL ON FUNCTION platform_admin.guard_factory_rotation(),
 platform_admin.heartbeat_factory_job(uuid,uuid,int,text), platform_admin.cloud_operation(uuid,uuid,int,text,text,text)
 FROM PUBLIC,platform_admin_app;
GRANT EXECUTE ON FUNCTION platform_admin.heartbeat_factory_job(uuid,uuid,int,text),
 platform_admin.cloud_operation(uuid,uuid,int,text,text,text) TO platform_provisioning_worker;
COMMIT;
