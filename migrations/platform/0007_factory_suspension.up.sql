BEGIN;
SET LOCAL search_path TO pg_catalog,pg_temp;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0007',0));
DO $$ BEGIN
 IF session_user <> 'platform_bootstrap_admin' OR current_user <> session_user OR current_database() <> 'production'
 OR current_setting('server_version_num')::integer/10000 <> 18
 OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
 THEN RAISE EXCEPTION 'INVALID_SUSPENSION_TARGET'; END IF;
END $$;
SET LOCAL ROLE platform_admin_owner;
DO $$ BEGIN
 IF has_column_privilege('platform_admin_app','platform_admin.factories','status','UPDATE')
 OR to_regprocedure('platform_admin.factory_hub_approval(uuid,uuid,integer,text)') IS NULL
 THEN RAISE EXCEPTION 'INVALID_SUSPENSION_TARGET'; END IF;
END $$;

-- Only this function can record a suspension eligible for a later resume.
CREATE TABLE platform_admin.factory_suspensions (
  factory_id uuid PRIMARY KEY REFERENCES platform_admin.factories(id),
  job_id uuid NOT NULL REFERENCES platform_admin.factory_provisioning_jobs(id),
  suspended_at timestamptz NOT NULL
);
REVOKE ALL ON platform_admin.factory_suspensions FROM PUBLIC, platform_admin_app;

CREATE FUNCTION platform_admin.set_factory_suspended(p_id uuid,p_uid text,p_suspend boolean,p_version timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  v_job uuid;
  v_version timestamptz;
  v_stamp timestamptz;
BEGIN
  PERFORM 1 FROM platform_admin.platform_admins WHERE firebase_uid=p_uid AND is_active FOR SHARE;
  IF NOT FOUND OR p_suspend IS NULL THEN RETURN false; END IF;

  SELECT updated_at INTO v_version FROM platform_admin.factories
    WHERE id=p_id AND status=CASE WHEN p_suspend THEN 'ACTIVE' ELSE 'INACTIVE' END
    AND date_trunc('milliseconds',updated_at)=p_version FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT j.id INTO STRICT v_job FROM platform_admin.factory_provisioning_jobs j
    JOIN platform_admin.factory_database_configs c ON c.factory_id=j.factory_id
    WHERE j.factory_id=p_id AND j.status='COMPLETED' AND j.current_step='COMPLETED'
      AND j.completed_at IS NOT NULL AND j.lease_until IS NULL AND j.error_code IS NULL
      AND c.schema_name='factory_'||replace(p_id::text,'-','')
      AND c.app_role=c.schema_name||'_app' AND c.owner_role=c.schema_name||'_owner'
      AND c.database_name=current_database() AND c.secret_reference IS NOT NULL FOR SHARE;
  v_stamp:=greatest(clock_timestamp(),v_version+interval '1 millisecond');
  IF p_suspend THEN
    INSERT INTO platform_admin.factory_suspensions VALUES (p_id,v_job,v_stamp);
  ELSE
    DELETE FROM platform_admin.factory_suspensions WHERE factory_id=p_id AND job_id=v_job AND suspended_at=v_version;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  UPDATE platform_admin.factories SET status=CASE WHEN p_suspend THEN 'INACTIVE' ELSE 'ACTIVE' END,
    updated_at=v_stamp WHERE id=p_id;
  INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
    VALUES(p_id,p_uid,CASE WHEN p_suspend THEN 'FACTORY_SUSPENDED' ELSE 'FACTORY_RESUMED' END,jsonb_build_object('jobId',v_job));
  RETURN true;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION platform_admin.set_factory_suspended(uuid,text,boolean,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_admin.set_factory_suspended(uuid,text,boolean,timestamptz) TO platform_admin_app;
COMMIT;
