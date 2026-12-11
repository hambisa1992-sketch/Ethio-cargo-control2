# PHP authentication migration notes

The current Express API uses Firebase Authentication ID tokens and calls Firebase Admin `verifyIdToken(token, true)`, enabling revocation checking. The Plesk target uses the official Kreait Firebase PHP SDK as the server-side verifier.

## Server configuration
- Install Composer dependencies from `composer.json` in a controlled build environment.
- Set `FIREBASE_PROJECT_ID`.
- Set `FIREBASE_CREDENTIALS_PATH` to a readable service-account JSON file stored outside the public document root.
- Never commit service-account JSON, private keys, Firebase credentials or actual tokens.
- Restrict file permissions and rotate service-account keys according to the provider's security policy.

## Verification contract
`FirebaseTokenVerifier::verify()` must be called for every protected request. It invokes Firebase Admin token verification with revocation checking enabled and returns only the verified UID and selected identity claims. A decoded JWT without cryptographic verification is never accepted.

## Account provisioning and role loading
The next API implementation stage must:
1. Find the application user by verified Firebase UID.
2. If absent, provision only the least-privilege `CARGO_OWNER` role, matching the existing Express middleware.
3. Reject suspended users.
4. Load the role and permissions from MySQL; never trust role or permission claims from the browser token.
5. Load assigned region, zone, woreda and station IDs from the database.
6. Apply the existing jurisdiction-aware RBAC functions to every record query and mutation.
7. Preserve the explicit one-time Federal Super Admin bootstrap; never grant it automatically.

## Operational caveat
The Firebase SDK requires Composer dependencies and outbound HTTPS access to Firebase services. Confirm dependency installation, PHP extensions, outbound connectivity, service-account storage and resource limits on the actual shared host before considering authentication production-ready.
