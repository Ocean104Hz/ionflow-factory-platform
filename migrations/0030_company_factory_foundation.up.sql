BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'), hashtext('0030_company_factory_foundation'));

DO $preflight$
BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
     OR session_user <> current_user
     OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'foliar_fertilizer'
                    AND nspowner = current_user::regrole)
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'foliar_fertilizer_app'
                    AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
     OR has_schema_privilege('foliar_fertilizer_app', 'foliar_fertilizer', 'CREATE')
     OR pg_has_role('foliar_fertilizer_app', current_user, 'MEMBER')
     OR to_regclass('foliar_fertilizer.companies') IS NOT NULL
     OR to_regclass('foliar_fertilizer.factories') IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected registry target, privileges or existing objects';
  END IF;
END
$preflight$;

-- Canonical codes use the same ASCII alphabet as normalizeRegistryCode.
-- Reject non-canonical direct writes rather than storing ambiguous aliases.
CREATE TABLE foliar_fertilizer.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text COLLATE "C" NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  name text NOT NULL CHECK (name ~ '[^[:space:]]'),
  status text NOT NULL DEFAULT 'INACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE foliar_fertilizer.factories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES foliar_fertilizer.companies(id) ON DELETE RESTRICT,
  code text COLLATE "C" NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  name text NOT NULL CHECK (name ~ '[^[:space:]]'),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX factories_company_code_idx ON foliar_fertilizer.factories (company_id, code);

REVOKE ALL ON foliar_fertilizer.companies, foliar_fertilizer.factories
  FROM PUBLIC, foliar_fertilizer_app;
GRANT SELECT ON foliar_fertilizer.companies, foliar_fertilizer.factories
  TO foliar_fertilizer_app;

DO $postflight$
DECLARE
  target regclass;
BEGIN
  FOREACH target IN ARRAY ARRAY['foliar_fertilizer.companies'::regclass,
                                'foliar_fertilizer.factories'::regclass] LOOP
    IF NOT has_table_privilege('foliar_fertilizer_app', target, 'SELECT')
       OR has_table_privilege('foliar_fertilizer_app', target,
          'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR EXISTS (
         SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
         WHERE c.oid = target AND a.grantee <> c.relowner
           AND (a.grantee <> 'foliar_fertilizer_app'::regrole OR a.is_grantable OR a.privilege_type <> 'SELECT')
       ) THEN
      RAISE EXCEPTION 'Unexpected access to %', target;
    END IF;
  END LOOP;
END
$postflight$;
COMMIT;
