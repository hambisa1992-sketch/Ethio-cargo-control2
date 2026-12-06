import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  approvalRequests,
  auditLogs,
  cargoCategories,
  cargoMovements,
  cargoOwners,
  drivers,
  feeSchedules,
  freightDestinations,
  governmentReceipts,
  journeys,
  journeyStatusHistory,
  loadingActivityEvents,
  loadingPointDetails,
  loadingStations,
  mapVerificationRecords,
  notifications,
  payments,
  regions,
  systemSettings,
  users,
  vehicleDestinationAssignments,
  vehicleLocationEvents,
  vehicles,
} from '../src/db/schema.ts';
import { ensureBootstrapData } from '../src/db/seed.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import {
  canAccessCargo,
  canAccessJourney,
  canAccessPayment,
  canAccessRegion,
  canModifyTariffs,
  canMutateCargoJurisdiction,
  canMutateJourney,
  canVerifyPayment,
} from '../src/lib/rbac.ts';
import type { AuthenticatedActor } from '../src/middleware/auth.ts';
import { apiRouter } from '../src/routes/api.ts';

function makeActor(overrides: Partial<AuthenticatedActor>): AuthenticatedActor {
  return {
    id: 9001,
    uid: 'unit-actor-uid',
    email: 'unit@ecc.gov.et',
    fullName: 'Unit Test Actor',
    phone: '+251911000001',
    roleCode: 'CARGO_OWNER',
    scopeLevel: 'EXTERNAL',
    permissions: ['READ', 'CREATE'],
    assignedRegionId: null,
    assignedZoneId: null,
    assignedWoredaId: null,
    assignedStationId: null,
    institutionName: null,
    status: 'ACTIVE',
    ...overrides,
  };
}

let server: http.Server;
let baseUrl = '';

const createdTestUids = new Set<string>();
const createdCargoIds = new Set<number>();
const createdCargoCodes = new Set<string>();
const createdJourneyIds = new Set<number>();
const createdOwnerIds = new Set<number>();
const createdPaymentIds = new Set<number>();
const createdFeeIds = new Set<number>();
const createdApprovalIds = new Set<number>();
const createdAssignmentIds = new Set<number>();
const createdLocationEventIds = new Set<number>();

before(async () => {
  await ensureBootstrapData();
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  // Clean up only records created by this test suite so production/seeded state remains untouched
  if (createdPaymentIds.size > 0) {
    const ids = [...createdPaymentIds];
    await db.delete(governmentReceipts).where(inArray(governmentReceipts.paymentId, ids));
    await db.delete(payments).where(inArray(payments.id, ids));
  }
  if (createdCargoIds.size > 0) {
    const ids = [...createdCargoIds];
    await db.delete(payments).where(inArray(payments.cargoMovementId, ids));
    await db.delete(cargoMovements).where(inArray(cargoMovements.id, ids));
  }
  if (createdJourneyIds.size > 0) {
    const ids = [...createdJourneyIds];
    await db.delete(vehicleLocationEvents).where(inArray(vehicleLocationEvents.journeyId, ids));
    await db.delete(journeyStatusHistory).where(inArray(journeyStatusHistory.journeyId, ids));
    await db.delete(journeys).where(inArray(journeys.id, ids));
  }
  if (createdOwnerIds.size > 0) {
    await db.delete(cargoOwners).where(inArray(cargoOwners.id, [...createdOwnerIds]));
  }
  if (createdApprovalIds.size > 0) {
    await db.delete(approvalRequests).where(inArray(approvalRequests.id, [...createdApprovalIds]));
  }
  if (createdFeeIds.size > 0) {
    const fIds = [...createdFeeIds].map(String);
    await db.delete(approvalRequests).where(inArray(approvalRequests.entityId, fIds));
    await db.delete(feeSchedules).where(inArray(feeSchedules.id, [...createdFeeIds]));
  }
  if (createdCargoCodes.size > 0) {
    await db.delete(notifications).where(inArray(notifications.entityCode, [...createdCargoCodes]));
  }
  if (createdLocationEventIds.size > 0) {
    await db.delete(vehicleLocationEvents).where(inArray(vehicleLocationEvents.id, [...createdLocationEventIds]));
  }
  if (createdAssignmentIds.size > 0) {
    const aIds = [...createdAssignmentIds];
    await db.delete(loadingActivityEvents).where(inArray(loadingActivityEvents.assignmentId, aIds));
    await db.delete(vehicleDestinationAssignments).where(inArray(vehicleDestinationAssignments.id, aIds));
  }
  if (createdTestUids.size > 0) {
    const uids = [...createdTestUids];
    await db.delete(mapVerificationRecords).where(inArray(mapVerificationRecords.officerUid, uids));
    await db.delete(loadingActivityEvents).where(inArray(loadingActivityEvents.actorUid, uids));
    await db.delete(auditLogs).where(inArray(auditLogs.actorUid, uids));
    await db.delete(notifications).where(inArray(notifications.recipientUid, uids));
    await db.delete(users).where(inArray(users.uid, uids));
  }

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await createPool().end();
});

test('13-Role RBAC matrix enforces federal, regional, zone, woreda, station, merchant, driver, and operator boundaries', () => {
  const sampleCargo = {
    id: 101,
    cargoOwnerId: 11,
    loadingRegionId: 1,
    loadingZoneId: 10,
    loadingWoredaId: 100,
    loadingStationId: 500,
    destinationRegionId: 2,
    destinationZoneId: 20,
    destinationWoredaId: 200,
    vehicleId: 77,
    driverId: 88,
    registeredByUid: 'station-officer-uid',
  };

  const sampleJourney = {
    id: 202,
    vehicleId: 77,
    driverId: 88,
    originRegionId: 1,
    originStationId: 500,
    destinationRegionId: 2,
    destinationWoredaId: 200,
  };

  // Federal roles (read all, only super admin mutates tariffs/admin)
  for (const roleCode of ['FEDERAL_SUPER_ADMIN', 'FEDERAL_OFFICER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER']) {
    const actor = makeActor({ roleCode, scopeLevel: 'FEDERAL' });
    assert.equal(canAccessRegion(actor, 2), true);
    assert.equal(canAccessCargo(actor, sampleCargo), true);
    assert.equal(canAccessJourney(actor, sampleJourney), true);
    assert.equal(canAccessPayment(actor, sampleCargo), true);
  }
  assert.equal(canModifyTariffs(makeActor({ roleCode: 'FEDERAL_SUPER_ADMIN' })), true);
  assert.equal(canModifyTariffs(makeActor({ roleCode: 'AUDITOR' })), false);
  assert.equal(canMutateCargoJurisdiction(makeActor({ roleCode: 'AUDITOR' }), sampleCargo), false);

  // Regional roles
  for (const roleCode of ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER']) {
    const sameRegion = makeActor({ roleCode, assignedRegionId: 1 });
    const otherRegion = makeActor({ roleCode, assignedRegionId: 3 });
    assert.equal(canAccessCargo(sameRegion, sampleCargo), true);
    assert.equal(canAccessCargo(otherRegion, sampleCargo), false);
    assert.equal(canAccessJourney(otherRegion, sampleJourney), false);
    assert.equal(canAccessPayment(otherRegion, sampleCargo), false);
    assert.equal(canVerifyPayment(makeActor({ roleCode: 'REGIONAL_ADMIN', assignedRegionId: 1 }), 1), true);
    assert.equal(canVerifyPayment(makeActor({ roleCode: 'REGIONAL_ADMIN', assignedRegionId: 1 }), 2), false);
  }

  // Zone & Woreda roles
  const zoneMatch = makeActor({ roleCode: 'ZONE_TRANSPORT_OFFICER', assignedRegionId: 1, assignedZoneId: 10 });
  const zoneMiss = makeActor({ roleCode: 'ZONE_TRANSPORT_OFFICER', assignedRegionId: 1, assignedZoneId: 99 });
  assert.equal(canAccessCargo(zoneMatch, sampleCargo), true);
  assert.equal(canAccessCargo(zoneMiss, sampleCargo), false);
  assert.equal(canAccessJourney(zoneMatch, sampleJourney, { stationZoneById: new Map([[500, 10]]) }), true);
  assert.equal(canAccessJourney(zoneMiss, sampleJourney, { stationZoneById: new Map([[500, 10]]) }), false);

  const woredaMatch = makeActor({
    roleCode: 'WOREDA_TRANSPORT_OFFICER',
    assignedRegionId: 1,
    assignedZoneId: 10,
    assignedWoredaId: 100,
  });
  const woredaMiss = makeActor({
    roleCode: 'WOREDA_TRANSPORT_OFFICER',
    assignedRegionId: 1,
    assignedZoneId: 10,
    assignedWoredaId: 999,
  });
  assert.equal(canAccessCargo(woredaMatch, sampleCargo), true);
  assert.equal(canAccessCargo(woredaMiss, sampleCargo), false);

  // Station roles
  for (const roleCode of ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER']) {
    const stnMatch = makeActor({ roleCode, assignedRegionId: 1, assignedStationId: 500 });
    const stnMiss = makeActor({ roleCode, assignedRegionId: 1, assignedStationId: 501 });
    assert.equal(canAccessCargo(stnMatch, sampleCargo), true);
    assert.equal(canAccessCargo(stnMiss, sampleCargo), false);
    assert.equal(canMutateCargoJurisdiction(stnMiss, sampleCargo), false);
  }

  // External roles: CARGO_OWNER, DRIVER, TRANSPORT_OPERATOR
  const ownerSelf = makeActor({ uid: 'owner-1', roleCode: 'CARGO_OWNER' });
  const ownerOther = makeActor({ uid: 'owner-2', roleCode: 'CARGO_OWNER' });
  assert.equal(canAccessCargo(ownerSelf, sampleCargo, { ownerUserUid: 'owner-1' }), true);
  assert.equal(canAccessCargo(ownerOther, sampleCargo, { ownerUserUid: 'owner-1' }), false);

  const driverAssigned = makeActor({ roleCode: 'DRIVER' });
  assert.equal(canAccessJourney(driverAssigned, sampleJourney, { actorDriverIds: new Set([88]) }), true);
  assert.equal(canAccessJourney(driverAssigned, sampleJourney, { actorDriverIds: new Set([99]) }), false);
  assert.equal(canMutateJourney(driverAssigned, sampleJourney, 'LOCATION', { actorDriverIds: new Set([88]) }), true);
  assert.equal(canMutateJourney(driverAssigned, sampleJourney, 'CANCEL', { actorDriverIds: new Set([88]) }), false);

  const operatorAssigned = makeActor({ roleCode: 'TRANSPORT_OPERATOR' });
  assert.equal(canAccessCargo(operatorAssigned, sampleCargo, { actorVehicleIds: new Set([77]) }), true);
  assert.equal(canAccessCargo(operatorAssigned, sampleCargo, { actorVehicleIds: new Set([12]) }), false);
  assert.equal(canAccessPayment(operatorAssigned, sampleCargo), false);
});

test('Authentication rejects missing, malformed, and revoked Firebase tokens and defaults new accounts to CARGO_OWNER', async (t) => {
  // Missing token -> 401
  const unauthRes = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(unauthRes.status, 401);

  // Short malformed token -> 401
  const shortRes = await fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: 'Bearer short' },
  });
  assert.equal(shortRes.status, 401);

  const REVOKED_TOK = 'test-token-revoked-00000001';
  const FRESH_TOK = 'test-token-fresh-user-00001';

  // Revoked/invalid token -> 401
  const verifyMock = t.mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    if (token === REVOKED_TOK) {
      throw new Error('Firebase ID token has been revoked.');
    }
    if (token === FRESH_TOK) {
      return {
        uid: 'test-audit-fresh-uid',
        email: 'fresh.citizen@ecc-test.et',
        name: 'Fresh Sign-In Citizen',
      } as never;
    }
    throw new Error('Invalid token');
  });

  const revokedRes = await fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${REVOKED_TOK}` },
  });
  assert.equal(revokedRes.status, 401);

  // New user must receive least-privilege CARGO_OWNER even if users table has 0 admins
  createdTestUids.add('test-audit-fresh-uid');
  const meRes = await fetch(`${baseUrl}/api/me`, {
    headers: { Authorization: `Bearer ${FRESH_TOK}` },
  });
  assert.equal(meRes.status, 200);
  const meBody = (await meRes.json()) as { user: { roleCode: string; permissions: string[] } };
  assert.equal(meBody.user.roleCode, 'CARGO_OWNER');
  assert.notEqual(meBody.user.roleCode, 'FEDERAL_SUPER_ADMIN');

  // CARGO_OWNER must receive 403 on fleet registry and cargo creation
  const vehForbidden = await fetch(`${baseUrl}/api/vehicles`, {
    headers: { Authorization: `Bearer ${FRESH_TOK}` },
  });
  assert.equal(vehForbidden.status, 403);

  const cargoForbidden = await fetch(`${baseUrl}/api/cargo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${FRESH_TOK}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerName: 'Bypass Attempt' }),
  });
  assert.equal(cargoForbidden.status, 403);

  verifyMock.mock.restore();
});

test('One-time Federal Super Administrator bootstrap requires valid authorization and locks after single provisioning', async (t) => {
  const prevSecret = process.env.ECC_BOOTSTRAP_ADMIN_SECRET;
  const testSecret = `secret-${crypto.randomBytes(6).toString('hex')}`;
  process.env.ECC_BOOTSTRAP_ADMIN_SECRET = testSecret;

  const ADMIN_CAND_TOK = 'test-token-admin-candidate-01';
  const SECOND_TOK = 'test-token-second-user-000002';

  const verifyMock = t.mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    if (token === ADMIN_CAND_TOK) {
      return { uid: 'test-audit-boot-1', email: 'boot1@ecc-test.et', name: 'Boot Admin 1' } as never;
    }
    if (token === SECOND_TOK) {
      return { uid: 'test-audit-boot-2', email: 'boot2@ecc-test.et', name: 'Boot User 2' } as never;
    }
    throw new Error('Unauthorized');
  });

  createdTestUids.add('test-audit-boot-1');
  createdTestUids.add('test-audit-boot-2');

  const existingAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.roleCode, 'FEDERAL_SUPER_ADMIN'));

  try {
    // Provision initial users via /api/me
    await fetch(`${baseUrl}/api/me`, { headers: { Authorization: `Bearer ${ADMIN_CAND_TOK}` } });
    await fetch(`${baseUrl}/api/me`, { headers: { Authorization: `Bearer ${SECOND_TOK}` } });

    // Wrong secret is rejected
    const badSecretRes = await fetch(`${baseUrl}/api/admin/bootstrap`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_CAND_TOK}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bootstrapSecret: 'wrong-secret', institutionName: 'Ministry of Transport' }),
    });
    assert.equal(badSecretRes.status, 403);

    if (existingAdmins.length === 0) {
      // Authorized bootstrap succeeds once
      const okRes = await fetch(`${baseUrl}/api/admin/bootstrap`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ADMIN_CAND_TOK}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bootstrapSecret: testSecret, institutionName: 'Ministry of Transport' }),
      });
      assert.equal(okRes.status, 200);

      // Second bootstrap attempt is permanently locked (409)
      const secondRes = await fetch(`${baseUrl}/api/admin/bootstrap`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${SECOND_TOK}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bootstrapSecret: testSecret, institutionName: 'Rogue Admin' }),
      });
      assert.equal(secondRes.status, 409);

      const statusRes = await fetch(`${baseUrl}/api/admin/bootstrap-status`, {
        headers: { Authorization: `Bearer ${SECOND_TOK}` },
      });
      const statusJson = (await statusRes.json()) as { bootstrapRequired: boolean };
      assert.equal(statusJson.bootstrapRequired, false);
    }
  } finally {
    if (prevSecret === undefined) delete process.env.ECC_BOOTSTRAP_ADMIN_SECRET;
    else process.env.ECC_BOOTSTRAP_ADMIN_SECRET = prevSecret;
    verifyMock.mock.restore();
    await db.delete(systemSettings).where(eq(systemSettings.key, 'admin_bootstrap'));
  }
});

test('End-to-end cargo consolidation, regional isolation, QR, duplicate payment prevention, maker-checker, and reversal', async (t) => {
  const officerUid = 'test-audit-officer';
  const regionalUid = 'test-audit-reg-admin';
  const reconUid = 'test-audit-recon';
  const superAdminUid = 'test-audit-super';
  const merchantAUid = 'test-audit-merchant-a';

  createdTestUids.add(officerUid);
  createdTestUids.add(regionalUid);
  createdTestUids.add(reconUid);
  createdTestUids.add(superAdminUid);
  createdTestUids.add(merchantAUid);

  const [regList, stnList, catList, vehList, drvList] = await Promise.all([
    db.select().from(regions),
    db.select().from(loadingStations),
    db.select().from(cargoCategories),
    db.select().from(vehicles),
    db.select().from(drivers),
  ]);

  const station = stnList[0];
  const destRegion = regList.find((r) => r.id !== station.regionId) ?? regList[0];
  const category = catList[0];
  const vehicle = vehList[0];
  const driver = drvList[0];
  assert.ok(station && destRegion && category && vehicle && driver);

  const TOK_OFFICER = 'test-token-officer-00000001';
  const TOK_REGIONAL = 'test-token-regional-0000001';
  const TOK_RECON = 'test-token-recon-0000000001';
  const TOK_SUPER = 'test-token-super-0000000001';
  const TOK_MERCHANT_A = 'test-token-merchant-a-00001';

  const verifyMock = t.mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    const map: Record<string, { uid: string; email: string; name: string }> = {
      [TOK_OFFICER]: { uid: officerUid, email: 'officer@ecc-test.et', name: 'Station Officer' },
      [TOK_REGIONAL]: { uid: regionalUid, email: 'reg@ecc-test.et', name: 'Regional Admin' },
      [TOK_RECON]: { uid: reconUid, email: 'recon@ecc-test.et', name: 'Recon Officer' },
      [TOK_SUPER]: { uid: superAdminUid, email: 'super@ecc-test.et', name: 'Super Admin' },
      [TOK_MERCHANT_A]: { uid: merchantAUid, email: 'merchanta@ecc-test.et', name: 'Merchant A' },
    };
    if (!map[token]) throw new Error('Invalid token');
    return map[token] as never;
  });

  try {
    // Seed test users with explicit least-privilege assignments directly in DB
    await db.insert(users).values([
      {
        uid: officerUid,
        email: 'officer@ecc-test.et',
        fullName: 'Station Officer',
        roleCode: 'CARGO_REGISTRATION_OFFICER',
        assignedRegionId: station.regionId,
        assignedStationId: station.id,
        status: 'ACTIVE',
      },
      {
        uid: regionalUid,
        email: 'reg@ecc-test.et',
        fullName: 'Regional Admin',
        roleCode: 'REGIONAL_ADMIN',
        assignedRegionId: station.regionId,
        status: 'ACTIVE',
      },
      {
        uid: reconUid,
        email: 'recon@ecc-test.et',
        fullName: 'Recon Officer',
        roleCode: 'PAYMENT_RECONCILIATION_OFFICER',
        status: 'ACTIVE',
      },
      {
        uid: superAdminUid,
        email: 'super@ecc-test.et',
        fullName: 'Super Admin',
        roleCode: 'FEDERAL_SUPER_ADMIN',
        status: 'ACTIVE',
      },
      {
        uid: merchantAUid,
        email: 'merchanta@ecc-test.et',
        fullName: 'Merchant A',
        roleCode: 'CARGO_OWNER',
        status: 'ACTIVE',
      },
    ]);

    // Regional isolation: Regional Admin in station.regionId cannot query another region's dashboard
    if (destRegion.id !== station.regionId) {
      const crossRegRes = await fetch(`${baseUrl}/api/dashboard?regionId=${destRegion.id}`, {
        headers: { Authorization: `Bearer ${TOK_REGIONAL}` },
      });
      assert.equal(crossRegRes.status, 403);
    }

    // Create an approved tariff if none yields >0 fee so payment verification & receipt can be tested reliably
    const [testFee] = await db
      .insert(feeSchedules)
      .values({
        code: `TEST-TRF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        title: 'Test Audit Quintal Fee',
        feeType: 'GOV_REGISTRATION_FEE',
        calculationMethod: 'PER_QUINTAL',
        rateEtb: '10.00',
        cargoCategoryId: category.id,
        regionId: station.regionId,
        approvalReference: 'TEST-REF-001',
        authorizedInstitution: 'Audit Test',
        legalBasisNote: 'Automated test schedule',
        effectiveFrom: new Date('2025-01-01T00:00:00Z'),
        effectiveTo: new Date('2028-12-31T23:59:59Z'),
        approvalStatus: 'APPROVED',
        isDemo: true,
        createdByUid: superAdminUid,
        approvedByUid: reconUid,
      })
      .returning();
    createdFeeIds.add(testFee.id);

    // 1. Register Merchant A cargo (creates shared journey)
    const regARes = await fetch(`${baseUrl}/api/cargo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Merchant A Coffee',
        ownerPhone: '+251911770001',
        ownerUserUid: merchantAUid,
        cargoCategoryId: category.id,
        description: 'Washed Coffee Lot A',
        weight: 500,
        measurementUnit: 'KG',
        packageCount: 10,
        loadingRegionId: station.regionId,
        loadingZoneId: station.zoneId,
        loadingWoredaId: station.woredaId,
        loadingStationId: station.id,
        destinationRegionId: destRegion.id,
        vehicleId: vehicle.id,
        driverId: driver.id,
        isDemo: true,
      }),
    });
    assert.equal(regARes.status, 201);
    const bodyA = (await regARes.json()) as { cargo: { id: number; cargoMovementId: string; journeyId: number; cargoOwnerId: number; applicableFeeEtb: string }; qrDataUrl: string };
    createdCargoIds.add(bodyA.cargo.id);
    createdCargoCodes.add(bodyA.cargo.cargoMovementId);
    createdJourneyIds.add(bodyA.cargo.journeyId);
    createdOwnerIds.add(bodyA.cargo.cargoOwnerId);
    assert.ok(bodyA.qrDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(Number(bodyA.cargo.applicableFeeEtb) > 0);

    // 2. Register Merchant B cargo onto the SAME journey (multi-merchant consolidation)
    const regBRes = await fetch(`${baseUrl}/api/cargo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Merchant B Hardware',
        ownerPhone: '+251911770002',
        cargoCategoryId: category.id,
        description: 'Steel Coils Lot B',
        weight: 600,
        measurementUnit: 'KG',
        packageCount: 12,
        loadingRegionId: station.regionId,
        loadingZoneId: station.zoneId,
        loadingWoredaId: station.woredaId,
        loadingStationId: station.id,
        destinationRegionId: destRegion.id,
        vehicleId: vehicle.id,
        driverId: driver.id,
        journeyId: bodyA.cargo.journeyId,
        isDemo: true,
      }),
    });
    assert.equal(regBRes.status, 201);
    const bodyB = (await regBRes.json()) as { cargo: { id: number; cargoMovementId: string; cargoOwnerId: number } };
    createdCargoIds.add(bodyB.cargo.id);
    createdCargoCodes.add(bodyB.cargo.cargoMovementId);
    createdOwnerIds.add(bodyB.cargo.cargoOwnerId);
    assert.notEqual(bodyA.cargo.cargoMovementId, bodyB.cargo.cargoMovementId);

    // 3. Cross-merchant privacy on consolidated journeys: Merchant A must only see Merchant A's shipment
    const jrnMerchantRes = await fetch(`${baseUrl}/api/journeys`, {
      headers: { Authorization: `Bearer ${TOK_MERCHANT_A}` },
    });
    assert.equal(jrnMerchantRes.status, 200);
    const jrnMerchantBody = (await jrnMerchantRes.json()) as {
      journeys: Array<{
        id: number;
        driverName: string;
        originLatitude?: number | null;
        statusHistory?: Array<{ newStatus: string }>;
        shipments: Array<{ cargoMovementId: string }>;
      }>;
    };
    const sharedJrn = jrnMerchantBody.journeys.find((j) => j.id === bodyA.cargo.journeyId);
    assert.ok(sharedJrn);
    assert.equal(sharedJrn.shipments.length, 1);
    assert.equal(sharedJrn.shipments[0].cargoMovementId, bodyA.cargo.cargoMovementId);
    assert.equal(sharedJrn.driverName, 'Assigned Driver');
    assert.notEqual(sharedJrn.driverName, driver.fullName);
    assert.ok(Array.isArray(sharedJrn.statusHistory) && sharedJrn.statusHistory.length >= 1);
    assert.ok(typeof sharedJrn.originLatitude === 'number');

    // 3b. Global search RBAC isolation & Mercato reference verification
    const refRes = await fetch(`${baseUrl}/api/public/reference`);
    assert.equal(refRes.status, 200);
    const refJson = (await refRes.json()) as {
      loadingStations: Array<{ code: string }>;
      checkpoints: Array<{ code: string }>;
    };
    assert.ok(refJson.loadingStations.some((s) => s.code === 'STN-AA-MERCATO'));
    assert.ok(refJson.checkpoints.some((c) => c.code === 'CHK-AA-MERCATO'));

    const searchMerchantBRes = await fetch(
      `${baseUrl}/api/search?q=${encodeURIComponent(bodyB.cargo.cargoMovementId)}`,
      { headers: { Authorization: `Bearer ${TOK_MERCHANT_A}` } }
    );
    assert.equal(searchMerchantBRes.status, 200);
    const searchMerchantBJson = (await searchMerchantBRes.json()) as {
      cargos: Array<{ cargoMovementId: string }>;
      vehicles: Array<unknown>;
    };
    assert.equal(searchMerchantBJson.cargos.length, 0);
    assert.equal(searchMerchantBJson.vehicles.length, 0);

    const searchMerchantARes = await fetch(
      `${baseUrl}/api/search?q=${encodeURIComponent(bodyA.cargo.cargoMovementId)}`,
      { headers: { Authorization: `Bearer ${TOK_MERCHANT_A}` } }
    );
    assert.equal(searchMerchantARes.status, 200);
    const searchMerchantAJson = (await searchMerchantARes.json()) as {
      cargos: Array<{ cargoMovementId: string }>;
    };
    assert.equal(searchMerchantAJson.cargos.length, 1);

    const vehOfficerRes = await fetch(`${baseUrl}/api/vehicles`, {
      headers: { Authorization: `Bearer ${TOK_OFFICER}` },
    });
    assert.equal(vehOfficerRes.status, 200);
    const vehOfficerJson = (await vehOfficerRes.json()) as {
      vehicles: Array<{ id: number; assignedJourneyCount?: number }>;
    };
    assert.ok(vehOfficerJson.vehicles.some((v) => typeof v.assignedJourneyCount === 'number'));

    // 4. QR verification endpoint & public tracking privacy check
    const qrRes = await fetch(`${baseUrl}/api/qr?value=${encodeURIComponent(bodyA.cargo.cargoMovementId)}`);
    assert.equal(qrRes.status, 200);
    const trackRes = await fetch(`${baseUrl}/api/public/track/${encodeURIComponent(bodyA.cargo.cargoMovementId)}`);
    assert.equal(trackRes.status, 200);
    const trackBody = (await trackRes.json()) as { tracking: Record<string, unknown> };
    assert.equal('ownerPhone' in trackBody.tracking, false);
    assert.equal('driverPhone' in trackBody.tracking, false);
    assert.equal('driverLicenseReference' in trackBody.tracking, false);

    // 5. Payment submission + duplicate prevention + maker-checker verification + reversal
    const uniqueRef = `BANK-TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const payRes = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cargoMovementId: bodyA.cargo.id,
        paymentMethod: 'BANK_TRANSFER',
        paymentProvider: 'DEMO_BANK_SANDBOX',
        verificationReference: uniqueRef,
      }),
    });
    assert.equal(payRes.status, 201);
    const payBody = (await payRes.json()) as { payment: { id: number; status: string } };
    createdPaymentIds.add(payBody.payment.id);
    assert.equal(payBody.payment.status, 'SUBMITTED');

    // Duplicate active payment for same cargo -> 409
    const dupCargoPay = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cargoMovementId: bodyA.cargo.id,
        paymentMethod: 'BANK_TRANSFER',
        paymentProvider: 'DEMO_BANK_SANDBOX',
        verificationReference: `${uniqueRef}-2`,
      }),
    });
    assert.equal(dupCargoPay.status, 409);

    // Reused bank reference on Merchant B cargo -> 409
    const dupRefPay = await fetch(`${baseUrl}/api/payments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cargoMovementId: bodyB.cargo.id,
        paymentMethod: 'BANK_TRANSFER',
        paymentProvider: 'DEMO_BANK_SANDBOX',
        verificationReference: uniqueRef,
      }),
    });
    assert.equal(dupRefPay.status, 409);

    // Submitter self-verification must be blocked -> 403 Maker-checker violation
    const selfVerifyRes = await fetch(`${baseUrl}/api/payments/${payBody.payment.id}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFFICER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationReference: uniqueRef, outcome: 'VERIFIED' }),
    });
    assert.equal(selfVerifyRes.status, 403);

    // Regional Admin (not submitter) verifies payment -> 200 + receipt issued
    const verifyPayRes = await fetch(`${baseUrl}/api/payments/${payBody.payment.id}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_REGIONAL}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationReference: uniqueRef, outcome: 'VERIFIED' }),
    });
    assert.equal(verifyPayRes.status, 200);
    const verifyPayJson = (await verifyPayRes.json()) as { updatedPayment: { status: string }; receipt: { receiptNumber: string } };
    assert.equal(verifyPayJson.updatedPayment.status, 'VERIFIED');
    assert.ok(verifyPayJson.receipt.receiptNumber.startsWith('ECC-RCPT-'));

    // Request reversal (by Recon Officer), approved by Super Admin
    const revReqRes = await fetch(`${baseUrl}/api/payments/${payBody.payment.id}/reverse-request`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_RECON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Audit test payment reversal verification' }),
    });
    assert.equal(revReqRes.status, 201);
    const revReqJson = (await revReqRes.json()) as { approval: { id: number } };
    createdApprovalIds.add(revReqJson.approval.id);

    const decideRes = await fetch(`${baseUrl}/api/approvals/${revReqJson.approval.id}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_SUPER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'APPROVED', reviewNote: 'Verified reversal test' }),
    });
    assert.equal(decideRes.status, 200);

    // Original payment record preserved in REVERSED state
    const [preservedPay] = await db.select().from(payments).where(eq(payments.id, payBody.payment.id)).limit(1);
    assert.equal(preservedPay.status, 'REVERSED');

    // Audit trail contains recorded actions for test actors
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.actorUid, officerUid));
    assert.ok(logs.length >= 2);
  } finally {
    verifyMock.mock.restore();
  }
});

test('GPS ingestion adapter fails closed without GPS_PROVIDER_API_KEY, validates auth & coordinates, and enforces public tracking rate limit', async () => {
  const prevGpsKey = process.env.GPS_PROVIDER_API_KEY;
  delete process.env.GPS_PROVIDER_API_KEY;

  const [veh] = await db.select().from(vehicles).limit(1);
  assert.ok(veh);

  try {
    // Without configured GPS_PROVIDER_API_KEY -> 503
    const unconfiguredRes = await fetch(`${baseUrl}/api/gps/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vehiclePlateNumber: veh.plateNumber, latitude: 9.0, longitude: 38.75 }),
    });
    assert.equal(unconfiguredRes.status, 503);

    // With configured key -> wrong key 401, valid key + out-of-range coords 400
    process.env.GPS_PROVIDER_API_KEY = 'gps-secret-test-key';

    const badKeyRes = await fetch(`${baseUrl}/api/gps/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gps-provider-key': 'wrong' },
      body: JSON.stringify({ vehiclePlateNumber: veh.plateNumber, latitude: 9.0, longitude: 38.75 }),
    });
    assert.equal(badKeyRes.status, 401);

    const badCoordsRes = await fetch(`${baseUrl}/api/gps/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gps-provider-key': 'gps-secret-test-key' },
      body: JSON.stringify({ vehiclePlateNumber: veh.plateNumber, latitude: 250, longitude: 38.75 }),
    });
    assert.equal(badCoordsRes.status, 400);

    // Public tracking rate limit triggers 429 after 60 requests in one minute from same IP
    let hit429 = false;
    for (let i = 0; i < 65; i += 1) {
      const r = await fetch(`${baseUrl}/api/public/track/ECC-2026-000001`);
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  } finally {
    if (prevGpsKey === undefined) delete process.env.GPS_PROVIDER_API_KEY;
    else process.env.GPS_PROVIDER_API_KEY = prevGpsKey;
  }
});

test('Database transaction rollback leaves zero persisted rows on failure', async () => {
  const marker = `ROLLBACK-TEST-${crypto.randomBytes(4).toString('hex')}`;
  await assert.rejects(
    async () => {
      await db.transaction(async (tx) => {
        await tx.insert(auditLogs).values({
          correlationId: crypto.randomUUID(),
          actorUid: 'rollback-test-uid',
          actorRole: 'SYSTEM',
          action: marker,
          entityType: 'SYSTEM',
          entityId: marker,
        });
        throw new Error('INTENTIONAL_ROLLBACK_TEST');
      });
    },
    /INTENTIONAL_ROLLBACK_TEST/
  );

  const persisted = await db.select().from(auditLogs).where(eq(auditLogs.action, marker));
  assert.equal(persisted.length, 0);
});

test('Public maps config endpoint exposes only browser Maps config and never leaks private server secrets', async () => {
  const prevMapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
  const prevSecret = process.env.ECC_BOOTSTRAP_ADMIN_SECRET;
  const prevGps = process.env.GPS_PROVIDER_API_KEY;

  process.env.VITE_GOOGLE_MAPS_API_KEY = 'test-browser-maps-key';
  process.env.ECC_BOOTSTRAP_ADMIN_SECRET = 'super-private-admin-secret';
  process.env.GPS_PROVIDER_API_KEY = 'super-private-gps-secret';

  try {
    const res = await fetch(`${baseUrl}/api/public/maps-config`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.configured, true);
    assert.equal(body.apiKey, 'test-browser-maps-key');
    assert.equal(body.mapId, 'DEMO_MAP_ID');
    assert.equal(body.requiredEnvVar, 'VITE_GOOGLE_MAPS_API_KEY');
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes('super-private-admin-secret'), false);
    assert.equal(serialized.includes('super-private-gps-secret'), false);
  } finally {
    if (prevMapsKey === undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    else process.env.VITE_GOOGLE_MAPS_API_KEY = prevMapsKey;
    if (prevSecret === undefined) delete process.env.ECC_BOOTSTRAP_ADMIN_SECRET;
    else process.env.ECC_BOOTSTRAP_ADMIN_SECRET = prevSecret;
    if (prevGps === undefined) delete process.env.GPS_PROVIDER_API_KEY;
    else process.env.GPS_PROVIDER_API_KEY = prevGps;
  }
});

test('Public destination discovery returns PostgreSQL-verified stations/trucks, enforces Harar awaiting verification, and strips PII', async () => {
  const listRes = await fetch(`${baseUrl}/api/public/destinations`);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as {
    destinations: Array<{ slug: string; nameEn: string; verificationStatus: string }>;
  };
  assert.ok(listJson.destinations.some((d) => d.slug === 'asosa' && d.verificationStatus === 'VERIFIED'));
  assert.ok(listJson.destinations.some((d) => d.slug === 'harar' && d.verificationStatus === 'AWAITING_VERIFICATION'));

  // Asosa verified discovery check
  const asosaRes = await fetch(`${baseUrl}/api/public/destinations/asosa`);
  assert.equal(asosaRes.status, 200);
  const asosaJson = (await asosaRes.json()) as {
    verified: boolean;
    loadingLocations: Array<{ stationCode: string; stationName: string; operationalStatus: string }>;
    vehicles: Array<{ plateNumber: string; mapStatus: string; availableCapacityKg: number | null }>;
  };
  assert.equal(asosaJson.verified, true);
  assert.ok(asosaJson.loadingLocations.some((s) => s.stationName.includes('Mercato')));
  assert.ok(asosaJson.loadingLocations.some((s) => s.stationName.includes('Kality')));
  assert.ok(asosaJson.vehicles.length >= 1);

  const asosaSerialized = JSON.stringify(asosaJson);
  assert.equal(asosaSerialized.includes('driverPhone'), false);
  assert.equal(asosaSerialized.includes('driverLicenseReference'), false);
  assert.equal(asosaSerialized.includes('ownerPhone'), false);
  assert.equal(asosaSerialized.includes('ownerBusinessId'), false);
  assert.equal(asosaSerialized.includes('Minalesh Tera'), false);
  assert.equal(asosaSerialized.includes('REF-AA-MINALESH'), false);

  // Dire Dawa truck 3-18920-OR preserves null availableCapacityKg ("Not specified")
  const ddRes = await fetch(`${baseUrl}/api/public/destinations/dire-dawa`);
  assert.equal(ddRes.status, 200);
  const ddJson = (await ddRes.json()) as {
    verified: boolean;
    vehicles: Array<{ plateNumber: string; availableCapacityKg: number | null }>;
  };
  assert.equal(ddJson.verified, true);
  const ddTruck = ddJson.vehicles.find((v) => v.plateNumber === '3-18920-OR');
  assert.ok(ddTruck);
  assert.equal(ddTruck.availableCapacityKg, null);

  // Harar awaits verification -> zero fabricated loading points or trucks
  const hararRes = await fetch(`${baseUrl}/api/public/destinations/harar`);
  assert.equal(hararRes.status, 200);
  const hararJson = (await hararRes.json()) as {
    verified: boolean;
    loadingLocations: unknown[];
    vehicles: unknown[];
  };
  assert.equal(hararJson.verified, false);
  assert.equal(hararJson.loadingLocations.length, 0);
  assert.equal(hararJson.vehicles.length, 0);
});

test('Minalesh Tera stays hidden publicly, officer endpoints scope & protect verification gates', async () => {
  // Public Mercato map and public reference exclude REF-AA-MINALESH
  const [mercatoRes, refRes] = await Promise.all([
    fetch(`${baseUrl}/api/public/mercato-map`),
    fetch(`${baseUrl}/api/public/reference`),
  ]);
  assert.equal(mercatoRes.status, 200);
  assert.equal(refRes.status, 200);
  const mercatoStr = await mercatoRes.text();
  const refStr = await refRes.text();
  assert.equal(mercatoStr.includes('REF-AA-MINALESH'), false);
  assert.equal(mercatoStr.includes('Minalesh Tera'), false);
  assert.equal(refStr.includes('REF-AA-MINALESH'), false);

  const [regAA] = await db.select().from(regions).where(eq(regions.code, 'AA')).limit(1);
  const [regOR] = await db.select().from(regions).where(eq(regions.code, 'OR')).limit(1);
  const [stnMercato] = await db.select().from(loadingStations).where(eq(loadingStations.code, 'STN-AA-MERCATO')).limit(1);
  const [lpdMinalesh] = await db.select().from(loadingPointDetails).where(eq(loadingPointDetails.code, 'REF-AA-MINALESH')).limit(1);
  const [lpdMercato] = await db.select().from(loadingPointDetails).where(eq(loadingPointDetails.stationId, stnMercato.id)).limit(1);
  const [hararDest] = await db.select().from(freightDestinations).where(eq(freightDestinations.slug, 'harar')).limit(1);
  assert.ok(regAA && regOR && stnMercato && lpdMinalesh && lpdMercato && hararDest);

  const aaRegAdminUid = `test-reg-aa-${crypto.randomBytes(4).toString('hex')}`;
  const orRegAdminUid = `test-reg-or-${crypto.randomBytes(4).toString('hex')}`;
  const stnAdminUid = `test-stn-aa-${crypto.randomBytes(4).toString('hex')}`;
  const ownerUid = `test-owner-gis-${crypto.randomBytes(4).toString('hex')}`;
  createdTestUids.add(aaRegAdminUid);
  createdTestUids.add(orRegAdminUid);
  createdTestUids.add(stnAdminUid);
  createdTestUids.add(ownerUid);

  await db.insert(users).values([
    {
      uid: aaRegAdminUid,
      email: `${aaRegAdminUid}@ecc.gov.et`,
      fullName: 'AA Regional Admin Test',
      roleCode: 'REGIONAL_ADMIN',
      assignedRegionId: regAA.id,
      status: 'ACTIVE',
    },
    {
      uid: orRegAdminUid,
      email: `${orRegAdminUid}@ecc.gov.et`,
      fullName: 'OR Regional Admin Test',
      roleCode: 'REGIONAL_ADMIN',
      assignedRegionId: regOR.id,
      status: 'ACTIVE',
    },
    {
      uid: stnAdminUid,
      email: `${stnAdminUid}@ecc.gov.et`,
      fullName: 'Mercato Station Admin Test',
      roleCode: 'LOADING_STATION_ADMIN',
      assignedRegionId: regAA.id,
      assignedStationId: stnMercato.id,
      status: 'ACTIVE',
    },
    {
      uid: ownerUid,
      email: `${ownerUid}@ecc.gov.et`,
      fullName: 'Cargo Owner GIS Test',
      roleCode: 'CARGO_OWNER',
      status: 'ACTIVE',
    },
  ]);

  const TOK_AA = 'tok-aa-gis';
  const TOK_OR = 'tok-or-gis';
  const TOK_STN = 'tok-stn-gis';
  const TOK_OWN = 'tok-own-gis';

  const verifyMock = test.mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    if (token === TOK_AA) return { uid: aaRegAdminUid, email: `${aaRegAdminUid}@ecc.gov.et` } as any;
    if (token === TOK_OR) return { uid: orRegAdminUid, email: `${orRegAdminUid}@ecc.gov.et` } as any;
    if (token === TOK_STN) return { uid: stnAdminUid, email: `${stnAdminUid}@ecc.gov.et` } as any;
    if (token === TOK_OWN) return { uid: ownerUid, email: `${ownerUid}@ecc.gov.et` } as any;
    throw new Error('Unknown token');
  });

  const prevMercatoOp = lpdMercato.operationalStatus;
  try {
    // Officer GIS endpoint exposes REF-AA-MINALESH explicitly tagged UNVERIFIED and not public
    const officerGisRes = await fetch(`${baseUrl}/api/geography/loading-points`, {
      headers: { Authorization: `Bearer ${TOK_AA}` },
    });
    assert.equal(officerGisRes.status, 200);
    const officerGisJson = (await officerGisRes.json()) as {
      loadingPoints: Array<{ code: string; verificationStatus: string; isPubliclyVisible: boolean }>;
    };
    const minaleshRow = officerGisJson.loadingPoints.find((p) => p.code === 'REF-AA-MINALESH');
    assert.ok(minaleshRow);
    assert.equal(minaleshRow.verificationStatus, 'UNVERIFIED');
    assert.equal(minaleshRow.isPubliclyVisible, false);

    // Cargo owner (403) and Station Admin (403) cannot verify/publish REF-AA-MINALESH
    const ownerVerifyRes = await fetch(`${baseUrl}/api/geography/loading-points/${lpdMinalesh.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_OWN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationStatus: 'VERIFIED', isPubliclyVisible: true }),
    });
    assert.equal(ownerVerifyRes.status, 403);

    const stnVerifyRes = await fetch(`${baseUrl}/api/geography/loading-points/${lpdMinalesh.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_STN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationStatus: 'VERIFIED', isPubliclyVisible: true }),
    });
    assert.equal(stnVerifyRes.status, 403);

    // Station Admin cannot verify destination -> 403
    const stnDestRes = await fetch(`${baseUrl}/api/geography/destinations/${hararDest.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_STN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ verificationStatus: 'VERIFIED' }),
    });
    assert.equal(stnDestRes.status, 403);

    // Cross-region OR Regional Admin cannot mutate AA station -> 403
    const crossRegRes = await fetch(`${baseUrl}/api/geography/loading-points/${lpdMercato.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_OR}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationalStatus: 'FULL' }),
    });
    assert.equal(crossRegRes.status, 403);

    // AA Regional Admin updates Mercato operational status OPEN -> FULL, public station activity reflects it, then restore
    const setFullRes = await fetch(`${baseUrl}/api/geography/loading-points/${lpdMercato.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_AA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationalStatus: 'FULL', lastStatusNote: 'Test gate full check' }),
    });
    assert.equal(setFullRes.status, 200);

    const activityRes = await fetch(`${baseUrl}/api/public/stations/${stnMercato.code}/activity`);
    assert.equal(activityRes.status, 200);
    const activityJson = (await activityRes.json()) as { station: { operationalStatus: string } };
    assert.equal(activityJson.station.operationalStatus, 'FULL');

    // Restore original operational status
    await fetch(`${baseUrl}/api/geography/loading-points/${lpdMercato.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${TOK_AA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationalStatus: prevMercatoOp, lastStatusNote: 'Restored after test' }),
    });
  } finally {
    verifyMock.mock.restore();
  }
});

test('Fleet assignment status transitions derive mapStatus cleanly and DRIVER_APP telemetry restricts unauthorized roles', async () => {
  const [regAA] = await db.select().from(regions).where(eq(regions.code, 'AA')).limit(1);
  const [stnMercato] = await db.select().from(loadingStations).where(eq(loadingStations.code, 'STN-AA-MERCATO')).limit(1);
  const [mekelleDest] = await db.select().from(freightDestinations).where(eq(freightDestinations.slug, 'mekelle')).limit(1);
  const [veh] = await db.select().from(vehicles).limit(1);
  const [jrn] = await db.select().from(journeys).limit(1);
  assert.ok(regAA && stnMercato && mekelleDest && veh && jrn);

  const superUid = `test-super-fleet-${crypto.randomBytes(4).toString('hex')}`;
  const officerUid = `test-off-fleet-${crypto.randomBytes(4).toString('hex')}`;
  createdTestUids.add(superUid);
  createdTestUids.add(officerUid);

  await db.insert(users).values([
    {
      uid: superUid,
      email: `${superUid}@ecc.gov.et`,
      fullName: 'Super Admin Fleet Test',
      roleCode: 'FEDERAL_SUPER_ADMIN',
      status: 'ACTIVE',
    },
    {
      uid: officerUid,
      email: `${officerUid}@ecc.gov.et`,
      fullName: 'Station Officer Fleet Test',
      roleCode: 'CARGO_REGISTRATION_OFFICER',
      assignedRegionId: regAA.id,
      assignedStationId: stnMercato.id,
      status: 'ACTIVE',
    },
  ]);

  const TOK_SUPER = 'tok-super-fleet';
  const TOK_OFF = 'tok-off-fleet';
  const verifyMock = test.mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    if (token === TOK_SUPER) return { uid: superUid, email: `${superUid}@ecc.gov.et` } as any;
    if (token === TOK_OFF) return { uid: officerUid, email: `${officerUid}@ecc.gov.et` } as any;
    throw new Error('Unknown token');
  });

  try {
    // Assign vehicle -> Mekelle at Mercato station as WAITING_FOR_CARGO
    const createRes = await fetch(`${baseUrl}/api/fleet/assignments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFF}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vehicleId: veh.id,
        destinationId: mekelleDest.id,
        loadingStationId: stnMercato.id,
        truckStatus: 'WAITING_FOR_CARGO',
        isDemo: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createJson = (await createRes.json()) as { assignment: { id: number; truckStatus: string } };
    createdAssignmentIds.add(createJson.assignment.id);
    assert.equal(createJson.assignment.truckStatus, 'WAITING_FOR_CARGO');

    // Transition -> LOADING -> READY_FOR_DEPARTURE -> DEPARTED
    for (const st of ['LOADING', 'READY_FOR_DEPARTURE', 'DEPARTED']) {
      const pRes = await fetch(`${baseUrl}/api/fleet/assignments/${createJson.assignment.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${TOK_OFF}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ truckStatus: st }),
      });
      assert.equal(pRes.status, 200);
    }

    const listRes = await fetch(`${baseUrl}/api/fleet/assignments`, {
      headers: { Authorization: `Bearer ${TOK_OFF}` },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { assignments: Array<{ id: number; mapStatus: string }> };
    const matched = listJson.assignments.find((a) => a.id === createJson.assignment.id);
    assert.ok(matched);
    assert.equal(matched.mapStatus, 'IN_TRANSIT');

    // Non-driver officer cannot spoof DRIVER_APP location source -> 403
    const spoofRes = await fetch(`${baseUrl}/api/journeys/${jrn.id}/location`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_OFF}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceType: 'DRIVER_APP',
        latitude: 9.03,
        longitude: 38.74,
        locationLabel: 'Spoof attempt',
      }),
    });
    assert.equal(spoofRes.status, 403);

    // Federal Super Admin records verified DRIVER_APP telemetry event -> 201
    const prevLat = jrn.latestLatitude;
    const prevLng = jrn.latestLongitude;
    const prevLabel = jrn.latestLocationText;
    const prevSrc = jrn.latestLocationSource;
    const prevAt = jrn.latestLocationAt;

    const drvLocRes = await fetch(`${baseUrl}/api/journeys/${jrn.id}/location`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOK_SUPER}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceType: 'DRIVER_APP',
        latitude: 9.0315,
        longitude: 38.7385,
        locationLabel: 'Mercato Loading Bay Test Ping',
      }),
    });
    assert.equal(drvLocRes.status, 201);
    const drvLocJson = (await drvLocRes.json()) as { locationEvent: { id: number; sourceType: string } };
    createdLocationEventIds.add(drvLocJson.locationEvent.id);
    assert.equal(drvLocJson.locationEvent.sourceType, 'DRIVER_APP');

    // Restore journey's prior latestLocation fields cleanly
    await db
      .update(journeys)
      .set({
        latestLatitude: prevLat,
        latestLongitude: prevLng,
        latestLocationText: prevLabel,
        latestLocationSource: prevSrc,
        latestLocationAt: prevAt,
      })
      .where(eq(journeys.id, jrn.id));
  } finally {
    verifyMock.mock.restore();
  }
});
