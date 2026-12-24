BEGIN;

CREATE SCHEMA platform_admin
    AUTHORIZATION platform_admin_owner;

SET LOCAL ROLE platform_admin_owner;
SET LOCAL search_path TO pg_catalog;

REVOKE ALL ON SCHEMA platform_admin FROM PUBLIC;

CREATE TABLE platform_admin.factories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    code text NOT NULL UNIQUE
        CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,29}$'),

    name text NOT NULL
        CHECK (length(trim(name)) BETWEEN 1 AND 200),

    company text,
    location text,
    admin_email text,

    status text NOT NULL DEFAULT 'PROVISIONING'
        CHECK (
            status IN (
                'PROVISIONING',
                'ACTIVE',
                'INACTIVE',
                'FAILED'
            )
        ),

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_admin.platform_admins (
    firebase_uid text PRIMARY KEY,
    email text NOT NULL UNIQUE,
    display_name text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_admin.factory_database_configs (
    factory_id uuid PRIMARY KEY
        REFERENCES platform_admin.factories(id),

    instance_connection_name text NOT NULL,
    database_name text NOT NULL,

    schema_name text NOT NULL UNIQUE
        CHECK (schema_name ~ '^[a-z_][a-z0-9_]{0,62}$'),

    owner_role text NOT NULL UNIQUE,
    app_role text NOT NULL UNIQUE,

    secret_reference text,

    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_admin.factory_provisioning_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    factory_id uuid NOT NULL
        REFERENCES platform_admin.factories(id),

    status text NOT NULL DEFAULT 'PENDING'
        CHECK (
            status IN (
                'PENDING',
                'RUNNING',
                'COMPLETED',
                'FAILED'
            )
        ),

    current_step text,
    error_code text,

    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    completed_at timestamptz
);

CREATE UNIQUE INDEX factory_one_pending_job
    ON platform_admin.factory_provisioning_jobs(factory_id)
    WHERE status IN ('PENDING', 'RUNNING');

CREATE TABLE platform_admin.factory_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    factory_id uuid
        REFERENCES platform_admin.factories(id),

    actor_uid text NOT NULL,
    action text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,

    created_at timestamptz NOT NULL DEFAULT now()
);

GRANT USAGE ON SCHEMA platform_admin
    TO platform_admin_app;

GRANT SELECT ON platform_admin.factories
    TO platform_admin_app;

GRANT INSERT (code, name, company, location, admin_email)
    ON platform_admin.factories
    TO platform_admin_app;
    
GRANT UPDATE (name, company, location, admin_email, updated_at)
    ON platform_admin.factories TO platform_admin_app;

GRANT SELECT ON platform_admin.platform_admins
    TO platform_admin_app;

GRANT SELECT ON platform_admin.factory_database_configs
    TO platform_admin_app;

GRANT SELECT ON platform_admin.factory_provisioning_jobs
    TO platform_admin_app;

GRANT INSERT (factory_id)
    ON platform_admin.factory_provisioning_jobs
    TO platform_admin_app;

GRANT SELECT, INSERT ON platform_admin.factory_audit_logs
    TO platform_admin_app;

COMMIT;