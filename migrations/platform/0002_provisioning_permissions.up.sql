
BEGIN;

SET LOCAL search_path TO pg_catalog;

DO $$
BEGIN
  IF current_database() <> 'production' THEN
    RAISE EXCEPTION 'INVALID_DATABASE_TARGET';
  END IF;

  IF session_user <> 'platform_bootstrap_admin' THEN
    RAISE EXCEPTION 'INVALID_BOOTSTRAP_USER';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_namespace
    WHERE nspname = 'platform_admin'
  ) THEN
    RAISE EXCEPTION 'PLATFORM_SCHEMA_NOT_FOUND';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = 'platform_provisioning_worker'
  ) THEN
    RAISE EXCEPTION 'WORKER_ROLE_ALREADY_EXISTS';
  END IF;
END
$$;

CREATE ROLE platform_provisioning_worker
  NOLOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOINHERIT
  NOREPLICATION
  NOBYPASSRLS;

SET LOCAL ROLE platform_admin_owner;

GRANT USAGE
ON SCHEMA platform_admin
TO platform_provisioning_worker;

GRANT SELECT
ON platform_admin.factories
TO platform_provisioning_worker;

GRANT UPDATE (
  status,
  updated_at
)
ON platform_admin.factories
TO platform_provisioning_worker;

GRANT SELECT
ON platform_admin.factory_provisioning_jobs
TO platform_provisioning_worker;

GRANT UPDATE (
  status,
  current_step,
  error_code,
  started_at,
  completed_at
)
ON platform_admin.factory_provisioning_jobs
TO platform_provisioning_worker;

GRANT SELECT, INSERT
ON platform_admin.factory_database_configs
TO platform_provisioning_worker;

GRANT INSERT
ON platform_admin.factory_audit_logs
TO platform_provisioning_worker;

RESET ROLE;

DO $$
BEGIN
  IF has_schema_privilege(
    'platform_provisioning_worker',
    'foliar_fertilizer',
    'USAGE'
  ) THEN
    RAISE EXCEPTION 'UNEXPECTED_FACTORY_ACCESS';
  END IF;

  IF has_schema_privilege(
    'platform_provisioning_worker',
    'platform_admin',
    'CREATE'
  ) THEN
    RAISE EXCEPTION 'UNEXPECTED_SCHEMA_CREATE_ACCESS';
  END IF;

  IF pg_has_role(
    'platform_provisioning_worker',
    'platform_admin_owner',
    'MEMBER'
  ) THEN
    RAISE EXCEPTION 'UNEXPECTED_OWNER_MEMBERSHIP';
  END IF;

  IF has_table_privilege(
    'platform_provisioning_worker',
    'platform_admin.platform_admins',
    'SELECT'
  ) THEN
    RAISE EXCEPTION 'UNEXPECTED_ADMIN_ACCESS';
  END IF;

  IF has_table_privilege(
    'platform_provisioning_worker',
    'platform_admin.factories',
    'DELETE'
  ) THEN
    RAISE EXCEPTION 'UNEXPECTED_DELETE_ACCESS';
  END IF;
END
$$;

COMMIT;
