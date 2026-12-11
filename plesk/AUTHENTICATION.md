# Authentication and account authorization

The Plesk PHP API uses Firebase ID tokens for identity and MySQL for application
authorization. Firebase claims establish identity only; application roles,
permissions, account status, and jurisdiction assignments are loaded from the
database for each authenticated request.

## Implemented foundation

- Verify Firebase signature, issuer, audience, expiry, and revocation through
  the Firebase Admin SDK using verifyIdToken(token, true).
- Resolve the Firebase UID against users.uid.
- Provision a previously unseen UID as CARGO_OWNER only.
- Preserve existing role and jurisdiction assignments for known users.
- Reject accounts whose database status is not ACTIVE.
- Load permissions and scope_level from the roles table.
- Fail closed if the least-privilege role or a user's role record is missing,
  or if the permissions JSON is malformed.

## Integration contract

Construct FirebaseTokenVerifier using the configured Firebase project ID and
service-account file outside plesk/public. After extracting a Bearer token,
call verify() and pass the returned identity to
UserRepository(Database::connection())->findOrProvision($identity).

Map AccountSuspendedException to HTTP 403. Map missing, malformed, expired, or
revoked Firebase credentials to HTTP 401. Database/configuration failures must
be logged privately and return a generic HTTP 500; do not leak SQL, Firebase,
or service-account details to clients.

Use RoleAuthorizer::hasAllPermissions() and
RoleAuthorizer::hasAllowedRole() only with the actor loaded from this
repository. Endpoint handlers must enforce jurisdiction restrictions in SQL
queries and on every mutation; hiding records in the frontend is not security.

## Important parity gaps (not yet implemented)

- Express currently calls ensureBootstrapData() during authenticated requests;
  the PHP port must not silently seed demonstration data in production.
- The one-time federal administrator bootstrap is not ported. No account is
  promoted to an administrator by this repository.
- Driver, cargo-owner, and transport-operator relationship resolution is not
  ported yet.
- Jurisdiction-aware cargo, journey, payment, station, and tariff policies must
  be ported endpoint-by-endpoint before those endpoints are enabled.
- Authentication middleware has not yet been wired into the public PHP router.
- No live Firebase verification or MySQL integration test has been run.

Never expose service-account JSON, database credentials, raw tokens, or detailed
provider errors in API responses.
