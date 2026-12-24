เมตาดาต้า
name
ionflow-factory-platform
description
Continue, review, or implement the Ionflow Factory Platform factory-cloning and central administration workflow. Use for Factory Management Console, factory registry, Super Admin authorization, PostgreSQL schema provisioning, Cloud SQL bootstrap, factory isolation, and resuming the existing project from its recorded checkpoint. Verify current repository and database evidence before changing production. Provide beginner-friendly Thai instructions with exact file paths and edits.
Ionflow Factory Platform
Objective and working rules
Make new factories creatable from the web console without manually creating each schema in pgAdmin. Preserve Nan and other existing systems.
Use the engineering-orchestrator execution policy when available; consult nextjs-product-architect for verified Next.js implementation. Do not duplicate or override their safety rules.
Read actual repository files and current diff before implementation. Use connected GitHub for inspection when available; otherwise request only the minimum local CMD output needed. Never assume remote code includes uncommitted local work.
Explain in Thai for a non-programmer. Give exact paths, search anchors, replacement blocks or complete new files, and commands appropriate for Windows CMD. Avoid repetitive preflight requests, unnecessary phases and broad tests. Do not supply a Codex prompt unless requested.
Never request passwords, tokens, .env.local contents or service-account keys. Keep privileged bootstrap credentials separate from application runtime credentials. Never commit secrets.
Report actual changes, focused checks, migration target/status, blockers, user-managed deployment status and a proposed commit title. Do not claim execution from a proposed command.
Approved architecture
Existing repository: ionflow-factory-platform; last observed branch refactor/factory-clone-readiness. Verify branch and working tree again.
Existing stack: Next.js App Router, TypeScript, React, Tailwind, shadcn/ui New York, PostgreSQL via pg, Firebase Authentication. Reuse existing components and theme.
Central console route: app/(platform-admin)/admin/factories/page.tsx. Use creation dialog and right-side management sheet; no separate repository required for current UI.
Super Admin is separate from Factory Admin. Verify Firebase session and active central UID authorization server-side for every protected page/API. Reuse trusted-origin and appropriate CSRF checks for mutations. Do not grant central privileges from a factory role or email alone.
Use existing Cloud SQL instance with separate platform_admin registry schema and separate per-factory schemas/roles. Do not grant the web runtime owner, CREATEROLE or arbitrary schema privileges. Use a separately authorized provisioning worker; finalize its execution identity and deployment topology before implementation.
Disabling a factory must block all its users including existing sessions, without deleting data. Enforce server-side on every protected operation; UI toggle alone is insufficient. No factory deletion feature.
New factory creation starts PROVISIONING; activate only after database, identity, storage, configuration and readiness checks succeed. Record FAILED safely; support controlled retries and audit logs. Do not expose secrets or raw internal errors to users.
Recorded target (verify before use)
Project: ionflow-data-prod
Instance: ionflow-data-prod:asia-southeast3:ionflow-central-postgres
Database: production; local proxy 127.0.0.1:5433. Port 5434 was a different iTech instance; do not use it.
Existing Nan schema: foliar_fertilizer; roles foliar_fertilizer_owner and foliar_fertilizer_app. Preserve them.
Proposed central roles: platform_admin_owner (ownership only, preferably NOLOGIN), platform_admin_app (limited runtime login). Privileged installer may use an authorized postgres account, never the Nan runtime.
Other observed schemas: iflow_asset_fleet, ifoam, ionflow_sales_hub, public, shared. Do not modify them.
Checkpoint: 2026-12-24 (historical evidence, not live state)
User confirmed local mock UI for listing, creating, editing and toggling factories. Data is in client state, not persistent; actual auth and provisioning are not implemented. Relevant new components: src/components/platform-admin/create-factory-dialog.tsx and factory-detail-sheet.tsx.
User created migrations/platform/0001_platform_registry.up.sql (separate from Nan migrations, which end at 0033_warehouse_receipt_images.up.sql in the observed checkout). Proposed tables: factories, platform_admins, factory_database_configs, factory_provisioning_jobs, factory_audit_logs. Migration not applied. Inspect actual SQL before use.
User created scripts/bootstrap-platform-admin.mjs. Syntax check and read-only --check succeeded using existing factory configuration. Database production, role foliar_fertilizer_app, read_only on, can_create_schema false. Nan schema and roles present; central schema, roles and tables absent at check time. Proxy command line matched target. No production writes or deployment evidenced.
Cloud Console showed postgres exists. Backup screenshot showed automated backups and PITR enabled, seven retained backups and seven days of logs, latest successful automated backup Dec 24 at about 01:44. A fresh pre-change backup was recommended but not confirmed. Restore readiness and privileged login remain unverified.
Immediate next step: confirm fresh backup or appropriate recovery point and authorized installer login/permissions. Do not ask the user to repeat already evidenced checks unless stale or changed. Then implement and verify actual bootstrap apply mode; current script supports only --check.
Implementation sequence
Inspect current SQL, bootstrap, factory-db-config.mjs, factory-targets configuration and relevant auth files. Existing factory config enforces an allowlist; do not weaken it. Existing migrations and some repositories hardcode Nan; do not blindly replace strings or replay all legacy SQL.
Verify authorized target, recovery readiness and installer permissions before writes. For local read-only privileged check, use psql -h 127.0.0.1 -p 5433 -U postgres -d production -W if available, or existing pgAdmin. Check current_database, current_user, session_user, database CREATE privilege and role administration capability. Do not reset postgres password or elevate existing app roles. Verify proxy routing and actual target at execution time.
Implement one-time central bootstrap with explicit check/apply modes, fail-closed target checks, transaction and rollback, concurrency protection, migration tracking and safe repeat behavior. Verify owner membership/SET ROLE permissions under Cloud SQL; do not assume postgres is unrestricted superuser. Avoid silent adoption of pre-existing mismatched roles/schema. Keep passwords out of source, logs and command-line arguments. Test on isolated development database where possible before authorized production application.
Review migration privileges: app INSERT only permitted factory fields, default PROVISIONING; no direct status activation. Restrict admin registry writes, audit log mutation and job status changes. Design a narrow audited transition mechanism for disable/enable and worker completion. Verify actual effective grants and isolation, including inherited/PUBLIC privileges. Do not assume schema separation alone provides isolation.
Implement central DB configuration/pool separately from factory pool, central authorization, repository/service and API under app/api/platform-admin/factories. Validate inputs, parameterize values, enforce unique codes and atomic registry/job/audit writes. Protect the page as well as API. Seed first Super Admin using verified Firebase UID via authorized bootstrap, not public registration. Register Nan only after verifying existing identifiers and readiness; never reprovision it.
Replace UI mock state with real API results, loading/error states and four statuses PROVISIONING/ACTIVE/INACTIVE/FAILED. Preserve existing design. Do not label mock data as ready.
Build verified reusable factory baseline and separate worker with idempotent steps, safe identifier generation, least privilege, durable job state, retries and secret references. Resolve hardcoded Nan auth/repositories, deployment configuration, storage and Sales Hub identity before claiming a new factory is operational. Do not assume a schema alone creates a functioning factory.
Verify focused tests: unauthorized access, status enforcement on existing sessions, cross-factory isolation, duplicate creation, failed provisioning, retry and audit behavior. Verify production migration separately from app deployment. User manages deployment.
Suggested file boundaries (not proof of implementation)
migrations/platform/0001_platform_registry.up.sql
scripts/bootstrap-platform-admin.mjs, scripts/platform-db-config.mjs, scripts/provision-factory.mjs
src/server/platform-admin/{database,authorization,factory-repository,factory-service}.ts
app/api/platform-admin/factories/route.ts and [factoryId]/route.ts
app/(platform-admin)/admin/factories/page.tsx
Keep this checkpoint updated only from verified evidence. If a new session lacks repository access, ask for the smallest necessary source excerpt rather than inventing implementation details.