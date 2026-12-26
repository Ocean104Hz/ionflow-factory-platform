BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0006',0));
DO $$ BEGIN
 IF session_user<>'platform_bootstrap_admin' OR current_user<>session_user OR current_database()<>'production'
 OR current_setting('server_version_num')::integer/10000<>18
 OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
 THEN RAISE EXCEPTION 'INVALID_APPROVAL_TARGET'; END IF;
END $$;
SET LOCAL ROLE platform_admin_owner;
LOCK TABLE platform_admin.factory_provisioning_jobs IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF to_regprocedure('platform_admin.lock_factory_access(uuid,uuid,integer,text,text,text)') IS NULL
 OR EXISTS (SELECT 1 FROM platform_admin.factory_provisioning_jobs WHERE status='RUNNING')
 THEN RAISE EXCEPTION 'INVALID_APPROVAL_QUEUE'; END IF;
END $$;

-- Keep the monotonic attempt fence. Waiting is independent of failed attempts.
CREATE FUNCTION platform_admin.factory_hub_approval(p_job uuid,p_factory uuid,p_attempt integer,p_action text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF session_user<>'platform_provisioning_worker_login' THEN RAISE EXCEPTION 'INVALID_WORKER_SESSION'; END IF;
 PERFORM j.id FROM platform_admin.factory_provisioning_jobs j
 JOIN platform_admin.factories f ON j.factory_id=f.id
 WHERE j.id=p_job AND j.factory_id=p_factory AND j.attempt=p_attempt
 AND j.current_step='CONFIGURING_SALES_HUB' AND f.status='PROVISIONING'
 FOR UPDATE OF j,f;
 IF NOT FOUND OR NOT EXISTS (SELECT FROM platform_admin.authorized_factory_jobs WHERE id=p_job)
 THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;
 IF p_action='WAIT' THEN
   UPDATE platform_admin.factory_provisioning_jobs SET status='PENDING',lease_until=NULL,
     retry_after='infinity',error_code='HUB_APPROVAL_REQUIRED'
   WHERE id=p_job AND status='RUNNING' AND lease_until>clock_timestamp() AND attempt<3;
 ELSIF p_action='RESUME' THEN
   UPDATE platform_admin.factory_provisioning_jobs SET retry_after=NULL,error_code=NULL
   WHERE id=p_job AND status='PENDING' AND retry_after='infinity' AND error_code='HUB_APPROVAL_REQUIRED';
 ELSE RAISE EXCEPTION 'INVALID_APPROVAL_ACTION'; END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'JOB_FENCE_REJECTED'; END IF;
 INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
 VALUES(p_factory,'system:provisioning-worker','FACTORY_HUB_'||p_action,
 jsonb_build_object('jobId',p_job,'attempt',p_attempt));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION platform_admin.factory_hub_approval(uuid,uuid,integer,text) FROM PUBLIC,platform_admin_app;
GRANT EXECUTE ON FUNCTION platform_admin.factory_hub_approval(uuid,uuid,integer,text) TO platform_provisioning_worker;
COMMIT;
