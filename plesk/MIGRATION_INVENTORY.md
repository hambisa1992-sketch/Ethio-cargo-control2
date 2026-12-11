# Migration inventory — baseline `main` at `66ec9fc81c33d638f7d90e65d6d2c75e2cf582ae`

This inventory is derived from the existing Drizzle schema, initial SQL migration, API router and seed definitions. It is a preservation checklist, not a statement that every feature has already been ported.

## Database inventory (29 tables)

| Domain | Tables |
|---|---|
| Identity and access | `roles`, `users` |
| Geography and facilities | `regions`, `zones`, `woredas`, `loading_stations`, `checkpoints`, `freight_destinations`, `loading_point_details` |
| Fleet | `transport_operators`, `vehicles`, `drivers`, `vehicle_destination_assignments`, `vehicle_location_events` |
| Cargo and journeys | `cargo_categories`, `cargo_owners`, `cargo_movements`, `journeys`, `journey_status_history`, `delivery_confirmations` |
| Finance | `fee_schedules`, `payments`, `government_receipts` |
| Governance and operations | `approval_requests`, `audit_logs`, `notifications`, `system_settings`, `loading_activity_events`, `map_verification_records` |

## Role codes to preserve (13)

1. `FEDERAL_SUPER_ADMIN`
2. `FEDERAL_OFFICER`
3. `REGIONAL_ADMIN`
4. `REGIONAL_TRANSPORT_OFFICER`
5. `ZONE_TRANSPORT_OFFICER`
6. `WOREDA_TRANSPORT_OFFICER`
7. `LOADING_STATION_ADMIN`
8. `CARGO_REGISTRATION_OFFICER`
9. `PAYMENT_RECONCILIATION_OFFICER`
10. `AUDITOR`
11. `TRANSPORT_OPERATOR`
12. `DRIVER`
13. `CARGO_OWNER`

The role permissions and assigned region / zone / woreda / station scope must be migrated from the authoritative role definitions, not recreated from memory or broadened by default.

## API inventory (54 route declarations)

The existing Express API exposes the following route families. Exact request/response contracts and middleware requirements must be read from `src/routes/api.ts` during each port.

- Health and public reference: `/health`, `/public/maps-config`, `/public/reference`, `/public/destinations`, `/public/mercato-map`, station activity, vehicle status, public statistics, public tracking and QR.
- Identity and dashboard: `/me`, bootstrap status, one-time admin bootstrap, dashboard, search.
- Cargo: list, create, status transition and correction request.
- Fleet and journeys: vehicle / driver registration, journeys, journey status and location, GPS ingestion, delivery confirmation.
- Fees and finance: fee schedules, fee preview, payment submission, payment verification and reversal request.
- Governance: approval queue and decisions, user administration, audit logs and notifications.
- Geography and loading operations: stations, loading points, destinations, fleet assignments.
- Reporting and demo: CSV export and demo reset.

## Authentication compatibility decision

The current browser client uses Firebase Authentication ID tokens and sends them as Bearer tokens. The current Express middleware verifies token signature, audience, expiry and revocation, then provisions new accounts with least-privilege `CARGO_OWNER`. The PHP API must retain a verified token trust boundary and must not accept decoded-but-unverified JWT claims. The PHP branch now contains a Kreait Firebase verifier configured for revocation checking, a database-backed user repository, an authenticated actor, and an authenticator composition service. New accounts receive CARGO_OWNER only; existing assignments and ACTIVE/SUSPENDED status are loaded from MySQL. These components are not yet wired into HTTP middleware and have not been validated against a live Firebase project or MySQL server. Never place Firebase service-account credentials in the browser or public web root.

A JurisdictionPolicy helper now mirrors the current TypeScript decision rules for region, cargo, journey, payment, payment verification and tariff access. A standalone PHP regression script covers representative allow/deny cases. It is not yet an exhaustive test of all 13 roles or a substitute for SQL-level query scoping; controllers must enforce jurisdiction in the database query and every mutation.

## Implemented PHP API surface (initial read paths)

- `GET /api/me` — Firebase-authenticated actor profile.
- `GET /api/regions`, `/api/zones`, `/api/woredas`, `/api/loading-stations`, `/api/checkpoints` — authenticated lookup lists with role/jurisdiction filters applied in SQL.
- `GET /api/cargo` — authenticated cargo list with SQL-side scope for federal, regional, zone, woreda, station, cargo-owner, driver and transport-operator actors. Driver/operator responses mask merchant phone numbers. Driver/operator linkage uses the existing UID and normalized-phone relationship rules.
- `AuthorizedFeeCalculator` — pure PHP port of the existing approved/effective fee schedule selection, specificity ordering, calculation methods, zero-fee behavior and demo disclaimer. It is not yet wired into a cargo-registration transaction. Standalone regression assertions and Composer test commands are present; PHP syntax lint, Composer dependency installation, jurisdiction policy tests and fee calculator tests passed in GitHub Actions.

These are initial read endpoints only. Cargo creation, status transitions, journeys, fleet registry, fees, payments, receipts, approvals, audit/notification operations and public reference/tracking endpoints remain unported. The converted schema and 13-role seed imported successfully into disposable MySQL 8.0 in GitHub Actions. No API-to-MySQL integration test, live Firebase test or actual Ethio telecom hosting-engine test has been run.

## Critical parity tests

- All 13 roles: positive and negative access tests at region, zone, woreda, station, merchant, driver and operator scope.
- Maker-Checker: requester cannot approve their own payment, tariff or correction; approval state transitions are atomic.
- Payment: duplicate submissions, reused provider references, concurrent requests, reversal approvals and reconciliation.
- Fees: only legally authorized, approved and effective schedules can calculate non-zero fees; zero-fee behavior remains explicit.
- Cargo / journey: duplicate signatures, sequence allocation, multiple merchants sharing one vehicle journey and cancellation/arrival transitions.
- QR and receipts: unpredictable tokens, unique receipt numbers and server-side verification.
- Public tracking: strip merchant contacts, TINs, driver phone/licence data, other merchants' shipments and sensitive internal coordinates.
- Audit: every privileged or financial mutation writes an audit event in the same transaction where required.
- Import: compare source and target row counts, key uniqueness, foreign-key orphans, monetary totals and representative record samples.

## Migration sequence

1. Finish schema and behavior inventory from source code.
2. Design MySQL DDL with InnoDB, utf8mb4, explicit foreign keys and indexes.
3. Implement PHP domain services and repository layer before exposing mutation endpoints.
4. Complete HTTP authentication integration; test all 13 roles, jurisdiction scopes and transaction boundaries.
5. Port endpoint families in dependency order.
6. Keep the React client stable; adapt only API differences required by the PHP deployment.
7. Export a verified PostgreSQL backup and rehearse import into the separate MySQL testing database.
8. Run parity, security, performance and restore tests.
9. Deploy to Plesk only after the hosting account and limits are confirmed.
10. Cut over only with a fresh backup, approved maintenance window and rollback plan.

## Known non-equivalences requiring explicit design

- PostgreSQL `jsonb`, `serial`, `double precision`, `numeric`, timestamp semantics, `ILIKE`, `RETURNING`, `ON CONFLICT`, advisory locks and transaction behavior do not map one-to-one to MySQL.
- Sequential cargo/journey codes need a concurrency-safe MySQL allocator (for example, a locked sequence row), not `MAX(id) + 1`.
- MySQL `JSON` must preserve current structured fields without lossy text conversion.
- Public API rate limiting must not rely only on process-local memory on shared hosting.
- Firebase Admin SDK availability and token revocation verification in PHP must be established before authentication is considered complete.
