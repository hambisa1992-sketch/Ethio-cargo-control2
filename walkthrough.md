# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Automatic Privilege Escalation | `src/middleware/auth.ts` | 51 | First authenticated user signing into a fresh database was automatically elevated to `FEDERAL_SUPER_ADMIN`. | Critical | Fixed | Removed automatic admin elevation; all newly authenticated accounts default to least-privilege `CARGO_OWNER`, and added explicit atomic `POST /api/admin/bootstrap` gated by `ECC_BOOTSTRAP_ADMIN_SECRET` / authorized email / one-time `scryptSync` claim passcode and PostgreSQL advisory lock. |
| Missing Token Revocation Check | `src/middleware/auth.ts` | 44 | `adminAuth.verifyIdToken(token)` did not check Firebase session revocation. | High | Fixed | Enabled `adminAuth.verifyIdToken(token, true)` and added malformed/short Bearer token rejection before verification. |
| Incomplete 13-Role Isolation & Cross-Merchant Leakage | `src/routes/api.ts`, `src/lib/rbac.ts` | 1405 | `GET /api/journeys` returned all consolidated shipments on a shared truck journey to any authenticated user, exposing co-loaded merchants' records, driver PII, and bypassing Zone/Woreda/Station/External scoping. | High | Fixed | Implemented server-side 13-role isolation helpers (`canAccessCargo`, `canAccessJourney`, `canMutateJourney`, `canAccessPayment`, `canVerifyPayment`, `canMutateCargoJurisdiction`), scoped all endpoints, stripped co-loaded merchant shipments and driver PII for `CARGO_OWNER`, and restricted `GET /api/vehicles` (`403` for `CARGO_OWNER`). |
| Unauthenticated / Unscoped Journey & Telemetry Mutations | `src/routes/api.ts` | 1525 | `PATCH /api/journeys/:id/status`, `POST /api/journeys/:id/location`, and `POST /api/delivery-confirmations` lacked strict role, ownership, coordinate, and timestamp validation. | High | Fixed | Enforced `canMutateJourney`, rejected non-authoritative roles (`AUDITOR`, `CARGO_OWNER`, `TRANSPORT_OPERATOR`, `PAYMENT_RECONCILIATION_OFFICER`), validated coordinate bounds (`-90..90`, `-180..180`), rejected future timestamps (`> 5m`), and wrapped delivery confirmations in database transactions. |
| Duplicate Payment & Weak Maker-Checker Verification | `src/routes/api.ts` | 2174 | Concurrent payment submissions could create duplicate active payments or reuse bank references; `POST /api/payments/:id/verify` lacked regional scoping and atomic state guard. | High | Fixed | Serialized payment submission per cargo via PostgreSQL advisory lock, rejected duplicate active/verified payments or reused `verificationReference` (`409`), enforced `submittedByUid !== actor.uid`, enforced regional jurisdiction on `REGIONAL_ADMIN`, and guarded `status = 'SUBMITTED'` atomically. |
| Unscoped Tariff & Approval Decisions | `src/routes/api.ts` | 2036, 2511 | `REGIONAL_ADMIN` could propose national/cross-region fee schedules or inspect/decide approvals outside their region. | High | Fixed | Restricted `REGIONAL_ADMIN` tariff proposals and approval decisions strictly to their assigned `regionId`, reserved national tariffs for `FEDERAL_SUPER_ADMIN`, and added Maker-Checker `CARGO_CORRECTION` approval flow. |
| Notification & Audit Log IDOR | `src/routes/api.ts` | 2792, 2843 | `PATCH /api/notifications/:id/read` updated any notification ID without verifying ownership; `GET /api/audit-logs` exposed all regions to `REGIONAL_ADMIN`. | Medium | Fixed | Verified notification ownership/role/region before marking read (`403` on cross-user/region ID) and filtered `REGIONAL_ADMIN` audit logs to actors within the same region. |
| Unconfigured Live GPS Adapter Trust Boundary | `src/routes/api.ts` | 1793 | No dedicated fail-closed machine ingestion endpoint existed for external GPS telematics hardware providers. | Medium | Fixed | Added `POST /api/gps/ingest` failing closed with `503 gps_provider_not_configured` unless `GPS_PROVIDER_API_KEY` is configured, validated via `crypto.timingSafeEqual` and bounded rate limiting. |
| Runtime Schema DDL Privilege Failure | `src/db/seed.ts` | 157 | Executing `CREATE SEQUENCE IF NOT EXISTS` at runtime failed (`42501 permission denied for schema public`) under least-privilege Cloud SQL application credentials. | High | Fixed | Replaced runtime sequence DDL with a PostgreSQL transaction-advisory-locked sequential allocator backed by `system_settings` inside database transactions. |
| Upstream Dependency Advisories | `package.json`, `bun.lock` | — | `bun audit` identified 3 upstream/dev advisories (`@grpc/grpc-js` transitive via `firebase`/`firebase-admin`, `esbuild` dev server via `vite`/`drizzle-kit`/`tsx`). | Low | Needs Follow-Up | Tracked upstream SDK updates (`firebase`, `firebase-admin`, `vite`); runtime exposure is mitigated because `vite` dev server runs only in controlled preview and no user-supplied gRPC targets are accepted. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Environment | `.env.example`, `src/db/index.ts`, `src/routes/api.ts` | Cloud SQL credentials, `ECC_BOOTSTRAP_ADMIN_SECRET`, and `GPS_PROVIDER_API_KEY` are loaded exclusively from `process.env` and never sent to browser clients. |
| Database Queries | `src/routes/api.ts`, `src/db/seed.ts` | All SQL queries use Drizzle ORM parameterized builders or bound `sql` template values; transaction rollbacks and advisory locks preserve financial and sequential integrity. |
| HTTP Headers & Rate Limiting | `server.ts`, `src/routes/api.ts` | `x-powered-by` disabled, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, malformed JSON `400` handler, and bounded in-memory rate limits on `/api/public/track/:code`, `/api/qr`, and `/api/gps/ingest`. |
| Public Tracking Privacy | `src/lib/domain-logic.ts`, `src/routes/api.ts` | `sanitizePublicTrackingView` strips merchant phone numbers, TINs, driver phone numbers, driver licence numbers, and co-loaded merchant shipments before returning public tracking data. |
| UI Dialogs & XSS | `src/components/CargoModule.tsx`, `src/components/TransportModule.tsx`, `src/components/RevenueModule.tsx` | Replaced `window.prompt` dialogs with controlled React modal state and safe JSX text rendering (no raw HTML injection). |

---

## PoC Verification

### 1. Removal of Automatic First-User Federal Super Administrator Elevation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Privilege Assignment / Automatic Admin Bootstrap |
| Impact | Critical |
| Affected File | `src/middleware/auth.ts:51`, `src/routes/api.ts:339` |
| Test Scenario | Unprivileged user authenticates when `users` has `0` `FEDERAL_SUPER_ADMIN` rows, then attempts `POST /api/admin/bootstrap` without valid `ECC_BOOTSTRAP_ADMIN_SECRET` and after another admin has bootstrapped. |

#### How It Was Fixed
Removed the `count === 0` auto-elevation branch in `src/middleware/auth.ts` so every newly authenticated Firebase account starts as `CARGO_OWNER`. Provisioning the single initial `FEDERAL_SUPER_ADMIN` now requires an explicit `POST /api/admin/bootstrap` request serialized by `pg_advisory_xact_lock(88420261)`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Fresh Firebase user calls `GET /api/me` when `users` has 0 admins | `src/middleware/auth.ts:54` inserts user with `roleCode: 'CARGO_OWNER'` |
| 2 | User calls `POST /api/admin/bootstrap` with invalid `bootstrapSecret` | `src/routes/api.ts:357` rejects with `403 Forbidden` via timing-safe comparison |
| 3 | Authorized operator provisions initial admin (`200 OK`); second user replays `POST /api/admin/bootstrap` with valid secret | `src/routes/api.ts:375` finds `count > 0` inside advisory lock and returns `409 Conflict` |

#### Conclusion
**Fix Verified** - Verified via live HTTP/PostgreSQL automated test in `tests/audit-integration.test.ts`; unauthorized callers cannot acquire `FEDERAL_SUPER_ADMIN` privileges.

---

### 2. Cross-Merchant Journey & Fleet Privacy Isolation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant / Cross-Merchant Information Disclosure |
| Impact | High |
| Affected File | `src/routes/api.ts:1218`, `src/routes/api.ts:1443`, `src/lib/rbac.ts:199` |
| Test Scenario | `CARGO_OWNER` (Merchant A) shares a consolidated truck journey with Merchant B and calls `GET /api/journeys` and `GET /api/vehicles`. |

#### How It Was Fixed
Enforced `canAccessJourney` per role in `GET /api/journeys`, filtered `visibleShipments` to `ownerCargoIds` for `CARGO_OWNER`, masked driver identity (`'Assigned Driver'`), and denied `CARGO_OWNER` access to `GET /api/vehicles` (`403`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Merchant A calls `GET /api/vehicles` | `src/routes/api.ts:1218` immediately returns `403 Forbidden` |
| 2 | Merchant A calls `GET /api/journeys` on shared journey holding Merchant A + Merchant B cargo | `src/routes/api.ts:1443` filters `allJourneyShipments` to `ownerCargoIds` (only Merchant A) and masks `driverName` |

#### Conclusion
**Fix Verified** - Verified via live HTTP/PostgreSQL test: Merchant A sees 1 shipment (own consignment) and `'Assigned Driver'`, never Merchant B's shipment or driver PII.

---

### 3. Duplicate Payment Prevention & Maker-Checker Enforcement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Financial Integrity / Separation-of-Duties Bypass |
| Impact | High |
| Affected File | `src/routes/api.ts:2211`, `src/routes/api.ts:2320` |
| Test Scenario | Officer submits a payment twice for the same cargo or reuses `verificationReference` across shipments, then attempts to self-verify `POST /api/payments/:id/verify`. |

#### How It Was Fixed
Serialized payment creation per cargo via `pg_advisory_xact_lock(${cargo.id})`, blocked existing `SUBMITTED`/`VERIFIED` payments or duplicate `verificationReference` values with `409 Conflict`, and enforced `existing.submittedByUid !== actor.uid` plus regional verification checks.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Officer submits `POST /api/payments` for cargo A with ref `BANK-TEST-*` | Created in `SUBMITTED` state (`201 Created`) |
| 2 | Officer retries `POST /api/payments` for cargo A or reuses same ref on cargo B | `src/routes/api.ts:2221` / `2233` returns `409 Conflict` |
| 3 | Same officer calls `POST /api/payments/:id/verify` | `src/routes/api.ts:2320` blocks self-verification with `403 Maker-checker violation` |
| 4 | Independent Regional Admin verifies payment; Reconciliation Officer requests reversal; Super Admin approves | Payment verified + receipt generated, then safely transitioned to `REVERSED` while preserving original payment record |

#### Conclusion
**Fix Verified** - Verified end-to-end against Cloud SQL PostgreSQL in `tests/audit-integration.test.ts`.

---

### 4. Fail-Closed GPS Telematics Ingestion Adapter
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthenticated Telemetry Spoofing / Missing Integration Guard |
| Impact | Medium |
| Affected File | `src/routes/api.ts:1793` |
| Test Scenario | External caller posts coordinates to `POST /api/gps/ingest` without `GPS_PROVIDER_API_KEY` set, with wrong `x-gps-provider-key`, and with out-of-range coordinates (`latitude: 250`). |

#### How It Was Fixed
Added an isolated hardware adapter endpoint that fails closed (`503 gps_provider_not_configured`) when `GPS_PROVIDER_API_KEY` is unset, checks `x-gps-provider-key` via `timingSafeEqual`, rate-limits requests, and validates coordinate and timestamp bounds.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/gps/ingest` called when `GPS_PROVIDER_API_KEY` is empty | `src/routes/api.ts:1801` returns `503` |
| 2 | `POST /api/gps/ingest` called with invalid `x-gps-provider-key` | `src/routes/api.ts:1809` returns `401 Unauthorized` |
| 3 | `POST /api/gps/ingest` called with valid key and `latitude: 250` | `src/routes/api.ts:1833` returns `400 Invalid GPS coordinates` |

#### Conclusion
**Fix Verified** - Live GPS remains explicitly disabled until an external provider API key is provisioned; manual checkpoints and simulated demo telemetry remain strictly labeled.
