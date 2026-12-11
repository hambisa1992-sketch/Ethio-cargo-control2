# ETHIO CARGO CONTROL — Ethio telecom Plesk migration

This directory is an isolated migration track for the existing React + TypeScript / Express / PostgreSQL application. It does not replace the current Render application.

## Target deployment

- Hosting: Ethio telecom Linux Silver shared hosting with Plesk (purchase pending).
- Frontend: retain the existing React + TypeScript application and build static assets with Vite.
- Backend: PHP REST API served through Plesk / Apache.
- Database: MySQL, using PDO with native prepared statements.
- Source of truth during migration: existing PostgreSQL application and its approved business rules.
- Deployment model: deploy only after the hosting account, PHP version, MySQL version, document root, SSL, cron and resource limits are verified.

## Database allocation (proposed)

1. `ethio_cargo_production` — live application after cutover.
2. `ethio_cargo_testing` — migration and acceptance testing.
3. `ethio_cargo_backup` — temporary import/restore validation only.

A database named backup is not a substitute for encrypted, off-host SQL backup files. Keep backup files outside the public document root and maintain an independent copy.

## Migration invariants

- Do not change, drop, rename, or migrate the Render production database during development.
- Do not connect this branch to production credentials.
- Do not import demo seed data into production.
- Preserve all 13 existing roles, permission boundaries, jurisdiction scoping, audit trails, Maker-Checker separation, payment idempotency, fee authorization, QR receipt verification and public tracking privacy.
- Preserve the Mercato-first outbound cargo workflow and the distinction between departure verification and delivery.
- Never expose merchant, driver, payment, or internal location data through public tracking.
- Do not claim live GPS, payment-provider integration, or government fee authorization unless the relevant provider / authority has been configured and verified.
- Every financial write and approval must be transactional and auditable.

## Existing application areas to port

The current PostgreSQL schema and API are in `src/db/schema.ts`, `src/routes/api.ts`, `src/lib/rbac.ts`, `src/lib/domain-logic.ts`, and `src/middleware/auth.ts`. The PostgreSQL migration is in `drizzle/`.

Port in controlled modules:
1. Identity, authentication, sessions, roles and permissions.
2. Geography, stations, checkpoints and freight destinations.
3. Operators, vehicles and drivers.
4. Cargo owners, cargo movements and consolidated journeys.
5. Authorized fee schedules and fee calculations.
6. Payment submissions, verification, receipts and QR validation.
7. Maker-Checker approvals, notifications and audit logs.
8. Operational loading/departure events, journey status and location events.
9. Privacy-filtered public tracking and public discovery.

## Required verification before hosting purchase / deployment

Obtain written confirmation from the hosting provider for:
- Supported PHP version and extensions: PDO, pdo_mysql, mbstring, openssl, json, fileinfo.
- MySQL server version, InnoDB, foreign keys, transactions, utf8mb4 and database size limits.
- Ability to set environment variables or safely store configuration outside `httpdocs`.
- Apache rewrite support, custom document root, HTTPS/SSL and API routing.
- Cron availability, execution time, memory, CPU, process and outbound HTTPS limits.
- Backup retention, restore process, bandwidth and storage quotas.

Shared hosting is not a VPS. Do not assume Node.js, PostgreSQL, SSH, queue workers, long-running processes or arbitrary daemons are available.

## Current implementation status

- [x] Isolated migration branch created.
- [x] PHP API entry point, Apache routing baseline and PDO MySQL connection wrapper added.
- [x] Firebase token verification foundation, Bearer-header parsing, MySQL actor resolution and least-privilege CARGO_OWNER provisioning added.
- [x] Role permissions, account status and jurisdiction assignments loaded from MySQL.
- [x] Jurisdiction policy helpers ported for region, cargo, journey, payment, payment verification and tariff decisions.
- [x] Protected GET /api/me endpoint.
- [x] Authenticated geography lookup endpoints for regions, zones, woredas, loading stations and checkpoints with SQL-side scope.
- [x] Authenticated GET /api/cargo list endpoint with SQL-side federal, regional, zone, woreda, station, cargo-owner, driver and transport-operator scope.
- [x] Driver/operator cargo responses mask merchant phone numbers.
- [x] Initial PHP authorized-fee calculator port with specificity ordering, effective-date checks, zero-fee handling and demo-tariff disclaimer.
- [x] Standalone fee calculator regression assertions and Composer test commands added (execution still pending).
- [x] Initial standalone authorization regression assertions added.
- [ ] Provider environment verified.
- [x] MySQL DDL imported successfully into disposable MySQL 8.0 in GitHub Actions; 13 platform roles seeded and verified. Actual Ethio telecom hosting engine/version remains to be confirmed.
- [ ] Cargo creation and status transitions, fleet, journey, payment, receipt, approval and audit endpoints ported; the fee calculator is a domain helper only and is not yet wired to a cargo-registration endpoint.
- [ ] Full endpoint-level RBAC, SQL scoping and Maker-Checker transaction tests completed.
- [x] PHP syntax lint, Composer validation/dependency installation, jurisdiction policy regression tests and fee calculator regression tests passed in GitHub Actions.
- [ ] Firebase live token verification, API-to-MySQL integration tests, and tests against the actual Ethio telecom hosting engine/version completed.
- [ ] Frontend API compatibility and privacy tests completed.
- [ ] PostgreSQL export, MySQL import rehearsal, restore verification and cutover plan completed.
- [ ] Hosting purchase, deployment and production cutover approved.

The initial health endpoint only confirms that the PHP application is reachable. It is not evidence that the database is migrated or the application is production-ready.
