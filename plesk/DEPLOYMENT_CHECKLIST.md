# Plesk deployment checklist

## Before uploading code
- [ ] Hosting account purchased and active.
- [ ] Confirm PHP version and required extensions: pdo, pdo_mysql, json, mbstring, openssl, curl, fileinfo.
- [ ] Confirm MySQL version supports JSON, InnoDB, utf8mb4, transactions and foreign keys.
- [ ] Confirm Apache rewrite support and document-root configuration.
- [ ] Confirm environment-variable / secret storage that is not web-accessible.
- [ ] Confirm HTTPS certificate and cron/resource limits.
- [ ] Confirm independent backup and restore procedure.

## Database setup (testing first)
- [ ] Create a separate testing database and database user with least privileges.
- [ ] Import `database/001_initial_schema.mysql.sql` into testing only.
- [ ] Import `database/002_platform_roles.mysql.sql` into testing only.
- [ ] Run `php bin/verify-schema.php`.
- [ ] Verify all 29 tables and 13 role codes.
- [ ] Test transaction rollback, decimal precision, JSON read/write and FK behavior.
- [ ] Do not run demo seeds automatically; demo data must be explicitly requested and isolated.

## Application security
- [ ] Store DB and Firebase service credentials outside `httpdocs`.
- [ ] Disable PHP error display in production; send sanitized logs to a protected location.
- [ ] Enforce HTTPS and Bearer token verification before protected API routes.
- [ ] Verify Firebase token signature, issuer, audience, expiry and revocation.
- [ ] Apply server-side RBAC and jurisdiction checks on every protected query.
- [ ] Add CSRF protection for cookie-authenticated flows if any are introduced.
- [ ] Rate-limit login, public tracking, QR verification and payment callbacks.
- [ ] Verify payment provider signatures and idempotency keys.
- [ ] Ensure public tracking responses are privacy-filtered.

## Cutover gate
No production deployment or database cutover until:
- [ ] PostgreSQL backup has been generated and independently verified.
- [ ] MySQL import rehearsal completed using a separate test database.
- [ ] Row counts, unique identifiers, monetary totals and FK integrity reconciled.
- [ ] Authentication, all 13 roles, Maker-Checker and public privacy tests pass.
- [ ] Payment/receipt behavior and rollback plan are signed off.
- [ ] Fresh pre-cutover backup and approved maintenance window exist.
