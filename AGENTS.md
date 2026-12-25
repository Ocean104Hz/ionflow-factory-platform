AGENTS.md — IonFlow Factory Platform
Updated: 2026-12-25 (ICT)
1. Project objective
Develop ionflow-factory-platform into a reusable factory platform with a central Super Admin console. New factories must be provisioned through the web, without manually cloning schemas or editing source code for each factory. Preserve the existing Foliar Fertilizer production system and its Sales Hub integration. Do not hardcode factory names, locations, codes or credentials into reusable business logic. Factory names come from registered metadata.

Repository: Ocean104Hz/ionflow-factory-platform. Last known working branch: refactor/factory-clone-readiness. Verify current branch, working tree and repository instructions before editing. Local Windows path: D:\Program Files\Project\ionflow-factory-platform. Local UI observed at port 3001. Stack observed: Next.js App Router, TypeScript, React, Tailwind CSS, shadcn/ui, PostgreSQL (pg), Firebase Admin/Auth. Verify installed versions from package files.
2. Working rules
- Explain changes in Thai, in plain language, with exact file paths and replacement locations. Prefer concrete implementation over repeated planning. When working with a user who edits manually, provide complete replacement code or precise before/after snippets.
- Inspect actual source and directly affected callers before editing. Preserve unrelated changes, existing UI theme and working factory workflows. Do not assume remote code matches the local working tree.
- Use engineering-orchestrator as execution policy owner and nextjs-product-architect for stack-specific implementation when available. Use Firebase/GCP specialist guidance when applicable. Do not require skill installation or new credentials merely to continue existing work.
- Add focused regression tests for changed behavior using the existing runner. Run only verified selectors for affected modules. No automatic full build, full lint, repository-wide typecheck or full test suite unless explicitly authorized or required by existing project instructions. Never bypass required CI checks.
- Do not commit, push, merge, deploy, change IAM or rotate secrets without explicit authorization. Application deployment is user-managed. Provide a truthful Conventional Commit suggestion after each meaningful step.
- Never request or log passwords, tokens, session cookies, service-account keys or database connection strings. Keep secrets outside Git and client bundles.
3. Verified environment and database boundaries
Item	Value
Central data project	ionflow-data-prod
Cloud SQL instance	ionflow-data-prod:asia-southeast3:ionflow-central-postgres
Database	production
Platform schema	platform_admin
Existing factory schema	foliar_fertilizer
Platform runtime role	platform_admin_app
Platform owner	platform_admin_owner (NOLOGIN)
Bootstrap role	platform_bootstrap_admin (privileged, never web runtime)
Local proxy	127.0.0.1:5433
Intended Cloud Run socket	/cloudsql/ionflow-data-prod:asia-southeast3:ionflow-central-postgres, port 5432
Firebase project	ionflow-central-identity
Existing factory Cloud project	ionflow-foliar-fertilizer
The platform bootstrap migration migrations/platform/0001_platform_registry.up.sql was applied and verified on the central production database. Five tables exist: factories, platform_admins, factory_database_configs, factory_provisioning_jobs, factory_audit_logs (all under platform_admin). Do not rerun bootstrap or recreate these roles/tables. Existing factory schema was preserved. Selected runtime grants and read-only connectivity were verified; full tenant isolation has NOT been demonstrated.

Runtime role may read registry/admin/config/job tables, insert factory metadata and pending jobs, update permitted factory metadata, and append audit records. It cannot directly change factory status, delete factories, manage admins or provision schemas. Verify actual grants before relying on them. Keep privileged provisioning separate from web runtime.

Environment keys: PLATFORM_DB_INSTANCE_CONNECTION_NAME, PLATFORM_DB_HOST, PLATFORM_DB_PORT, PLATFORM_DB_NAME, PLATFORM_DB_SCHEMA, PLATFORM_DB_USER, PLATFORM_DB_PASSWORD. .env.local and .env.example were updated by the user. Do not copy secret values. Production socket connectivity remains untested. Current pool uses NODE_ENV to select socket vs proxy; review local production-mode execution before release.
4. Progress checkpoint
Status reflects conversation evidence, not a fresh repository audit.
Work	Status
Factory Management UI	User confirmed preview renders; mock data only
Platform DB bootstrap	Applied and verified
Runtime DB connection	Read-only check passed using scripts/check-platform-database.mjs
src/server/platform-admin/database.ts	User created; actual pool integration not independently tested
src/server/platform-admin/authorization.ts	User created; authorization tests pending
Initial Super Admin	pgAdmin screenshot confirms one active row, display name Admin_System; UID match not independently verified
Platform Login API	User reported created; actual file contents and endpoint tests pending
Super Admin Login UI	User reported success and showed /admin/factories; screenshot alone does not prove authentication
Server-side protection of factories page	Code provided in last step; user has not confirmed applying it
Existing factory registration, real registry API, provisioning, disable enforcement	Pending
Application deployment	Not performed in this workstream
5. Authentication contract
Reuse central Firebase identity, not factory membership, for platform administrators. Existing src/server/auth/firebase-admin.ts verifies ID tokens and session cookies with revocation checking (true); existing factory login requires verified email and factory membership. Preserve /api/auth/login, /login, /dashboard and factory authorization behavior.

Platform routes: /admin/login, /api/platform-admin/auth/login, /admin/factories. Shared src/features/login/login.tsx accepts optional mode: "factory" | "platform" (default factory). Platform mode selects the platform API and redirects to factories. Existing CSRF endpoint /api/auth/csrf, trusted Origin checks, CSRF validation and secure cookie options must remain intact. Platform login issues an eight-hour session without Remember Me. Both modes currently share cookies; do not claim separate sessions or an absolute eight-hour platform access limit until shared-session behavior is reviewed. Never authorize from a browser-supplied role or email alone. Check verified Firebase UID against active platform_admin.platform_admins on every protected server request. Database/auth outages must fail closed.
6. Resume here: protect the management page
First inspect app/(platform-admin)/admin/factories/. If the previous step is not applied, rename the existing client page.tsx to factory-management-client.tsx (preserve UI and exports), then create a server page.tsx with a Suspense boundary and an async protected component. Call readCurrentPlatformAdmin() before rendering the client; redirect missing/unauthorized identities to /admin/login. Verify default export and existing loading component. Do not protect the login page with the same guard or create a redirect loop. Review existing layouts/proxy/middleware and branding provider for compatibility. Align any platform-only redirect helper still pointing at /login before using it.

Focused acceptance checks: active Super Admin can open page; incognito/no cookie redirects; ordinary factory user is denied; inactive admin or revoked session is denied; database failure does not expose page. Verify API authorization independently; page protection is not API protection. Use local dev and safe fixtures, not destructive production tests. Do not mark this checkpoint complete solely because UI renders.
7. Next implementation sequence
1. Finish page protection and focused auth verification. Check existing platform API placeholders for unprotected handlers.
2. Register existing Foliar Fertilizer factory as metadata only. Verify actual name/code, schema, owner/app roles, instance and Sales Hub mapping before writing. Do not invent a code from the mock UI, create a second schema or reprovision existing data. Use a guarded, idempotent authorized operation and audit record.
3. Implement src/server/platform-admin/factory-repository.ts and factory-service.ts as appropriate. Use parameterized SQL, qualified table names, verified transactions and typed validation. Central registry owns factory metadata, not factory operational records.
4. Implement authorized /api/platform-admin/factories and /api/platform-admin/factories/[factoryId] handlers. Check Super Admin on every request; validate CSRF/origin for mutations. Never expose database passwords or secret values. Return consistent safe errors. Use atomic metadata/job/audit writes where applicable.
5. Replace mock factories and counters with actual registry data. Show loading, empty, error and provisioning states. Preserve existing visual theme. No fabricated readiness or successful provisioning status.
6. Implement separate privileged provisioning worker with least privilege, allowlisted targets, validated identifiers, idempotency, concurrency protection, migration versioning, retry/recovery and auditable status transitions. Web runtime must not gain CREATEROLE or owner privileges. Create per-factory schema/roles/config/storage and Sales Hub identity only through verified contracts. Use secret references, not raw secrets. Do not introduce cross-schema foreign keys or writes without approved architecture.
7. Implement real enable/disable enforcement across factory server routes, APIs, background jobs and existing sessions. Disabling retains data; no factory deletion feature. Status changes require guarded transition permissions, audit and verification; existing runtime grants intentionally prohibit direct status update.
8. Remove factory-specific hardcoding incrementally. Inspect config/factory-targets.json, src/server/database/config.ts, src/server/database/database.ts, src/server/auth/access-repository.ts, migration scripts, material issue DB access and Sales Hub source mapping. Existing implementation is not yet fully tenant-aware. Never use a request-supplied schema/role directly in SQL. Verify cross-factory isolation before release.
8. Migration and release policy
When a schema change is in scope, prepare, apply and verify the intended migration on the explicitly identified and authorized target if access is available. Before execution verify database/instance/schema/role, migration history, expected impact, backup/recovery and rollback/forward-fix plan. Prefer additive compatible changes. Stop on unexpected state or failed checks. Destructive operations or unapproved data loss/downtime require a separate decision. Do not reset databases or rewrite applied migrations. Never silently substitute a different database. If access is missing, report the blocker and continue independent work. Do not deploy applications as part of migration execution.
9. Completion report
For every implementation step report changed files, behavior, focused tests added, exact checks actually executed and PASS/FAIL/NOT RUN/BLOCKED status, unverified risks, migration status and target, deployment status, and a proposed commit title. Do not claim success without evidence. Keep this checkpoint updated as the user confirms work; distinguish code supplied from code applied and verified.

Next proposed implementation commit: feat(platform): protect factory management page.