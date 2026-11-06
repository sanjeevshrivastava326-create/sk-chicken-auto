# Deployment

## Phase 3A deployment prerequisites (not production approval)

Apply all13 migrations using the separate administrative identity; run the application using `skchicken_runtime`. Normal startup does not run credential provisioning. `scripts/provision-runtime.mjs` rotates credentials; if explicitly required, restart the app afterward. Its financial grants are insert/read plus narrow draft/sequence columns, not broad financial UPDATE. Never deploy `.env.admin`.

Server PDF rendering requires installed Chrome locally, or a supported Playwright Chromium channel selected through `PDF_BROWSER_CHANNEL`, with browser OS dependencies. Keep this server-only. Test PDF availability after deployment. Do not send invoice HTML to an external renderer.

Database connections and timestamp defaults must use UTC; business reporting uses Asia/Kolkata boundaries. Migration006 configures the database default and runtime connections explicitly set UTC. A database-only dump does not necessarily carry database-level settings: reapply UTC to a restored target database and verify its default before cutover. Restore verification compares timestamptz fields in canonical UTC. Do not rewrite old timestamps without source provenance. Full tax/accountant, real-device, printer, physical-stock, security/load and production recovery approval remains outstanding; [Phase4 readiness](PHASE-4-READINESS.md) is NOT READY.

This is a locally validated Phase 2 development release. Production deployment requires the remaining security, recovery and business pilot gates below.

Deploy Node 24 LTS with a central managed PostgreSQL service or maintained server. Build with npm ci and npm run build. Run migration under a separate migration account before starting. Use least-privilege runtime DB credentials, TLS for database connections, HTTPS reverse proxy, a secure random BETTER_AUTH_SECRET and exact canonical BETTER_AUTH_URL. Never seed demo users in production; set ALLOW_DEMO_SEED=false and omit SEED_PASSWORD.

Provision staff with NEW_USER_NAME, NEW_USER_EMAIL, NEW_USER_PASSWORD (12+ characters) and NEW_USER_ROLE (OWNER/SALES/DRIVER/ACCOUNTANT), then npm run user:create. Supply these through a secure terminal/secret manager, not command history or committed files. CLI uses a transaction for user, account and audit. Existing emails fail rather than overwrite.

Use a separate app DB role with required table privileges only. Audit INSERT/SELECT allowed, UPDATE/DELETE/TRUNCATE denied; app role must not own tables or have DDL. Auth rate-limit rows require updates/deletes. Reverse proxy must overwrite forwarded IP/origin headers and restrict direct app access. Review Better Auth trusted proxy/IP settings for the chosen host. Rotate secrets through a managed secret store; invalidating the auth secret logs out users. Deactivate a user and delete their sessions through a trusted administration procedure for urgent revocation.

Security headers are configured. Current CSP permits inline scripts; production eval permission was removed in Phase 2.1; replace with a tested nonce-based production CSP during Phase 6. Add HSTS at the HTTPS edge after domain validation. Log server errors in restricted infrastructure; do not log passwords, session tokens or auth request bodies. Authentication failure event monitoring, recovery/MFA policy, session expiry and adversarial tests remain production gates.

Backup native PostgreSQL using pg_dump -Fc with encrypted restricted storage, agreed retention and RPO/RTO. Restore into an isolated database using pg_restore --no-owner; run db:check, migrations status and reconciliation before switching traffic. Schedule restore drills and document measurements. No production backup/restore validation is claimed in Phase 2. Stop access during inconsistent restore/reconciliation. Migration backup and rollback planning are operator responsibilities.

Docker compose is development-only and binds the DB to loopback. Next start binds loopback for use behind a reverse proxy. Do not expose local development or optional embedded databases to a network.

## Phase 2 deployment and native local validation

Phase 2 adds operational trading only; production launch still requires later accounting/security/backup/pilot gates. The native local database uses an isolated development cluster, a restricted runtime role and a separate migration identity. Production must use a separate least-privilege runtime role, with a privileged migration role. Trading audit/ledger/history/receipt/outcome tables must not be mutable or truncatable by the runtime role. Prevent bypassing service authorisation through direct database access.

Native PostgreSQL 16.15 was found outside PATH. Both fresh migration and preservation upgrade checks passed. Start the initialized local cluster with npm run db:native, then db:migrate, db:seed and optional db:seed:trading. To initialize another local Windows cluster, use initdb -D an explicit workspace data directory -U your local database user -A scram-sha-256 --pwfile a restricted ignored password file, start postgres bound to loopback and create the configured database. Never overwrite a populated data directory. The checked-in native helper only starts an already initialized cluster.

The previous inherited native-PostgreSQL validation blocker is resolved. Full production backup/restore and DB privilege validation remain Phase 6 tasks. Local test data is synthetic and must not be migrated into production. PGlite is retained only for historical local inspection, not Phase 2 operational acceptance.

## Runtime provisioning and recovery verification

Fresh local setup now writes separate ignored .env and .env.admin files. Start Docker with `docker compose --env-file .env.admin up -d db`, or configure the native connections. Run `npm.cmd run db:migrate`, then `node scripts/provision-runtime.mjs`, then seed/start. The provisioner is loopback-only, refuses unexpected role memberships and rotates the runtime password. Restart application processes after provisioning. Do not mount .env.admin or expose its secrets to deployed runtime containers. Use equivalent explicit grants through your deployment secret manager.

The existing workspace has already been provisioned. Routine startup does not require rotation: db:native (if needed), db:migrate, then dev or build/start. Runtime .env no longer contains POSTGRES_PASSWORD; it is retained only in .env.admin for database bootstrap.

`node scripts/verify-local-recovery.mjs` was executed on synthetic local data: all 32 restored tables matched full-row hashes and all six migrations applied fresh. It creates new isolated databases and an ignored .local backup, never resets the active database. `node scripts/verify-remediation.mjs` validates grants, triggers, stock/cost reconciliation and detects historical blockers. Production backup storage, monitoring, RPO/RTO and restore drills remain separate requirements.
