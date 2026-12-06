# ETHIO CARGO CONTROL — Phase 1 Repair Plan

## Scope and operating constraints

This repair series preserves the existing React, Express, PostgreSQL, Drizzle and Firebase architecture. It does not activate a compulsory public levy, claim government authorization, or enable live payment collection. All tariffs remain illustrative until an applicable legal instrument, authorized institution, effective dates and approved settlement instructions are verified.

## Phase 1 business rule to implement

- One chargeable event is one loaded commercial truck journey departing the designated Addis Ababa origin area.
- Multiple merchants' cargo movements may belong to the same journey, but must not create duplicate truck-journey charges.
- Record two distinct milestones: `LEFT_MERCATO` and `EXITED_ADDIS_ABABA`. Neither event should be inferred from the other.
- The truck owner or authorized representative is the payer in the proposed model.
- Vehicle class/capacity, not manufacturer brand alone, should select any approved flat tariff.
- The 700 / 1,000 / 1,500 ETB examples are not approved tariffs and must never be treated as production prices.
- Phase 2 per-merchant/per-weight billing is out of scope for this release.

## Financial and payment controls

The current payment schema is cargo-movement-centric (`payments.cargoMovementId`) and the API submits payment against a cargo movement. It therefore does not yet enforce the agreed one-payment-per-truck-journey rule.

The safe redesign requires:
1. A journey-level fee assessment and payment record with a unique chargeable journey key.
2. A database-enforced idempotency constraint preventing a second active/verified journey payment.
3. A separate provider transaction identifier with uniqueness scoped to provider.
4. A verified provider callback/webhook before marking a payment as settled; a user-entered reference alone is not proof of payment.
5. A government receipt tied to the journey fee, while individual Cargo Movement IDs remain independently trackable.
6. A configurable settlement ledger. Do not hardcode the proposed 40/40/20 split; it requires legal and contractual approval. If no direct split is authorized, the public fee should settle to the designated government account and the technology operator should be paid under a separately authorized contract.

Do not migrate existing cargo-level payments automatically. First reconcile existing records and define a backward-compatible migration and rollback.

## Departure and evidence model

Add append-only journey milestone events with:
- event type (`LEFT_MERCATO`, `EXITED_ADDIS_ABABA`);
- observed timestamp and server receipt timestamp;
- source type (authorized officer, driver app, approved GPS provider, or demonstration);
- actor/provider identity and evidence reference;
- coordinates only where supplied by a trusted source;
- correction/supersession audit trail.

Do not label manual or simulated coordinates as live GPS. A location point alone must not trigger a legal penalty or payment enforcement.

## Public map

Public map output must include only active checkpoints. Loading points continue to require `VERIFIED` and `isPubliclyVisible`. Any future checkpoint publication workflow should add explicit verification and publication fields rather than treating `ACTIVE` as proof of field verification.

## Validation and release gates

- Unit tests cover fee eligibility, one charge per journey, multiple cargo movements on one journey, duplicate webhook delivery, provider-reference reuse, departure milestone ordering and event-source labels.
- Integration tests use an isolated test database and never mutate production data.
- Apply migrations only after backup, schema diff review, staging rehearsal and rollback validation.
- Verify build, typecheck, unit tests, integration tests and deployment health from actual CI/runtime evidence.
- Never claim production readiness based only on static source inspection.

## Changes in this branch

- Public Mercato map now filters out checkpoints whose status is not `ACTIVE`.
- Added a deterministic `npm test` command for the existing domain test suite.
- Documented PostgreSQL runtime and Drizzle admin environment variables in `.env.example`.

## Not yet implemented

The journey-level payment schema/API, append-only departure milestone table and provider webhook integration remain follow-on engineering work. They require coordinated schema migrations, API changes, UI updates, reconciliation rules and integration tests; they are intentionally not represented as completed here.
