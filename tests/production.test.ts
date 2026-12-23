import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapConfigured, demoDataEnabled } from '../src/lib/production.ts';
import { distanceKm, nearestPoint } from '../src/lib/geo.ts';

test('production hides demo data unless explicitly enabled', () => {
  assert.equal(demoDataEnabled({}), false);
  assert.equal(demoDataEnabled({ NODE_ENV: 'production' }), false);
  assert.equal(demoDataEnabled({ ECC_ENABLE_DEMO_DATA: 'true' }), true);
});

test('production admin setup needs a server-side secret or email', () => {
  assert.equal(bootstrapConfigured({ NODE_ENV: 'production' }), false);
  assert.equal(bootstrapConfigured({ ECC_BOOTSTRAP_ADMIN_EMAIL: 'a@b.et' }), true);
});

test('nearest loading point is chosen by distance', () => {
  const addis = { latitude: 9.03, longitude: 38.74 };
  const points = [{ name: 'far', latitude: 9.6, longitude: 41.86 }, { name: 'near', latitude: 9.02, longitude: 38.75 }];
  assert.equal(nearestPoint(addis, points)?.name, 'near');
  assert.equal(nearestPoint(addis, []), null);
  assert.ok(distanceKm(addis, points[0]) > 300);
});

test('a shipment number alone reveals only status, origin and destination', async () => {
  const { limitPublicTracking } = await import('../src/lib/tracking.ts');
  const full = { cargoMovementId: 'ECC-2026-000001', registrationStatus: 'VERIFIED', origin: 'A', destination: 'B', isDemo: false, vehiclePlateNumber: 'X' };
  const hidden = limitPublicTracking(full, 'ECC-2026-000001', 'QR-SECRET');
  assert.equal(hidden.detailsHidden, true);
  assert.equal('vehiclePlateNumber' in hidden, false);
  assert.equal(limitPublicTracking(full, 'qr-secret', 'QR-SECRET').detailsHidden, false);
});
