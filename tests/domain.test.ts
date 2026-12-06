import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuplicateSignature,
  calculateAuthorizedFee,
  formatLocationSourceLabel,
  isValidJourneyTransition,
  normalizeWeightToKg,
  sanitizePublicTrackingView,
  validateEthiopianPhone,
} from '../src/lib/domain-logic.ts';

test('Ethiopian phone validation accepts +2519/+2517/09/07 and rejects invalid numbers', () => {
  assert.equal(validateEthiopianPhone('+251911223344'), true);
  assert.equal(validateEthiopianPhone('0911223344'), true);
  assert.equal(validateEthiopianPhone('0711223344'), true);
  assert.equal(validateEthiopianPhone('12345'), false);
  assert.equal(validateEthiopianPhone('+15551234567'), false);
});

test('Weight normalization converts quintals and metric tonnes accurately', () => {
  assert.equal(normalizeWeightToKg(1000, 'KG'), 1000);
  assert.equal(normalizeWeightToKg(10, 'QUINTAL'), 1000);
  assert.equal(normalizeWeightToKg(2.5, 'TONNE'), 2500);
  assert.throws(() => normalizeWeightToKg(0, 'KG'));
});

test('Fee calculation requires APPROVED and effective-dated tariff, supporting zero-fee fallback', () => {
  const demoSchedule = {
    id: 1,
    code: 'DEMO-Q-10',
    title: 'Demo Quintal Tariff',
    feeType: 'GOV_REGISTRATION_FEE',
    calculationMethod: 'PER_QUINTAL',
    rateEtb: '10.00',
    cargoCategoryId: null,
    regionId: null,
    approvalReference: 'DEMO-REF-1',
    authorizedInstitution: 'Demo',
    legalBasisNote: 'Illustrative',
    effectiveFrom: new Date('2026-01-01T00:00:00Z'),
    effectiveTo: new Date('2026-12-31T23:59:59Z'),
    approvalStatus: 'APPROVED',
    isDemo: true,
  };

  // 1,000 kg at ETB 10 / 100 kg = ETB 100
  const calc = calculateAuthorizedFee({
    weightKg: 1000,
    packageCount: 10,
    cargoCategoryId: 1,
    loadingRegionId: 1,
    schedules: [demoSchedule],
    evaluationDate: new Date('2026-06-01T00:00:00Z'),
  });
  assert.equal(calc.applicableFeeEtb, 100);
  assert.equal(calc.noFeeApplicable, false);

  // Unapproved tariff must NOT charge any fee
  const unapprovedCalc = calculateAuthorizedFee({
    weightKg: 1000,
    packageCount: 10,
    cargoCategoryId: 1,
    loadingRegionId: 1,
    schedules: [{ ...demoSchedule, approvalStatus: 'PENDING_APPROVAL' }],
    evaluationDate: new Date('2026-06-01T00:00:00Z'),
  });
  assert.equal(unapprovedCalc.applicableFeeEtb, 0);
  assert.equal(unapprovedCalc.noFeeApplicable, true);

  // Expired tariff must NOT charge any fee
  const expiredCalc = calculateAuthorizedFee({
    weightKg: 1000,
    packageCount: 10,
    cargoCategoryId: 1,
    loadingRegionId: 1,
    schedules: [demoSchedule],
    evaluationDate: new Date('2027-02-01T00:00:00Z'),
  });
  assert.equal(expiredCalc.applicableFeeEtb, 0);
  assert.equal(expiredCalc.noFeeApplicable, true);
});

test('Duplicate cargo signature matches identical shipment details', () => {
  const sig1 = buildDuplicateSignature({
    ownerPhone: '+251 911-223-344',
    loadingStationId: 1,
    destinationRegionId: 2,
    vehicleId: 5,
    weightKg: 1000,
    description: 'Consumer Goods Batch A',
  });
  const sig2 = buildDuplicateSignature({
    ownerPhone: '+251911223344',
    loadingStationId: 1,
    destinationRegionId: 2,
    vehicleId: 5,
    weightKg: 1000,
    description: '  consumer goods batch a  ',
  });
  assert.equal(sig1, sig2);
});

test('Journey status transitions enforce lifecycle rules', () => {
  assert.equal(isValidJourneyTransition('LOADING', 'IN_TRANSIT'), true);
  assert.equal(isValidJourneyTransition('IN_TRANSIT', 'AT_CHECKPOINT'), true);
  assert.equal(isValidJourneyTransition('DELIVERY_COMPLETED', 'IN_TRANSIT'), false);
  assert.equal(isValidJourneyTransition('CANCELLED', 'LOADING'), false);
});

test('Manual checkpoint updates are never labeled as Live GPS', () => {
  assert.equal(formatLocationSourceLabel('MANUAL_CHECKPOINT'), 'Manual Checkpoint Update');
  assert.notEqual(formatLocationSourceLabel('MANUAL_CHECKPOINT'), 'Live GPS');
  assert.equal(formatLocationSourceLabel('SIMULATED_DEMO'), 'Simulated Demo Location (Not Live GPS)');
});

test('Public tracking sanitizer strips confidential driver, owner PII, and other merchants cargo', () => {
  const sanitized = sanitizePublicTrackingView({
    cargoMovementId: 'ECC-2026-000001',
    registrationStatus: 'APPROVED',
    description: 'Consumer Goods',
    weightKg: '1000.00',
    measurementUnit: 'KG',
    packageCount: 40,
    categoryName: 'Consumer Goods',
    originLabel: 'Addis Ababa',
    destinationLabel: 'Nekemte',
    vehiclePlateNumber: '3-04512-AA',
    journeyCode: 'JRN-2026-000001',
    journeyStatus: 'IN_TRANSIT',
    latestLocationText: 'Ambo Checkpoint',
    latestLocationSource: 'MANUAL_CHECKPOINT',
    latestLocationAt: '2026-12-05T10:00:00Z',
    applicableFeeEtb: '100.00',
    paymentStatus: 'VERIFIED',
    deliveryConfirmedAt: null,
    createdAt: '2026-12-05T08:00:00Z',
    isDemo: true,
    ownerPhone: '+251911550001',
    ownerBusinessId: 'TIN-9999',
    driverLicenseReference: 'DL-SECRET-123',
    driverPhone: '+251911223344',
    otherMerchantShipments: [{ id: 'ECC-2026-000002' }],
  });

  assert.equal('ownerPhone' in sanitized, false);
  assert.equal('ownerBusinessId' in sanitized, false);
  assert.equal('driverLicenseReference' in sanitized, false);
  assert.equal('driverPhone' in sanitized, false);
  assert.equal('otherMerchantShipments' in sanitized, false);
  assert.equal(sanitized.cargoMovementId, 'ECC-2026-000001');
  assert.equal(sanitized.latestLocationSourceLabel, 'Manual Checkpoint Update');
});
