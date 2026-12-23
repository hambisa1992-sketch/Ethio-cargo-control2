import crypto from 'node:crypto';
import express, { Request, Response } from 'express';
import { and, desc, eq, gte, ilike, inArray, lte, ne, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db } from '../db/index.ts';
import {
  approvalRequests,
  auditLogs,
  cargoCategories,
  cargoMovements,
  cargoOwners,
  checkpoints,
  deliveryConfirmations,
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
  roles,
  systemSettings,
  transportOperators,
  users,
  vehicleDestinationAssignments,
  vehicleLocationEvents,
  vehicles,
  woredas,
  zones,
} from '../db/schema.ts';
import { ensureBootstrapData, resetDemoData } from '../db/seed.ts';
import { bootstrapConfigured, demoDataEnabled } from '../lib/production.ts';
import { limitPublicTracking } from '../lib/tracking.ts';
import {
  buildDuplicateSignature,
  calculateAuthorizedFee,
  derivePublicMapVehicleStatus,
  isValidJourneyTransition,
  isValidStationOperationalStatus,
  isValidTruckLoadingStatus,
  JourneyStatus,
  LoadingPointCategory,
  LocationSourceType,
  MeasurementUnit,
  normalizeWeightToKg,
  sanitizePublicTrackingView,
  sanitizePublicVehicleAssignment,
  StationOperationalStatus,
  TruckLoadingStatus,
  validateEthiopianPhone,
} from '../lib/domain-logic.ts';
import {
  canAccessCargo,
  canAccessJourney,
  canAccessPayment,
  canAccessRegion,
  canModifyTariffs,
  canMutateCargoJurisdiction,
  canMutateJourney,
  canVerifyPayment,
  createNotification,
  FEDERAL_ROLES,
  isTimingSafeMatch,
  normalizePhone,
  recordAuditEvent,
  REGIONAL_ROLES,
  STATION_ROLES,
} from '../lib/rbac.ts';
import {
  AuthenticatedActor,
  AuthRequest,
  requireAuth,
  requirePermissions,
  requireRoles,
} from '../middleware/auth.ts';

export const apiRouter = express.Router();

// Bounded in-memory rate limiter for public & telemetry endpoints
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucket: string, key: string, maxPerMinute = 60): boolean {
  const now = Date.now();
  if (rateLimitMap.size > 5000) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (now > v.resetAt) rateLimitMap.delete(k);
    }
  }
  const composite = `${bucket}:${key}`;
  const entry = rateLimitMap.get(composite);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(composite, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMinute) {
    return false;
  }
  entry.count += 1;
  return true;
}

async function resolveExternalActorLinks(actor: AuthenticatedActor) {
  const [ownerRows, driverRows, operatorRows, vehicleRows] = await Promise.all([
    actor.roleCode === 'CARGO_OWNER'
      ? db.select({ id: cargoOwners.id }).from(cargoOwners).where(eq(cargoOwners.ownerUserUid, actor.uid))
      : Promise.resolve([]),
    actor.roleCode === 'DRIVER' ? db.select().from(drivers) : Promise.resolve([]),
    actor.roleCode === 'TRANSPORT_OPERATOR' ? db.select().from(transportOperators) : Promise.resolve([]),
    actor.roleCode === 'TRANSPORT_OPERATOR' ? db.select().from(vehicles) : Promise.resolve([]),
  ]);

  const actorPhone = normalizePhone(actor.phone);
  const ownerIds = new Set(ownerRows.map((o) => o.id));

  const actorDriverIds = new Set<number>();
  if (actor.roleCode === 'DRIVER') {
    for (const d of driverRows) {
      if (d.driverUserUid && d.driverUserUid === actor.uid) {
        actorDriverIds.add(d.id);
      } else if (actorPhone && normalizePhone(d.phone) === actorPhone) {
        actorDriverIds.add(d.id);
      }
    }
  }

  const actorOperatorIds = new Set<number>();
  const actorVehicleIds = new Set<number>();
  if (actor.roleCode === 'TRANSPORT_OPERATOR') {
    for (const op of operatorRows) {
      if (op.ownerUserUid && op.ownerUserUid === actor.uid) {
        actorOperatorIds.add(op.id);
      } else if (actorPhone && normalizePhone(op.phone) === actorPhone) {
        actorOperatorIds.add(op.id);
      }
    }
    for (const v of vehicleRows) {
      if (v.operatorId && actorOperatorIds.has(v.operatorId)) {
        actorVehicleIds.add(v.id);
      }
    }
  }

  return { ownerIds, actorDriverIds, actorOperatorIds, actorVehicleIds };
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function allocateSequentialCode(tx: DbTransaction, kind: 'CARGO' | 'JOURNEY'): Promise<string> {
  const lockId = kind === 'CARGO' ? 88420262 : 88420263;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockId})`);

  const settingKey = kind === 'CARGO' ? 'cargo_movement_seq' : 'journey_code_seq';
  const [existingSetting] = await tx
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, settingKey))
    .limit(1);

  const [{ maxId }] =
    kind === 'CARGO'
      ? await tx.select({ maxId: sql<number>`coalesce(max(${cargoMovements.id}), 0)::int` }).from(cargoMovements)
      : await tx.select({ maxId: sql<number>`coalesce(max(${journeys.id}), 0)::int` }).from(journeys);

  const prevVal = Number((existingSetting?.value as { current?: number } | null)?.current ?? 0);
  const nextVal = Math.max(prevVal + 1, maxId + 10);

  await tx
    .insert(systemSettings)
    .values({
      key: settingKey,
      value: { current: nextVal },
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value: { current: nextVal }, updatedAt: new Date() },
    });

  const prefix = kind === 'CARGO' ? 'ECC' : 'JRN';
  return `${prefix}-${new Date().getFullYear()}-${String(nextVal).padStart(6, '0')}`;
}

// ============================================================
// HEALTH & PUBLIC ENDPOINTS
// ============================================================

// Rate limit every anonymous public endpoint.
apiRouter.use('/public', (req: Request, res: Response, next) => {
  if (!checkRateLimit('public-all', req.ip || 'unknown', 300)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
  }
  next();
});

apiRouter.get('/ready', async (_req: Request, res: Response) => {
  try {
    await db.execute(sql`SELECT 1`);
    res.json({ status: 'ready' });
  } catch (err) {
    console.error('Readiness check failed:', err);
    res.status(503).json({ status: 'database_unavailable' });
  }
});

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'ETHIO CARGO CONTROL', timestamp: new Date().toISOString() });
});

apiRouter.get('/public/maps-config', (_req: Request, res: Response) => {
  const apiKey = (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  const mapId = (process.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID').trim() || 'DEMO_MAP_ID';
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured: Boolean(apiKey),
    apiKey,
    mapId,
    requiredEnvVar: 'VITE_GOOGLE_MAPS_API_KEY',
    optionalEnvVar: 'VITE_GOOGLE_MAPS_MAP_ID',
    requiredApis: ['Maps JavaScript API', 'Places API (New)', 'Routes API'],
  });
});

apiRouter.get('/public/reference', async (_req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const [regList, zoneList, woredaList, stationList, catList, chkList, settingsList, destList, lpdList] = await Promise.all([
      db.select().from(regions).orderBy(regions.nameEn),
      db.select().from(zones).orderBy(zones.nameEn),
      db.select().from(woredas).orderBy(woredas.nameEn),
      db.select().from(loadingStations).orderBy(loadingStations.name),
      db.select().from(cargoCategories).orderBy(cargoCategories.nameEn),
      db.select().from(checkpoints).orderBy(checkpoints.name),
      db.select().from(systemSettings),
      db.select().from(freightDestinations).where(eq(freightDestinations.isPubliclyVisible, true)).orderBy(freightDestinations.nameEn),
      db
        .select()
        .from(loadingPointDetails)
        .where(and(eq(loadingPointDetails.verificationStatus, 'VERIFIED'), eq(loadingPointDetails.isPubliclyVisible, true)))
        .orderBy(loadingPointDetails.name),
    ]);
    const sanitizedLpd = lpdList.map((p) => ({
      id: p.id,
      code: p.code,
      stationId: p.stationId,
      name: p.name,
      localName: p.localName,
      neighborhoodOrTera: p.neighborhoodOrTera,
      city: p.city,
      subCity: p.subCity,
      woredaName: p.woredaName,
      kebele: p.kebele,
      regionId: p.regionId,
      zoneId: p.zoneId,
      woredaId: p.woredaId,
      pointCategory: p.pointCategory,
      address: p.address,
      directionsText: p.directionsText,
      latitude: p.latitude,
      longitude: p.longitude,
      geometryJson: p.geometryJson,
      publicContactPhone: p.publicContactApproved ? p.publicContactPhone : null,
      operatingHoursText: p.operatingHoursText,
      operationalStatus: p.operationalStatus,
      verificationStatus: p.verificationStatus,
      isPubliclyVisible: p.isPubliclyVisible,
      merchantInstructions: p.merchantInstructions,
      lastStatusNote: p.lastStatusNote,
      verifiedAt: p.verifiedAt,
      isDemo: p.isDemo,
    }));
    res.json({
      regions: regList,
      zones: zoneList,
      woredas: woredaList,
      loadingStations: stationList,
      cargoCategories: catList,
      checkpoints: chkList,
      destinations: destList,
      loadingPointDetails: sanitizedLpd,
      settings: Object.fromEntries(settingsList.map((s) => [s.key, s.value])),
    });
  } catch (err) {
    console.error('Reference fetch failed:', err);
    res.status(500).json({ error: 'Unable to load reference data.' });
  }
});

// ============================================================
// PUBLIC REGISTRATION-FREE DESTINATION DISCOVERY & TRUCK MAP
// ============================================================

apiRouter.get('/public/destinations', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('public-discovery', ip, 120)) {
      return res.status(429).json({ error: 'Too many discovery requests. Please wait a minute.' });
    }

    const q = String(req.query.q || '').trim().toLowerCase();
    const [destRows, regRows, assignRows, lpdRows] = await Promise.all([
      db.select().from(freightDestinations).where(eq(freightDestinations.isPubliclyVisible, true)).orderBy(freightDestinations.nameEn),
      db.select().from(regions),
      db.select().from(vehicleDestinationAssignments).where(eq(vehicleDestinationAssignments.isPubliclyVisible, true)),
      db
        .select()
        .from(loadingPointDetails)
        .where(and(eq(loadingPointDetails.verificationStatus, 'VERIFIED'), eq(loadingPointDetails.isPubliclyVisible, true))),
    ]);

    const regById = new Map(regRows.map((r) => [r.id, r]));
    const verifiedStationIds = new Set(lpdRows.map((l) => l.stationId).filter((id): id is number => id != null));

    const filtered = q
      ? destRows.filter(
          (d) =>
            d.nameEn.toLowerCase().includes(q) ||
            d.nameAm.toLowerCase().includes(q) ||
            d.nameOm.toLowerCase().includes(q) ||
            d.slug.toLowerCase().includes(q) ||
            d.corridorName.toLowerCase().includes(q)
        )
      : destRows;

    const results = filtered.map((d) => {
      const destAssignments = assignRows.filter(
        (a) => a.destinationId === d.id && verifiedStationIds.has(a.loadingStationId) && a.truckStatus !== 'DELIVERED'
      );
      const uniqueStations = new Set(destAssignments.map((a) => a.loadingStationId));
      return {
        id: d.id,
        code: d.code,
        slug: d.slug,
        nameEn: d.nameEn,
        nameAm: d.nameAm,
        nameOm: d.nameOm,
        regionId: d.regionId,
        regionName: regById.get(d.regionId)?.nameEn ?? '',
        zoneId: d.zoneId,
        woredaId: d.woredaId,
        corridorName: d.corridorName,
        latitude: d.latitude,
        longitude: d.longitude,
        verificationStatus: d.verificationStatus,
        isPubliclyVisible: d.isPubliclyVisible,
        operationalNotes: d.operationalNotes,
        verifiedAt: d.verifiedAt,
        isDemo: d.isDemo,
        verifiedStationCount: uniqueStations.size,
        activeTruckCount: destAssignments.length,
      };
    });

    res.json({ destinations: results });
  } catch (err) {
    console.error('Public destinations error:', err);
    res.status(500).json({ error: 'Unable to load destinations.' });
  }
});

apiRouter.get('/public/destinations/:slugOrId', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('public-discovery', ip, 120)) {
      return res.status(429).json({ error: 'Too many discovery requests. Please wait a minute.' });
    }

    const rawParam = String(req.params.slugOrId || '').trim().toLowerCase();
    const numericId = /^\d+$/.test(rawParam) ? Number(rawParam) : null;
    const [dest] = await db
      .select()
      .from(freightDestinations)
      .where(
        numericId !== null
          ? eq(freightDestinations.id, numericId)
          : or(eq(freightDestinations.slug, rawParam), ilike(freightDestinations.nameEn, rawParam))
      )
      .limit(1);

    if (!dest || !dest.isPubliclyVisible) {
      return res.status(404).json({ error: `Destination "${rawParam}" was not found.` });
    }

    const [regRow] = await db.select().from(regions).where(eq(regions.id, dest.regionId)).limit(1);

    if (dest.verificationStatus !== 'VERIFIED') {
      return res.json({
        destination: {
          ...dest,
          regionName: regRow?.nameEn ?? '',
        },
        verified: false,
        loadingLocations: [],
        vehicles: [],
        merchantInstruction:
          'This destination is currently AWAITING VERIFICATION. Operational loading locations and truck departures are not yet published.',
      });
    }

    const [assignRows, stnRows, lpdRows, vehRows, jrnRows] = await Promise.all([
      db
        .select()
        .from(vehicleDestinationAssignments)
        .where(and(eq(vehicleDestinationAssignments.destinationId, dest.id), eq(vehicleDestinationAssignments.isPubliclyVisible, true))),
      db.select().from(loadingStations).where(eq(loadingStations.status, 'ACTIVE')),
      db
        .select()
        .from(loadingPointDetails)
        .where(and(eq(loadingPointDetails.verificationStatus, 'VERIFIED'), eq(loadingPointDetails.isPubliclyVisible, true))),
      db.select().from(vehicles),
      db.select().from(journeys),
    ]);

    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const lpdByStationId = new Map(
      lpdRows.filter((l) => l.stationId != null).map((l) => [l.stationId!, l])
    );
    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const jrnById = new Map(jrnRows.map((j) => [j.id, j]));

    // Only include verified, publicly visible stations that either serve this destination via an assignment OR sit in the destination region
    const assignedStationIds = new Set(assignRows.map((a) => a.loadingStationId));
    const relevantStations = stnRows.filter(
      (s) => lpdByStationId.has(s.id) && (assignedStationIds.has(s.id) || s.regionId === dest.regionId)
    );

    const sanitizedVehicles = assignRows
      .filter((a) => {
        const stn = stnById.get(a.loadingStationId);
        const lpd = lpdByStationId.get(a.loadingStationId);
        const veh = vehById.get(a.vehicleId);
        return Boolean(stn && lpd && veh);
      })
      .map((a) => {
        const stn = stnById.get(a.loadingStationId)!;
        const lpd = lpdByStationId.get(a.loadingStationId)!;
        const veh = vehById.get(a.vehicleId)!;
        const jrn = a.journeyId ? jrnById.get(a.journeyId) : undefined;
        return sanitizePublicVehicleAssignment({
          assignmentId: a.id,
          vehicleId: veh.id,
          plateNumber: veh.plateNumber,
          vehicleType: veh.vehicleType,
          manufacturer: veh.manufacturer,
          model: veh.model,
          capacityKg: veh.capacityKg,
          availableCapacityKg: a.availableCapacityKg,
          destinationId: dest.id,
          destinationName: dest.nameEn,
          destinationSlug: dest.slug,
          loadingStationId: stn.id,
          loadingStationCode: stn.code,
          loadingStationName: stn.name,
          loadingPointLocalName: lpd.localName,
          truckStatus: a.truckStatus as any,
          scheduledDepartureAt: a.scheduledDepartureAt,
          confirmedDeparture: a.confirmedDeparture,
          journeyCode: jrn?.journeyCode ?? null,
          journeyStatus: jrn?.status ?? null,
          latestLocationText: jrn?.latestLocationText ?? `${stn.name} (${lpd.localName ?? 'Loading Bay'})`,
          latestLatitude: jrn?.latestLatitude ?? null,
          latestLongitude: jrn?.latestLongitude ?? null,
          latestLocationSource: (jrn?.latestLocationSource as LocationSourceType | undefined) ?? 'LOCATION_UNAVAILABLE',
          latestLocationAt: jrn?.latestLocationAt ?? null,
          stationLatitude: stn.latitude,
          stationLongitude: stn.longitude,
          updatedAt: a.updatedAt,
          isDemo: a.isDemo || veh.isDemo,
        });
      });

    const loadingLocations = relevantStations.map((stn) => {
      const lpd = lpdByStationId.get(stn.id)!;
      const stationTrucks = sanitizedVehicles.filter((v) => v.loadingStationId === stn.id);
      const waitingCount = stationTrucks.filter((v) => v.truckStatus === 'WAITING_FOR_CARGO').length;
      const loadingCount = stationTrucks.filter((v) => v.truckStatus === 'LOADING').length;
      const readyCount = stationTrucks.filter(
        (v) => v.truckStatus === 'READY_FOR_DEPARTURE' || v.truckStatus === 'FULL_CLOSED_FOR_LOADING'
      ).length;
      const departedCount = stationTrucks.filter((v) => v.truckStatus === 'DEPARTED').length;

      const confirmedDepartures = stationTrucks
        .filter((v) => v.confirmedDeparture && v.scheduledDepartureAt && v.truckStatus !== 'DEPARTED' && v.truckStatus !== 'DELIVERED')
        .sort((a, b) => new Date(a.scheduledDepartureAt!).getTime() - new Date(b.scheduledDepartureAt!).getTime());

      return {
        stationId: stn.id,
        stationCode: stn.code,
        stationName: stn.name,
        localName: lpd.localName,
        neighborhoodOrTera: lpd.neighborhoodOrTera,
        city: lpd.city,
        subCity: lpd.subCity,
        woredaName: lpd.woredaName,
        address: lpd.address,
        directionsText: lpd.directionsText,
        latitude: lpd.latitude,
        longitude: lpd.longitude,
        publicContactPhone: lpd.publicContactApproved ? lpd.publicContactPhone : null,
        operatingHoursText: lpd.operatingHoursText,
        operationalStatus: lpd.operationalStatus,
        verificationStatus: lpd.verificationStatus,
        merchantInstructions: lpd.merchantInstructions || 'Take your goods to this verified loading location.',
        counts: {
          waiting: waitingCount,
          loading: loadingCount,
          ready: readyCount,
          departed: departedCount,
          total: stationTrucks.length,
        },
        nextConfirmedDepartureAt: confirmedDepartures[0]?.scheduledDepartureAt ?? null,
      };
    });

    res.json({
      destination: {
        ...dest,
        regionName: regRow?.nameEn ?? '',
      },
      verified: true,
      loadingLocations,
      vehicles: sanitizedVehicles,
      merchantInstruction: 'Take your goods to a verified loading location below and confirm your Cargo Movement ID with the station desk.',
    });
  } catch (err) {
    console.error('Public destination detail error:', err);
    res.status(500).json({ error: 'Unable to load destination freight discovery details.' });
  }
});

apiRouter.get('/public/mercato-map', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('public-discovery', ip, 120)) {
      return res.status(429).json({ error: 'Too many requests.' });
    }

    const [regAA] = await db.select().from(regions).where(eq(regions.code, 'AA')).limit(1);
    const [lpdRows, chkRows, assignRows, stnRows, vehRows, destRows, jrnRows] = await Promise.all([
      db
        .select()
        .from(loadingPointDetails)
        .where(and(eq(loadingPointDetails.verificationStatus, 'VERIFIED'), eq(loadingPointDetails.isPubliclyVisible, true))),
      db.select().from(checkpoints),
      db.select().from(vehicleDestinationAssignments).where(eq(vehicleDestinationAssignments.isPubliclyVisible, true)),
      db.select().from(loadingStations),
      db.select().from(vehicles),
      db.select().from(freightDestinations),
      db.select().from(journeys),
    ]);

    const mercatoPoints = lpdRows
      .filter((p) => {
        const nearMercato = Math.abs(p.latitude - 9.0315) < 0.04 && Math.abs(p.longitude - 38.7385) < 0.04;
        return nearMercato || p.code.includes('MERCATO') || p.code.includes('GOJJAM');
      })
      .map((p) => ({
        id: p.id,
        code: p.code,
        stationId: p.stationId,
        name: p.name,
        localName: p.localName,
        neighborhoodOrTera: p.neighborhoodOrTera,
        pointCategory: p.pointCategory,
        address: p.address,
        directionsText: p.directionsText,
        latitude: p.latitude,
        longitude: p.longitude,
        geometryJson: p.geometryJson,
        publicContactPhone: p.publicContactApproved ? p.publicContactPhone : null,
        operatingHoursText: p.operatingHoursText,
        operationalStatus: p.operationalStatus,
        verificationStatus: p.verificationStatus,
        merchantInstructions: p.merchantInstructions,
      }));

    const mercatoStationIds = new Set(mercatoPoints.map((m) => m.stationId).filter((id): id is number => id != null));
    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const destById = new Map(destRows.map((d) => [d.id, d]));
    const jrnById = new Map(jrnRows.map((j) => [j.id, j]));
    const lpdByStn = new Map(lpdRows.filter((l) => l.stationId != null).map((l) => [l.stationId!, l]));

    const publicVehicles = assignRows
      .filter((a) => mercatoStationIds.has(a.loadingStationId) && vehById.has(a.vehicleId) && destById.has(a.destinationId))
      .map((a) => {
        const stn = stnById.get(a.loadingStationId)!;
        const lpd = lpdByStn.get(a.loadingStationId);
        const veh = vehById.get(a.vehicleId)!;
        const dest = destById.get(a.destinationId)!;
        const jrn = a.journeyId ? jrnById.get(a.journeyId) : undefined;
        return sanitizePublicVehicleAssignment({
          assignmentId: a.id,
          vehicleId: veh.id,
          plateNumber: veh.plateNumber,
          vehicleType: veh.vehicleType,
          manufacturer: veh.manufacturer,
          model: veh.model,
          capacityKg: veh.capacityKg,
          availableCapacityKg: a.availableCapacityKg,
          destinationId: dest.id,
          destinationName: dest.nameEn,
          destinationSlug: dest.slug,
          loadingStationId: stn.id,
          loadingStationCode: stn.code,
          loadingStationName: stn.name,
          loadingPointLocalName: lpd?.localName ?? null,
          truckStatus: a.truckStatus as any,
          scheduledDepartureAt: a.scheduledDepartureAt,
          confirmedDeparture: a.confirmedDeparture,
          journeyCode: jrn?.journeyCode ?? null,
          journeyStatus: jrn?.status ?? null,
          latestLocationText: jrn?.latestLocationText ?? `${stn.name} (Mercato Hub)`,
          latestLatitude: jrn?.latestLatitude ?? null,
          latestLongitude: jrn?.latestLongitude ?? null,
          latestLocationSource: (jrn?.latestLocationSource as LocationSourceType | undefined) ?? 'LOCATION_UNAVAILABLE',
          latestLocationAt: jrn?.latestLocationAt ?? null,
          stationLatitude: stn.latitude,
          stationLongitude: stn.longitude,
          updatedAt: a.updatedAt,
          isDemo: a.isDemo || veh.isDemo,
        });
      });

    const mercatoCheckpoints = chkRows.filter(
      (c) =>
        c.status === 'ACTIVE' &&
        (c.code.includes('MERCATO') || (regAA && c.regionId === regAA.id))
    );

    res.json({
      center: { lat: 9.0315, lng: 38.7385 },
      points: mercatoPoints,
      checkpoints: mercatoCheckpoints,
      vehicles: publicVehicles,
      notice:
        'Only officer-verified Mercato freight points are shown publicly. Unverified reference areas (such as Minalesh Tera) remain hidden from public station listings until field verification.',
    });
  } catch (err) {
    console.error('Public Mercato map error:', err);
    res.status(500).json({ error: 'Unable to load Mercato GIS layer.' });
  }
});

apiRouter.get('/public/stations/:codeOrId/activity', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const raw = String(req.params.codeOrId || '').trim();
    const numericId = /^\d+$/.test(raw) ? Number(raw) : null;

    const [stn] = await db
      .select()
      .from(loadingStations)
      .where(numericId !== null ? eq(loadingStations.id, numericId) : eq(loadingStations.code, raw.toUpperCase()))
      .limit(1);

    if (!stn) {
      return res.status(404).json({ error: 'Loading station not found.' });
    }

    const [lpd] = await db
      .select()
      .from(loadingPointDetails)
      .where(eq(loadingPointDetails.stationId, stn.id))
      .limit(1);

    if (!lpd || lpd.verificationStatus !== 'VERIFIED' || !lpd.isPubliclyVisible) {
      return res.status(404).json({ error: 'Loading station is not publicly verified.' });
    }

    const [assignRows, activityRows] = await Promise.all([
      db
        .select()
        .from(vehicleDestinationAssignments)
        .where(and(eq(vehicleDestinationAssignments.loadingStationId, stn.id), eq(vehicleDestinationAssignments.isPubliclyVisible, true))),
      db
        .select({
          id: loadingActivityEvents.id,
          activityType: loadingActivityEvents.activityType,
          previousStatus: loadingActivityEvents.previousStatus,
          newStatus: loadingActivityEvents.newStatus,
          note: loadingActivityEvents.note,
          createdAt: loadingActivityEvents.createdAt,
        })
        .from(loadingActivityEvents)
        .where(eq(loadingActivityEvents.stationId, stn.id))
        .orderBy(desc(loadingActivityEvents.createdAt))
        .limit(12),
    ]);

    res.json({
      station: {
        id: stn.id,
        code: stn.code,
        name: stn.name,
        localName: lpd.localName,
        operationalStatus: lpd.operationalStatus,
        operatingHoursText: lpd.operatingHoursText,
        publicContactPhone: lpd.publicContactApproved ? lpd.publicContactPhone : null,
        directionsText: lpd.directionsText,
        latitude: lpd.latitude,
        longitude: lpd.longitude,
      },
      counts: {
        waiting: assignRows.filter((a) => a.truckStatus === 'WAITING_FOR_CARGO').length,
        loading: assignRows.filter((a) => a.truckStatus === 'LOADING').length,
        ready: assignRows.filter((a) => a.truckStatus === 'READY_FOR_DEPARTURE' || a.truckStatus === 'FULL_CLOSED_FOR_LOADING').length,
        departed: assignRows.filter((a) => a.truckStatus === 'DEPARTED').length,
      },
      recentActivity: activityRows,
    });
  } catch (err) {
    console.error('Public station activity error:', err);
    res.status(500).json({ error: 'Unable to load station activity.' });
  }
});

apiRouter.get('/public/vehicles/:id/status', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid vehicle ID.' });
    }
    const [veh] = await db.select().from(vehicles).where(eq(vehicles.id, id)).limit(1);
    if (!veh) {
      return res.status(404).json({ error: 'Vehicle not found.' });
    }
    const [assignment] = await db
      .select()
      .from(vehicleDestinationAssignments)
      .where(and(eq(vehicleDestinationAssignments.vehicleId, veh.id), eq(vehicleDestinationAssignments.isPubliclyVisible, true)))
      .orderBy(desc(vehicleDestinationAssignments.updatedAt))
      .limit(1);

    if (!assignment) {
      return res.status(404).json({ error: 'No public destination assignment available for this vehicle.' });
    }

    const [[dest], [stn], [lpd], jrnRows] = await Promise.all([
      db.select().from(freightDestinations).where(eq(freightDestinations.id, assignment.destinationId)).limit(1),
      db.select().from(loadingStations).where(eq(loadingStations.id, assignment.loadingStationId)).limit(1),
      db.select().from(loadingPointDetails).where(eq(loadingPointDetails.stationId, assignment.loadingStationId)).limit(1),
      assignment.journeyId
        ? db.select().from(journeys).where(eq(journeys.id, assignment.journeyId)).limit(1)
        : Promise.resolve([]),
    ]);

    if (!dest || !stn || !lpd || lpd.verificationStatus !== 'VERIFIED' || !lpd.isPubliclyVisible) {
      return res.status(404).json({ error: 'Vehicle station is not publicly verified.' });
    }

    const jrn = jrnRows[0];
    res.json({
      vehicle: sanitizePublicVehicleAssignment({
        assignmentId: assignment.id,
        vehicleId: veh.id,
        plateNumber: veh.plateNumber,
        vehicleType: veh.vehicleType,
        manufacturer: veh.manufacturer,
        model: veh.model,
        capacityKg: veh.capacityKg,
        availableCapacityKg: assignment.availableCapacityKg,
        destinationId: dest.id,
        destinationName: dest.nameEn,
        destinationSlug: dest.slug,
        loadingStationId: stn.id,
        loadingStationCode: stn.code,
        loadingStationName: stn.name,
        loadingPointLocalName: lpd.localName,
        truckStatus: assignment.truckStatus as any,
        scheduledDepartureAt: assignment.scheduledDepartureAt,
        confirmedDeparture: assignment.confirmedDeparture,
        journeyCode: jrn?.journeyCode ?? null,
        journeyStatus: jrn?.status ?? null,
        latestLocationText: jrn?.latestLocationText ?? `${stn.name}`,
        latestLatitude: jrn?.latestLatitude ?? null,
        latestLongitude: jrn?.latestLongitude ?? null,
        latestLocationSource: (jrn?.latestLocationSource as LocationSourceType | undefined) ?? 'LOCATION_UNAVAILABLE',
        latestLocationAt: jrn?.latestLocationAt ?? null,
        stationLatitude: stn.latitude,
        stationLongitude: stn.longitude,
        updatedAt: assignment.updatedAt,
        isDemo: assignment.isDemo || veh.isDemo,
      }),
    });
  } catch (err) {
    console.error('Public vehicle status error:', err);
    res.status(500).json({ error: 'Unable to load public vehicle status.' });
  }
});

apiRouter.get('/public/stats', async (_req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const [cargoSummary] = await db
      .select({
        totalShipments: sql<number>`count(*)::int`,
        demoShipments: sql<number>`count(*) filter (where ${cargoMovements.isDemo} = true)::int`,
        productionShipments: sql<number>`count(*) filter (where ${cargoMovements.isDemo} = false)::int`,
        totalWeightKg: sql<string>`coalesce(sum(${cargoMovements.weightKg}), 0)::text`,
      })
      .from(cargoMovements);

    const [journeySummary] = await db
      .select({
        activeJourneys: sql<number>`count(*) filter (where ${journeys.status} in ('IN_TRANSIT', 'AT_CHECKPOINT', 'LOADING', 'READY_FOR_DEPARTURE'))::int`,
        completedDeliveries: sql<number>`count(*) filter (where ${journeys.status} = 'DELIVERY_COMPLETED')::int`,
      })
      .from(journeys);

    const [stationSummary] = await db
      .select({
        activeStations: sql<number>`count(*) filter (where ${loadingStations.status} = 'ACTIVE')::int`,
      })
      .from(loadingStations);

    res.json({
      totalShipments: cargoSummary?.totalShipments ?? 0,
      demoShipments: cargoSummary?.demoShipments ?? 0,
      productionShipments: cargoSummary?.productionShipments ?? 0,
      totalWeightKg: Number(cargoSummary?.totalWeightKg ?? 0),
      activeJourneys: journeySummary?.activeJourneys ?? 0,
      completedDeliveries: journeySummary?.completedDeliveries ?? 0,
      activeStations: stationSummary?.activeStations ?? 0,
      disclaimer:
        'Includes clearly labeled demonstration records for evaluation. Registered figures reflect platform entries only and do not claim coverage of all freight in Ethiopia.',
    });
  } catch (err) {
    console.error('Public stats failed:', err);
    res.status(500).json({ error: 'Unable to load platform overview metrics.' });
  }
});

apiRouter.get('/public/track/:code', async (req: Request, res: Response) => {
  try {
    await ensureBootstrapData();
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('public-track', ip, 60)) {
      return res.status(429).json({ error: 'Too many tracking requests. Please wait a minute and retry.' });
    }

    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code || code.length < 5 || code.length > 64) {
      return res.status(400).json({ error: 'Enter a valid Cargo Movement ID (e.g. ECC-2026-000001).' });
    }

    const [cargo] = await db
      .select()
      .from(cargoMovements)
      .where(or(eq(cargoMovements.cargoMovementId, code), eq(cargoMovements.qrToken, code)))
      .limit(1);

    if (!cargo) {
      return res.status(404).json({ error: `No registered cargo movement found for reference "${code}".` });
    }

    const [[category], [originReg], [originStn], [destReg], [destWoreda], [vehicle], journeyRows, deliveryRows] =
      await Promise.all([
        db.select().from(cargoCategories).where(eq(cargoCategories.id, cargo.cargoCategoryId)).limit(1),
        db.select().from(regions).where(eq(regions.id, cargo.loadingRegionId)).limit(1),
        db.select().from(loadingStations).where(eq(loadingStations.id, cargo.loadingStationId)).limit(1),
        db.select().from(regions).where(eq(regions.id, cargo.destinationRegionId)).limit(1),
        cargo.destinationWoredaId
          ? db.select().from(woredas).where(eq(woredas.id, cargo.destinationWoredaId)).limit(1)
          : Promise.resolve([]),
        db.select().from(vehicles).where(eq(vehicles.id, cargo.vehicleId)).limit(1),
        cargo.journeyId ? db.select().from(journeys).where(eq(journeys.id, cargo.journeyId)).limit(1) : Promise.resolve([]),
        db
          .select()
          .from(deliveryConfirmations)
          .where(eq(deliveryConfirmations.cargoMovementId, cargo.id))
          .limit(1),
      ]);

    const journey = journeyRows[0];
    const delivery = deliveryRows[0];

    const sanitized = sanitizePublicTrackingView({
      cargoMovementId: cargo.cargoMovementId,
      registrationStatus: cargo.registrationStatus,
      description: cargo.description,
      weightKg: cargo.weightKg,
      measurementUnit: cargo.measurementUnit,
      packageCount: cargo.packageCount,
      categoryName: category?.nameEn ?? 'General Cargo',
      originLabel: originStn ? `${originStn.name} (${originReg?.nameEn ?? ''})` : originReg?.nameEn ?? 'Origin',
      destinationLabel: destWoreda ? `${destWoreda.nameEn}, ${destReg?.nameEn ?? ''}` : destReg?.nameEn ?? 'Destination',
      vehiclePlateNumber: vehicle?.plateNumber ?? 'Pending Assignment',
      journeyCode: journey?.journeyCode ?? null,
      journeyStatus: journey?.status ?? null,
      latestLocationText: journey?.latestLocationText ?? null,
      latestLocationSource: journey?.latestLocationSource ?? 'LOCATION_UNAVAILABLE',
      latestLocationAt: journey?.latestLocationAt ?? null,
      applicableFeeEtb: cargo.applicableFeeEtb,
      paymentStatus: cargo.paymentStatus,
      deliveryConfirmedAt: delivery?.confirmedAt ?? null,
      createdAt: cargo.createdAt,
      isDemo: cargo.isDemo,
    });

    const qrDataUrl = await QRCode.toDataURL(cargo.cargoMovementId, { width: 180, margin: 1 });
    // Shipment numbers are sequential and guessable: only the secret QR code reveals details.
    res.json({ tracking: limitPublicTracking(sanitized, code, cargo.qrToken), qrDataUrl });
  } catch (err) {
    console.error('Public tracking error:', err);
    res.status(500).json({ error: 'Unable to retrieve tracking details right now.' });
  }
});

apiRouter.get('/qr', async (req: Request, res: Response) => {
  try {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('public-qr', ip, 120)) {
      return res.status(429).json({ error: 'Rate limit exceeded for QR generation. Please retry shortly.' });
    }
    const value = String(req.query.value || '').trim();
    if (!value || value.length > 200) {
      return res.status(400).json({ error: 'Invalid QR value.' });
    }
    const dataUrl = await QRCode.toDataURL(value, { width: 220, margin: 1 });
    res.json({ dataUrl });
  } catch (err) {
    console.error('QR generation failed:', err);
    res.status(500).json({ error: 'Failed to generate QR code.' });
  }
});

// ============================================================
// AUTHENTICATED ACTOR PROFILE & ONE-TIME ADMIN BOOTSTRAP
// ============================================================

apiRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ user: req.actor });
});

apiRouter.get('/admin/bootstrap-status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.roleCode, 'FEDERAL_SUPER_ADMIN'));

    const envEmail = (process.env.ECC_BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
    const envSecretSet = Boolean((process.env.ECC_BOOTSTRAP_ADMIN_SECRET || '').trim());

    res.json({
      bootstrapRequired: count === 0,
      secretRequired: envSecretSet,
      emailRestricted: Boolean(envEmail),
      actorEmailAllowed: !envEmail || actor.email.toLowerCase() === envEmail,
    });
  } catch (err) {
    console.error('Bootstrap status check failed:', err);
    res.status(500).json({ error: 'Unable to determine administrator bootstrap status.' });
  }
});

apiRouter.post('/admin/bootstrap', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const body = req.body ?? {};
    const bootstrapSecret = String(body.bootstrapSecret || '').trim();
    const setupPasscode = String(body.setupPasscode || '').trim();
    const institutionName = String(body.institutionName || '').trim() || 'National Freight Administration';

    const envSecret = (process.env.ECC_BOOTSTRAP_ADMIN_SECRET || '').trim();
    const envEmail = (process.env.ECC_BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();

    if (!bootstrapConfigured()) {
      return res.status(503).json({
        error: 'Administrator setup is locked. Set ECC_BOOTSTRAP_ADMIN_EMAIL or ECC_BOOTSTRAP_ADMIN_SECRET on the server.',
      });
    }

    if (envEmail && actor.email.toLowerCase() !== envEmail) {
      return res.status(403).json({
        error: 'Forbidden: your authenticated email is not authorized for initial Federal Administrator bootstrap.',
      });
    }

    if (envSecret) {
      if (!bootstrapSecret || !isTimingSafeMatch(bootstrapSecret, envSecret)) {
        return res.status(403).json({ error: 'Forbidden: invalid administrator bootstrap authorization secret.' });
      }
    } else if (!envEmail) {
      if (setupPasscode.length < 10) {
        return res.status(400).json({
          error: 'Provide an initial administrator claim passcode (at least 10 characters) to lock bootstrap setup.',
        });
      }
    }

    const updatedUser = await db.transaction(async (tx) => {
      // Serialize concurrent bootstrap attempts using PostgreSQL transaction advisory lock
      await tx.execute(sql`SELECT pg_advisory_xact_lock(88420261)`);

      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.roleCode, 'FEDERAL_SUPER_ADMIN'));

      if (count > 0) {
        return null;
      }

      if (!envSecret && setupPasscode) {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(setupPasscode, salt, 64).toString('hex');
        await tx
          .insert(systemSettings)
          .values({
            key: 'admin_bootstrap',
            value: {
              claimed: true,
              claimedByUid: actor.uid,
              claimedByEmail: actor.email,
              institutionName,
              verificationHash: `${salt}:${hash}`,
              claimedAt: new Date().toISOString(),
            },
            updatedByUid: actor.uid,
          })
          .onConflictDoUpdate({
            target: systemSettings.key,
            set: {
              value: {
                claimed: true,
                claimedByUid: actor.uid,
                claimedByEmail: actor.email,
                institutionName,
                verificationHash: `${salt}:${hash}`,
                claimedAt: new Date().toISOString(),
              },
              updatedByUid: actor.uid,
              updatedAt: new Date(),
            },
          });
      }

      const [elevated] = await tx
        .update(users)
        .set({
          roleCode: 'FEDERAL_SUPER_ADMIN',
          institutionName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, actor.id))
        .returning();

      return elevated;
    });

    if (!updatedUser) {
      return res.status(409).json({
        error: 'Federal Super Administrator has already been provisioned. Bootstrap is permanently locked.',
      });
    }

    await recordAuditEvent({
      actor: { uid: actor.uid, email: actor.email, roleCode: 'FEDERAL_SUPER_ADMIN' },
      action: 'FEDERAL_SUPER_ADMIN_BOOTSTRAPPED',
      entityType: 'USER',
      entityId: actor.email,
      previousValue: { roleCode: actor.roleCode },
      newValue: { roleCode: 'FEDERAL_SUPER_ADMIN', institutionName },
      reason: 'Explicit one-time initial Federal Super Administrator provisioning',
    });

    res.json({
      ok: true,
      message: 'Federal Super Administrator provisioned and one-time bootstrap locked.',
    });
  } catch (err) {
    console.error('Admin bootstrap error:', err);
    res.status(500).json({ error: 'Unable to complete administrator bootstrap.' });
  }
});

// ============================================================
// DASHBOARD & NATIONAL INTELLIGENCE (REAL DB AGGREGATIONS)
// ============================================================

apiRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const regionFilter = req.query.regionId ? Number(req.query.regionId) : null;
    const categoryFilter = req.query.categoryId ? Number(req.query.categoryId) : null;
    const stationFilter = req.query.stationId ? Number(req.query.stationId) : null;
    const journeyStatusFilter = req.query.journeyStatus ? String(req.query.journeyStatus) : null;
    const dateRange = String(req.query.dateRange || 'ALL');
    const fromParam = req.query.from ? new Date(String(req.query.from)) : null;
    const toParam = req.query.to ? new Date(String(req.query.to)) : null;

    if (regionFilter && !canAccessRegion(actor, regionFilter)) {
      return res.status(403).json({ error: 'Forbidden: you cannot access metrics for an unauthorized region.' });
    }

    const emptyDashboardResponse = (emptyBecauseUnassigned = false) => ({
      emptyBecauseUnassigned,
      metrics: {
        totalMovements: 0,
        movementsToday: 0,
        totalWeightKg: 0,
        activeJourneys: 0,
        completedDeliveries: 0,
        pendingRegistrations: 0,
        paymentsRecorded: 0,
        verifiedRevenueEtb: 0,
        demoMovements: 0,
        productionMovements: 0,
      },
      byRegion: [],
      byCategory: [],
      byStation: [],
      corridors: [],
      recentMovements: [],
    });

    const conditions = [];
    if (REGIONAL_ROLES.has(actor.roleCode)) {
      if (!actor.assignedRegionId) return res.json(emptyDashboardResponse(true));
      conditions.push(eq(cargoMovements.loadingRegionId, actor.assignedRegionId));
    } else if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER') {
      if (!actor.assignedZoneId) return res.json(emptyDashboardResponse(true));
      conditions.push(
        or(eq(cargoMovements.loadingZoneId, actor.assignedZoneId), eq(cargoMovements.destinationZoneId, actor.assignedZoneId))
      );
    } else if (actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
      if (!actor.assignedWoredaId) return res.json(emptyDashboardResponse(true));
      conditions.push(
        or(
          eq(cargoMovements.loadingWoredaId, actor.assignedWoredaId),
          eq(cargoMovements.destinationWoredaId, actor.assignedWoredaId)
        )
      );
    } else if (STATION_ROLES.has(actor.roleCode)) {
      if (!actor.assignedStationId) return res.json(emptyDashboardResponse(true));
      conditions.push(eq(cargoMovements.loadingStationId, actor.assignedStationId));
    } else if (actor.roleCode === 'CARGO_OWNER') {
      const { ownerIds } = await resolveExternalActorLinks(actor);
      if (ownerIds.size === 0) return res.json(emptyDashboardResponse(false));
      conditions.push(inArray(cargoMovements.cargoOwnerId, Array.from(ownerIds)));
    } else if (actor.roleCode === 'DRIVER') {
      const { actorDriverIds } = await resolveExternalActorLinks(actor);
      if (actorDriverIds.size === 0) return res.json(emptyDashboardResponse(false));
      conditions.push(inArray(cargoMovements.driverId, Array.from(actorDriverIds)));
    } else if (actor.roleCode === 'TRANSPORT_OPERATOR') {
      const { actorVehicleIds } = await resolveExternalActorLinks(actor);
      if (actorVehicleIds.size === 0) return res.json(emptyDashboardResponse(false));
      conditions.push(inArray(cargoMovements.vehicleId, Array.from(actorVehicleIds)));
    } else if (!FEDERAL_ROLES.has(actor.roleCode)) {
      return res.status(403).json({ error: 'Forbidden: unrecognized role scope.' });
    }

    if (regionFilter) conditions.push(eq(cargoMovements.loadingRegionId, regionFilter));
    if (categoryFilter) conditions.push(eq(cargoMovements.cargoCategoryId, categoryFilter));
    if (stationFilter) conditions.push(eq(cargoMovements.loadingStationId, stationFilter));

    const now = new Date();
    if (dateRange === 'TODAY') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      conditions.push(gte(cargoMovements.createdAt, start));
    } else if (dateRange === 'YESTERDAY') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      conditions.push(gte(cargoMovements.createdAt, start), lte(cargoMovements.createdAt, end));
    } else if (dateRange === 'LAST_7_DAYS') {
      conditions.push(gte(cargoMovements.createdAt, new Date(now.getTime() - 7 * 86400_000)));
    } else if (dateRange === 'THIS_MONTH') {
      conditions.push(gte(cargoMovements.createdAt, new Date(now.getFullYear(), now.getMonth(), 1)));
    } else if (dateRange === 'THIS_QUARTER') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      conditions.push(gte(cargoMovements.createdAt, new Date(now.getFullYear(), qMonth, 1)));
    } else if (dateRange === 'THIS_YEAR') {
      conditions.push(gte(cargoMovements.createdAt, new Date(now.getFullYear(), 0, 1)));
    } else if (dateRange === 'CUSTOM' && fromParam && toParam && !isNaN(fromParam.getTime()) && !isNaN(toParam.getTime())) {
      conditions.push(gte(cargoMovements.createdAt, fromParam), lte(cargoMovements.createdAt, toParam));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [allCargos, allJourneys, allRegions, allCategories, allStations, allPayments] = await Promise.all([
      db.select().from(cargoMovements).where(whereClause).orderBy(desc(cargoMovements.createdAt)),
      db.select().from(journeys).orderBy(desc(journeys.createdAt)),
      db.select().from(regions),
      db.select().from(cargoCategories),
      db.select().from(loadingStations),
      db.select().from(payments),
    ]);

    const filteredCargos = journeyStatusFilter
      ? allCargos.filter((c) => {
          const j = allJourneys.find((jr) => jr.id === c.journeyId);
          return j?.status === journeyStatusFilter;
        })
      : allCargos;

    const cargoIds = new Set(filteredCargos.map((c) => c.id));
    const relevantPayments = allPayments.filter((p) => cargoIds.has(p.cargoMovementId));
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const totalWeightKg = filteredCargos.reduce((acc, c) => acc + Number(c.weightKg), 0);
    const movementsToday = filteredCargos.filter((c) => new Date(c.createdAt) >= todayStart).length;
    const pendingRegistrations = filteredCargos.filter((c) => c.registrationStatus === 'DRAFT').length;
    const verifiedRevenueEtb = relevantPayments
      .filter((p) => p.status === 'VERIFIED')
      .reduce((acc, p) => acc + Number(p.amountEtb), 0);

    const relevantJourneyIds = new Set(filteredCargos.map((c) => c.journeyId).filter(Boolean));
    const visibleJourneys = FEDERAL_ROLES.has(actor.roleCode)
      ? allJourneys.filter(
          (j) => (!regionFilter || j.originRegionId === regionFilter) && (!journeyStatusFilter || j.status === journeyStatusFilter)
        )
      : allJourneys.filter((j) => relevantJourneyIds.has(j.id));

    const activeJourneys = visibleJourneys.filter((j) =>
      ['REGISTERED', 'LOADING', 'READY_FOR_DEPARTURE', 'IN_TRANSIT', 'AT_CHECKPOINT', 'DELAYED'].includes(j.status)
    ).length;
    const completedDeliveries = visibleJourneys.filter((j) => j.status === 'DELIVERY_COMPLETED').length;

    const byRegion = allRegions.map((reg) => {
      const items = filteredCargos.filter((c) => c.loadingRegionId === reg.id);
      return {
        regionId: reg.id,
        code: reg.code,
        nameEn: reg.nameEn,
        latitude: reg.latitude,
        longitude: reg.longitude,
        shipmentCount: items.length,
        weightKg: items.reduce((s, x) => s + Number(x.weightKg), 0),
        demoCount: items.filter((x) => x.isDemo).length,
      };
    });

    const byCategory = allCategories.map((cat) => {
      const items = filteredCargos.filter((c) => c.cargoCategoryId === cat.id);
      return {
        categoryId: cat.id,
        code: cat.code,
        nameEn: cat.nameEn,
        shipmentCount: items.length,
        weightKg: items.reduce((s, x) => s + Number(x.weightKg), 0),
      };
    });

    const byStation = allStations.map((stn) => {
      const items = filteredCargos.filter((c) => c.loadingStationId === stn.id);
      return {
        stationId: stn.id,
        code: stn.code,
        name: stn.name,
        regionId: stn.regionId,
        shipmentCount: items.length,
        weightKg: items.reduce((s, x) => s + Number(x.weightKg), 0),
      };
    });

    const corridorMap = new Map<string, { origin: string; destination: string; shipments: number; weightKg: number }>();
    for (const c of filteredCargos) {
      const o = allRegions.find((r) => r.id === c.loadingRegionId)?.nameEn ?? 'Unknown';
      const d = allRegions.find((r) => r.id === c.destinationRegionId)?.nameEn ?? 'Unknown';
      const key = `${o} → ${d}`;
      const prev = corridorMap.get(key) ?? { origin: o, destination: d, shipments: 0, weightKg: 0 };
      prev.shipments += 1;
      prev.weightKg += Number(c.weightKg);
      corridorMap.set(key, prev);
    }

    res.json({
      metrics: {
        totalMovements: filteredCargos.length,
        movementsToday,
        totalWeightKg,
        activeJourneys,
        completedDeliveries,
        pendingRegistrations,
        paymentsRecorded: relevantPayments.length,
        verifiedRevenueEtb,
        demoMovements: filteredCargos.filter((c) => c.isDemo).length,
        productionMovements: filteredCargos.filter((c) => !c.isDemo).length,
      },
      byRegion,
      byCategory,
      byStation,
      corridors: Array.from(corridorMap.values()),
      recentMovements: filteredCargos.slice(0, 12),
    });
  } catch (err) {
    console.error('Dashboard aggregation error:', err);
    res.status(500).json({ error: 'Unable to calculate dashboard statistics.' });
  }
});

apiRouter.get('/search', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const rawQ = String(req.query.q || '').trim();
    const q = rawQ.toLowerCase();
    if (!q) {
      return res.json({
        query: rawQ,
        cargos: [],
        journeys: [],
        vehicles: [],
        loadingStations: [],
        checkpoints: [],
      });
    }

    const [
      { ownerIds, actorDriverIds, actorVehicleIds },
      cargoRows,
      ownerRows,
      regRows,
      stnRows,
      chkRows,
      vehRows,
      jrnRows,
    ] = await Promise.all([
      resolveExternalActorLinks(actor),
      db.select().from(cargoMovements).orderBy(desc(cargoMovements.createdAt)),
      db.select().from(cargoOwners),
      db.select().from(regions),
      db.select().from(loadingStations),
      db.select().from(checkpoints),
      db.select().from(vehicles),
      db.select().from(journeys).orderBy(desc(journeys.createdAt)),
    ]);

    const ownerById = new Map(ownerRows.map((o) => [o.id, o]));
    const regById = new Map(regRows.map((r) => [r.id, r]));
    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const stationZoneById = new Map(stnRows.map((s) => [s.id, s.zoneId]));
    const stationWoredaById = new Map(stnRows.map((s) => [s.id, s.woredaId]));
    const ownerCargoIds = new Set(cargoRows.filter((c) => ownerIds.has(c.cargoOwnerId)).map((c) => c.id));

    const matchingCargos = cargoRows
      .filter((c) =>
        canAccessCargo(actor, c, {
          ownerUserUid: ownerById.get(c.cargoOwnerId)?.ownerUserUid,
          actorDriverIds,
          actorVehicleIds,
        })
      )
      .filter((c) => {
        const ownerName = ownerById.get(c.cargoOwnerId)?.fullNameOrBusiness ?? '';
        const plate = vehById.get(c.vehicleId)?.plateNumber ?? '';
        return (
          c.cargoMovementId.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          ownerName.toLowerCase().includes(q) ||
          plate.toLowerCase().includes(q)
        );
      })
      .slice(0, 6)
      .map((c) => ({
        id: c.id,
        cargoMovementId: c.cargoMovementId,
        ownerName:
          actor.roleCode === 'DRIVER' || actor.roleCode === 'TRANSPORT_OPERATOR'
            ? 'Merchant (Protected)'
            : (ownerById.get(c.cargoOwnerId)?.fullNameOrBusiness ?? 'Unknown'),
        description: c.description,
        registrationStatus: c.registrationStatus,
        paymentStatus: c.paymentStatus,
        loadingRegionName: regById.get(c.loadingRegionId)?.nameEn ?? '',
        destinationRegionName: regById.get(c.destinationRegionId)?.nameEn ?? '',
        vehiclePlateNumber: vehById.get(c.vehicleId)?.plateNumber ?? '',
      }));

    const matchingJourneys = jrnRows
      .filter((j) =>
        canAccessJourney(actor, j, {
          stationZoneById,
          stationWoredaById,
          journeyCargos: cargoRows.filter((c) => c.journeyId === j.id),
          ownerCargoIds,
          actorDriverIds,
          actorVehicleIds,
        })
      )
      .filter((j) => {
        const plate = vehById.get(j.vehicleId)?.plateNumber ?? '';
        const orig = regById.get(j.originRegionId)?.nameEn ?? '';
        const dest = regById.get(j.destinationRegionId)?.nameEn ?? '';
        return (
          j.journeyCode.toLowerCase().includes(q) ||
          plate.toLowerCase().includes(q) ||
          (j.latestLocationText ?? '').toLowerCase().includes(q) ||
          orig.toLowerCase().includes(q) ||
          dest.toLowerCase().includes(q)
        );
      })
      .slice(0, 6)
      .map((j) => ({
        id: j.id,
        journeyCode: j.journeyCode,
        status: j.status,
        vehiclePlateNumber: vehById.get(j.vehicleId)?.plateNumber ?? '',
        originRegionName: regById.get(j.originRegionId)?.nameEn ?? '',
        destinationRegionName: regById.get(j.destinationRegionId)?.nameEn ?? '',
        latestLocationText: j.latestLocationText,
        latestLocationSource: j.latestLocationSource,
      }));

    const matchingVehicles =
      actor.roleCode === 'CARGO_OWNER'
        ? []
        : vehRows
            .filter((v) => {
              if (actor.roleCode === 'DRIVER') {
                return jrnRows.some((j) => j.vehicleId === v.id && actorDriverIds.has(j.driverId));
              }
              if (actor.roleCode === 'TRANSPORT_OPERATOR') {
                return actorVehicleIds.has(v.id);
              }
              return true;
            })
            .filter(
              (v) =>
                v.plateNumber.toLowerCase().includes(q) ||
                v.vehicleType.toLowerCase().includes(q) ||
                v.registeredOwnerName.toLowerCase().includes(q)
            )
            .slice(0, 6)
            .map((v) => ({
              id: v.id,
              plateNumber: v.plateNumber,
              vehicleType: v.vehicleType,
              manufacturer: v.manufacturer,
              registeredOwnerName: v.registeredOwnerName,
              monitoringStatus: v.monitoringStatus,
            }));

    const matchingStations = stnRows
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        address: s.address,
        regionId: s.regionId,
        latitude: s.latitude,
        longitude: s.longitude,
      }));

    const matchingCheckpoints = chkRows
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          c.corridorName.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        corridorName: c.corridorName,
        regionId: c.regionId,
        latitude: c.latitude,
        longitude: c.longitude,
      }));

    res.json({
      query: rawQ,
      cargos: matchingCargos,
      journeys: matchingJourneys,
      vehicles: matchingVehicles,
      loadingStations: matchingStations,
      checkpoints: matchingCheckpoints,
    });
  } catch (err) {
    console.error('Global search error:', err);
    res.status(500).json({ error: 'Unable to execute global search.' });
  }
});

// ============================================================
// CARGO MANAGEMENT (REGISTRATION, MULTI-SHIPMENT, VERIFICATION)
// ============================================================

apiRouter.get('/cargo', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const search = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || '').trim();
    const regionFilter = req.query.regionId ? Number(req.query.regionId) : null;

    if (regionFilter && !canAccessRegion(actor, regionFilter)) {
      return res.status(403).json({ error: 'Forbidden: region access denied.' });
    }

    const [{ actorDriverIds, actorVehicleIds }, rows, ownerRows, catRows, regRows, stnRows, vehRows, drvRows, jrnRows] =
      await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(cargoMovements).orderBy(desc(cargoMovements.createdAt)),
        db.select().from(cargoOwners),
        db.select().from(cargoCategories),
        db.select().from(regions),
        db.select().from(loadingStations),
        db.select().from(vehicles),
        db.select().from(drivers),
        db.select().from(journeys),
      ]);

    const ownerById = new Map(ownerRows.map((o) => [o.id, o]));
    const catById = new Map(catRows.map((c) => [c.id, c]));
    const regById = new Map(regRows.map((r) => [r.id, r]));
    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const drvById = new Map(drvRows.map((d) => [d.id, d]));
    const jrnById = new Map(jrnRows.map((j) => [j.id, j]));

    const scoped = rows.filter((c) =>
      canAccessCargo(actor, c, {
        ownerUserUid: ownerById.get(c.cargoOwnerId)?.ownerUserUid,
        actorDriverIds,
        actorVehicleIds,
      })
    );

    const hideMerchantContact = actor.roleCode === 'DRIVER' || actor.roleCode === 'TRANSPORT_OPERATOR';

    const enriched = scoped
      .filter((c) => (!statusFilter ? true : c.registrationStatus === statusFilter))
      .filter((c) => (!regionFilter ? true : c.loadingRegionId === regionFilter))
      .map((c) => {
        const owner = ownerById.get(c.cargoOwnerId);
        const cat = catById.get(c.cargoCategoryId);
        const loadingReg = regById.get(c.loadingRegionId);
        const destReg = regById.get(c.destinationRegionId);
        const stn = stnById.get(c.loadingStationId);
        const veh = vehById.get(c.vehicleId);
        const drv = drvById.get(c.driverId);
        const jrn = c.journeyId ? jrnById.get(c.journeyId) : null;
        return {
          ...c,
          ownerName: owner?.fullNameOrBusiness ?? 'Unknown',
          ownerPhone: hideMerchantContact ? 'Restricted' : (owner?.phone ?? ''),
          categoryName: cat?.nameEn ?? 'General',
          loadingRegionName: loadingReg?.nameEn ?? '',
          destinationRegionName: destReg?.nameEn ?? '',
          loadingStationName: stn?.name ?? '',
          vehiclePlateNumber: veh?.plateNumber ?? '',
          vehicleType: veh?.vehicleType ?? '',
          driverName: drv?.fullName ?? '',
          journeyCode: jrn?.journeyCode ?? null,
          journeyStatus: jrn?.status ?? null,
        };
      })
      .filter((item) =>
        !search
          ? true
          : item.cargoMovementId.toLowerCase().includes(search) ||
            item.ownerName.toLowerCase().includes(search) ||
            item.vehiclePlateNumber.toLowerCase().includes(search) ||
            item.description.toLowerCase().includes(search)
      );

    res.json({ cargos: enriched });
  } catch (err) {
    console.error('Fetch cargo error:', err);
    res.status(500).json({ error: 'Unable to fetch cargo movements.' });
  }
});

apiRouter.post(
  '/cargo',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  requirePermissions('CREATE'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};

      const ownerName = String(body.ownerName || '').trim();
      const ownerPhone = String(body.ownerPhone || '').trim();
      const ownerBusinessId = body.ownerBusinessId ? String(body.ownerBusinessId).trim() : null;
      const ownerUserUid = body.ownerUserUid ? String(body.ownerUserUid).trim() : null;
      const cargoCategoryId = Number(body.cargoCategoryId);
      const description = String(body.description || '').trim();
      const rawWeight = Number(body.weight);
      const measurementUnit = String(body.measurementUnit || 'KG').toUpperCase() as MeasurementUnit;
      const packageCount = Number(body.packageCount || 1);
      const declaredValueEtb = body.declaredValueEtb ? Number(body.declaredValueEtb) : null;
      const loadingRegionId = Number(body.loadingRegionId);
      const loadingZoneId = Number(body.loadingZoneId);
      const loadingWoredaId = Number(body.loadingWoredaId);
      const loadingStationId = Number(body.loadingStationId);
      const destinationRegionId = Number(body.destinationRegionId);
      const destinationZoneId = body.destinationZoneId ? Number(body.destinationZoneId) : null;
      const destinationWoredaId = body.destinationWoredaId ? Number(body.destinationWoredaId) : null;
      const vehicleId = Number(body.vehicleId);
      const driverId = Number(body.driverId);
      const existingJourneyId = body.journeyId ? Number(body.journeyId) : null;
      const registrationStatus = body.saveAsDraft ? 'DRAFT' : 'VERIFIED';
      const isDemo = Boolean(body.isDemo);
      const allowDuplicateOverride = Boolean(body.allowDuplicateOverride);

      if (!ownerName || !ownerPhone || !description) {
        return res.status(400).json({ error: 'Cargo owner name, phone number, and cargo description are required.' });
      }
      if (!validateEthiopianPhone(ownerPhone)) {
        return res.status(400).json({ error: 'Invalid Ethiopian phone number format. Use +2519XXXXXXXX or 09XXXXXXXX.' });
      }
      if (!Number.isFinite(rawWeight) || rawWeight <= 0 || !Number.isInteger(packageCount) || packageCount < 1) {
        return res.status(400).json({ error: 'Registered cargo weight (>0) and positive integer package count are required.' });
      }
      if (!['KG', 'QUINTAL', 'TONNE', 'PACKAGE', 'SHIPMENT'].includes(measurementUnit)) {
        return res.status(400).json({ error: 'Unsupported measurement unit.' });
      }

      if (!canAccessRegion(actor, loadingRegionId) && actor.roleCode !== 'FEDERAL_SUPER_ADMIN') {
        return res.status(403).json({ error: 'Forbidden: cannot register cargo outside your assigned jurisdiction.' });
      }
      if (STATION_ROLES.has(actor.roleCode)) {
        if (!actor.assignedStationId || loadingStationId !== actor.assignedStationId) {
          return res.status(403).json({ error: 'Forbidden: station officers may only register cargo at their assigned loading station.' });
        }
      }

      const [[station], [vehicle], [driver], [category]] = await Promise.all([
        db.select().from(loadingStations).where(eq(loadingStations.id, loadingStationId)).limit(1),
        db.select().from(vehicles).where(eq(vehicles.id, vehicleId)).limit(1),
        db.select().from(drivers).where(eq(drivers.id, driverId)).limit(1),
        db.select().from(cargoCategories).where(eq(cargoCategories.id, cargoCategoryId)).limit(1),
      ]);

      if (!station || station.status !== 'ACTIVE') {
        return res.status(400).json({ error: 'Selected loading station does not exist or is inactive.' });
      }
      if (station.regionId !== loadingRegionId || station.zoneId !== loadingZoneId || station.woredaId !== loadingWoredaId) {
        return res.status(400).json({ error: 'Loading station does not match the specified region, zone, and woreda.' });
      }
      if (!vehicle || !driver || !category) {
        return res.status(400).json({ error: 'Valid cargo category, vehicle, and driver are required.' });
      }

      const weightKg = normalizeWeightToKg(rawWeight, measurementUnit);
      const vehicleCapacityKg = Number(vehicle.capacityKg);

      if (existingJourneyId) {
        const [targetJourney] = await db.select().from(journeys).where(eq(journeys.id, existingJourneyId)).limit(1);
        if (!targetJourney) {
          return res.status(404).json({ error: 'Target journey not found.' });
        }
        if (targetJourney.originRegionId !== loadingRegionId || targetJourney.vehicleId !== vehicleId) {
          return res.status(400).json({ error: 'Existing journey must match the loading region and selected vehicle.' });
        }
        if (!['REGISTERED', 'LOADING', 'READY_FOR_DEPARTURE'].includes(targetJourney.status)) {
          return res.status(400).json({ error: `Cannot consolidate new cargo onto journey in status ${targetJourney.status}.` });
        }
        const existingLoaded = await db
          .select({ weightKg: cargoMovements.weightKg })
          .from(cargoMovements)
          .where(and(eq(cargoMovements.journeyId, existingJourneyId), ne(cargoMovements.registrationStatus, 'CANCELLED')));
        const currentWeight = existingLoaded.reduce((sum, r) => sum + Number(r.weightKg), 0);
        if (currentWeight + weightKg > vehicleCapacityKg) {
          return res.status(400).json({
            error: `Vehicle capacity exceeded: existing ${currentWeight.toLocaleString()} kg + ${weightKg.toLocaleString()} kg exceeds ${vehicleCapacityKg.toLocaleString()} kg limit.`,
          });
        }
      } else if (weightKg > vehicleCapacityKg) {
        return res.status(400).json({
          error: `Vehicle capacity exceeded: cargo weight ${weightKg.toLocaleString()} kg exceeds ${vehicleCapacityKg.toLocaleString()} kg vehicle capacity.`,
        });
      }

      const duplicateSig = buildDuplicateSignature({
        ownerPhone,
        loadingStationId,
        destinationRegionId,
        vehicleId,
        weightKg,
        description,
      });

      if (!allowDuplicateOverride) {
        const twoHoursAgo = new Date(Date.now() - 120 * 60_000);
        const dupes = await db
          .select({ cargoMovementId: cargoMovements.cargoMovementId })
          .from(cargoMovements)
          .where(and(eq(cargoMovements.duplicateSignature, duplicateSig), gte(cargoMovements.createdAt, twoHoursAgo)))
          .limit(1);
        if (dupes.length > 0) {
          return res.status(409).json({
            error: `Potential duplicate cargo registration detected (matches ${dupes[0].cargoMovementId}). Confirm override if this is a separate consignment.`,
            duplicateCode: dupes[0].cargoMovementId,
          });
        }
      }

      const allSchedules = await db.select().from(feeSchedules);
      const feeCalc = calculateAuthorizedFee({
        weightKg,
        packageCount,
        cargoCategoryId,
        loadingRegionId,
        schedules: allSchedules,
      });

      const created = await db.transaction(async (tx) => {
        const [owner] = await tx
          .insert(cargoOwners)
          .values({
            fullNameOrBusiness: ownerName,
            phone: ownerPhone,
            businessIdNumber: ownerBusinessId,
            ownerUserUid,
            isDemo,
          })
          .returning();

        let journeyId = existingJourneyId;
        if (!journeyId) {
          const journeyCode = await allocateSequentialCode(tx, 'JOURNEY');
          const [newJourney] = await tx
            .insert(journeys)
            .values({
              journeyCode,
              vehicleId,
              driverId,
              originRegionId: loadingRegionId,
              originStationId: loadingStationId,
              destinationRegionId,
              destinationWoredaId,
              status: 'LOADING',
              latestLocationText: `${station.name} (Registered at loading station)`,
              latestLocationSource: 'MANUAL_CHECKPOINT',
              latestLocationAt: new Date(),
              isDemo,
              createdByUid: actor.uid,
            })
            .returning();
          journeyId = newJourney.id;
          await tx.insert(journeyStatusHistory).values({
            journeyId: newJourney.id,
            previousStatus: null,
            newStatus: 'LOADING',
            note: 'Journey created during cargo registration',
            actorUid: actor.uid,
          });
        }

        const cargoMovementId = await allocateSequentialCode(tx, 'CARGO');
        const qrToken = `QR-${cargoMovementId}-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;

        const [movement] = await tx
          .insert(cargoMovements)
          .values({
            cargoMovementId,
            cargoOwnerId: owner.id,
            cargoCategoryId,
            description,
            quantity: rawWeight.toFixed(2),
            weightKg: weightKg.toFixed(2),
            measurementUnit,
            packageCount,
            declaredValueEtb: declaredValueEtb ? declaredValueEtb.toFixed(2) : null,
            loadingRegionId,
            loadingZoneId,
            loadingWoredaId,
            loadingStationId,
            destinationRegionId,
            destinationZoneId,
            destinationWoredaId,
            vehicleId,
            driverId,
            journeyId,
            registrationStatus,
            applicableFeeEtb: feeCalc.applicableFeeEtb.toFixed(2),
            feeScheduleId: feeCalc.feeScheduleId,
            feeCalculationBreakdown: {
              ...feeCalc,
            },
            paymentStatus: feeCalc.noFeeApplicable ? 'ZERO_FEE' : 'PENDING',
            qrToken,
            duplicateSignature: duplicateSig,
            isDemo,
            registeredByUid: actor.uid,
            verifiedByUid: registrationStatus === 'VERIFIED' ? actor.uid : null,
          })
          .returning();

        return movement;
      });

      await recordAuditEvent({
        actor,
        action: 'CARGO_REGISTERED',
        entityType: 'CARGO_MOVEMENT',
        entityId: created.cargoMovementId,
        newValue: {
          weightKg: created.weightKg,
          applicableFeeEtb: created.applicableFeeEtb,
          journeyId: created.journeyId,
          isDemo: created.isDemo,
        },
        reason: 'Cargo movement registered at loading station',
      });

      await createNotification({
        targetRole: 'LOADING_STATION_ADMIN',
        regionId: loadingRegionId,
        title: `Cargo Registered: ${created.cargoMovementId}`,
        message: `${ownerName} · ${weightKg.toLocaleString()} kg assigned to ${vehicle.plateNumber} at ${station.name} (Fee: ETB ${feeCalc.applicableFeeEtb.toFixed(2)}).`,
        category: 'CARGO_REGISTERED',
        entityCode: created.cargoMovementId,
      });

      await createNotification({
        recipientUid: ownerUserUid,
        targetRole: ownerUserUid ? null : 'CARGO_OWNER',
        regionId: loadingRegionId,
        title: `Loading Assigned: ${created.cargoMovementId} · Truck ${vehicle.plateNumber}`,
        message: `Take goods to verified loading point ${station.name} (${station.address}). Assigned vehicle: ${vehicle.plateNumber}.`,
        category: 'CARGO_LOADING_INSTRUCTIONS',
        entityCode: created.cargoMovementId,
      });

      const qrDataUrl = await QRCode.toDataURL(created.qrToken, { width: 200, margin: 1 });
      res.status(201).json({ cargo: created, feeCalculation: feeCalc, qrDataUrl });
    } catch (err) {
      console.error('Cargo registration error:', err);
      res.status(500).json({ error: 'Unable to register cargo movement.' });
    }
  }
);

apiRouter.patch('/cargo/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const id = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').toUpperCase();
    const reason = String(req.body?.reason || '').trim();

    if (!['VERIFIED', 'APPROVED', 'CANCELLED'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid target cargo registration status.' });
    }
    if (nextStatus === 'CANCELLED' && !actor.permissions.includes('CANCEL')) {
      return res.status(403).json({ error: 'Forbidden: cancellation permission required.' });
    }
    if (nextStatus === 'VERIFIED' && !actor.permissions.includes('VERIFY')) {
      return res.status(403).json({ error: 'Forbidden: verification permission required.' });
    }
    if (nextStatus === 'APPROVED' && !actor.permissions.includes('APPROVE')) {
      return res.status(403).json({ error: 'Forbidden: approval permission required.' });
    }
    if (!reason && nextStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'Cancellation reason is mandatory for audit accountability.' });
    }

    const [existing] = await db.select().from(cargoMovements).where(eq(cargoMovements.id, id)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Cargo movement not found.' });
    }
    if (!canMutateCargoJurisdiction(actor, existing, false)) {
      return res.status(403).json({ error: 'Forbidden: cargo is outside your jurisdiction or role authority.' });
    }
    if (existing.registrationStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'Cancelled cargo records cannot be re-activated.' });
    }

    const [updated] = await db
      .update(cargoMovements)
      .set({
        registrationStatus: nextStatus,
        verifiedByUid: nextStatus === 'VERIFIED' ? actor.uid : existing.verifiedByUid,
        approvedByUid: nextStatus === 'APPROVED' ? actor.uid : existing.approvedByUid,
        correctionReason: reason || existing.correctionReason,
        updatedAt: new Date(),
      })
      .where(eq(cargoMovements.id, id))
      .returning();

    await recordAuditEvent({
      actor,
      action: `CARGO_STATUS_${nextStatus}`,
      entityType: 'CARGO_MOVEMENT',
      entityId: existing.cargoMovementId,
      previousValue: { registrationStatus: existing.registrationStatus },
      newValue: { registrationStatus: updated.registrationStatus },
      reason: reason || `Status updated to ${nextStatus}`,
    });

    res.json({ cargo: updated });
  } catch (err) {
    console.error('Cargo status update error:', err);
    res.status(500).json({ error: 'Unable to update cargo status.' });
  }
});

apiRouter.post(
  '/cargo/:id/correct',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const description = req.body?.description ? String(req.body.description).trim() : null;
      const rawWeight = req.body?.weight !== undefined ? Number(req.body.weight) : null;
      const packageCount = req.body?.packageCount !== undefined ? Number(req.body.packageCount) : null;
      const reason = String(req.body?.reason || '').trim();

      if (!reason || reason.length < 5) {
        return res.status(400).json({ error: 'Mandatory correction justification (min 5 chars) is required.' });
      }

      const [existing] = await db.select().from(cargoMovements).where(eq(cargoMovements.id, id)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Cargo movement not found.' });
      }
      if (!canMutateCargoJurisdiction(actor, existing, false)) {
        return res.status(403).json({ error: 'Forbidden: cargo is outside your jurisdiction.' });
      }
      if (existing.registrationStatus === 'CANCELLED') {
        return res.status(400).json({ error: 'Cancelled cargo cannot be modified.' });
      }

      if (rawWeight !== null && (!Number.isFinite(rawWeight) || rawWeight <= 0)) {
        return res.status(400).json({ error: 'Corrected weight must be positive.' });
      }
      if (packageCount !== null && (!Number.isInteger(packageCount) || packageCount < 1)) {
        return res.status(400).json({ error: 'Corrected package count must be a positive integer.' });
      }

      const nextWeightKg =
        rawWeight !== null ? normalizeWeightToKg(rawWeight, existing.measurementUnit as MeasurementUnit) : Number(existing.weightKg);

      if (existing.paymentStatus === 'VERIFIED' && nextWeightKg !== Number(existing.weightKg)) {
        return res.status(409).json({
          error: 'Weight affecting fee calculation cannot be altered after payment verification without a payment reversal.',
        });
      }

      // Approved official cargo records require Maker-Checker approval before mutation
      if (existing.registrationStatus === 'APPROVED') {
        const [approval] = await db
          .insert(approvalRequests)
          .values({
            requestType: 'CARGO_CORRECTION',
            entityType: 'CARGO_MOVEMENT',
            entityId: String(existing.id),
            payload: {
              cargoMovementId: existing.cargoMovementId,
              regionId: existing.loadingRegionId,
              description: description ?? existing.description,
              weight: rawWeight ?? Number(existing.quantity),
              weightKg: nextWeightKg,
              packageCount: packageCount ?? existing.packageCount,
            },
            reason,
            status: 'PENDING',
            requestedByUid: actor.uid,
          })
          .returning();

        await recordAuditEvent({
          actor,
          action: 'CARGO_CORRECTION_REQUESTED',
          entityType: 'CARGO_MOVEMENT',
          entityId: existing.cargoMovementId,
          previousValue: { description: existing.description, weightKg: existing.weightKg, packageCount: existing.packageCount },
          newValue: approval.payload,
          reason,
        });

        return res.status(202).json({
          pendingApproval: true,
          approval,
          message: 'Approved cargo correction routed to Maker-Checker dual approval.',
        });
      }

      const allSchedules = await db.select().from(feeSchedules);
      const feeCalc = calculateAuthorizedFee({
        weightKg: nextWeightKg,
        packageCount: packageCount ?? existing.packageCount,
        cargoCategoryId: existing.cargoCategoryId,
        loadingRegionId: existing.loadingRegionId,
        schedules: allSchedules,
      });

      const [updated] = await db
        .update(cargoMovements)
        .set({
          description: description ?? existing.description,
          quantity: rawWeight !== null ? rawWeight.toFixed(2) : existing.quantity,
          weightKg: nextWeightKg.toFixed(2),
          packageCount: packageCount ?? existing.packageCount,
          applicableFeeEtb: feeCalc.applicableFeeEtb.toFixed(2),
          feeScheduleId: feeCalc.feeScheduleId,
          correctionReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(cargoMovements.id, id))
        .returning();

      await recordAuditEvent({
        actor,
        action: 'CARGO_CORRECTED',
        entityType: 'CARGO_MOVEMENT',
        entityId: existing.cargoMovementId,
        previousValue: {
          description: existing.description,
          weightKg: existing.weightKg,
          applicableFeeEtb: existing.applicableFeeEtb,
        },
        newValue: {
          description: updated.description,
          weightKg: updated.weightKg,
          applicableFeeEtb: updated.applicableFeeEtb,
        },
        reason,
      });

      res.json({ pendingApproval: false, cargo: updated });
    } catch (err) {
      console.error('Cargo correction error:', err);
      res.status(500).json({ error: 'Unable to process cargo correction.' });
    }
  }
);

// ============================================================
// VEHICLES, DRIVERS, OPERATORS
// ============================================================

apiRouter.get('/vehicles', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    if (actor.roleCode === 'CARGO_OWNER') {
      return res.status(403).json({ error: 'Forbidden: cargo owners cannot access fleet or confidential driver registries.' });
    }

    const [{ ownerIds, actorDriverIds, actorVehicleIds, actorOperatorIds }, vehicleRows, driverRows, operatorRows, journeyRows, regRows, stnRows, cargoRows] =
      await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(vehicles).orderBy(desc(vehicles.createdAt)),
        db.select().from(drivers),
        db.select().from(transportOperators),
        db.select().from(journeys).orderBy(desc(journeys.createdAt)),
        db.select().from(regions),
        db.select().from(loadingStations),
        db.select().from(cargoMovements),
      ]);

    const visibleVehicles =
      actor.roleCode === 'DRIVER'
        ? vehicleRows.filter((v) => driverRows.some((d) => actorDriverIds.has(d.id) && d.assignedVehicleId === v.id))
        : actor.roleCode === 'TRANSPORT_OPERATOR'
          ? vehicleRows.filter((v) => actorVehicleIds.has(v.id))
          : vehicleRows;

    const visibleDrivers =
      actor.roleCode === 'DRIVER'
        ? driverRows.filter((d) => actorDriverIds.has(d.id))
        : actor.roleCode === 'TRANSPORT_OPERATOR'
          ? driverRows.filter((d) => d.operatorId && actorOperatorIds.has(d.operatorId))
          : driverRows;

    const canSeeDriverPii = FEDERAL_ROLES.has(actor.roleCode) || REGIONAL_ROLES.has(actor.roleCode) || STATION_ROLES.has(actor.roleCode) || actor.roleCode === 'DRIVER';
    const sanitizedDrivers = visibleDrivers.map((d) =>
      canSeeDriverPii ? d : { ...d, phone: 'Restricted', licenseReference: 'Restricted' }
    );

    const opById = new Map(operatorRows.map((o) => [o.id, o]));
    const regById = new Map(regRows.map((r) => [r.id, r]));
    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const stationZoneById = new Map(stnRows.map((s) => [s.id, s.zoneId]));
    const stationWoredaById = new Map(stnRows.map((s) => [s.id, s.woredaId]));
    const ownerCargoIds = new Set(cargoRows.filter((c) => ownerIds.has(c.cargoOwnerId)).map((c) => c.id));

    const visibleJourneys = journeyRows.filter((j) =>
      canAccessJourney(actor, j, {
        stationZoneById,
        stationWoredaById,
        journeyCargos: cargoRows.filter((c) => c.journeyId === j.id),
        ownerCargoIds,
        actorDriverIds,
        actorVehicleIds,
      })
    );

    const enriched = visibleVehicles.map((v) => {
      const vehJourneys = visibleJourneys.filter((j) => j.vehicleId === v.id);
      const latestJ = vehJourneys[0] ?? null;
      const latestShipmentCount = latestJ ? cargoRows.filter((c) => c.journeyId === latestJ.id).length : 0;
      return {
        ...v,
        operatorName: v.operatorId ? opById.get(v.operatorId)?.name ?? null : null,
        assignedDrivers: sanitizedDrivers.filter((d) => d.assignedVehicleId === v.id),
        assignedJourneyCount: vehJourneys.length,
        latestJourney: latestJ
          ? {
              id: latestJ.id,
              journeyCode: latestJ.journeyCode,
              status: latestJ.status,
              originRegionName: regById.get(latestJ.originRegionId)?.nameEn ?? '',
              destinationRegionName: regById.get(latestJ.destinationRegionId)?.nameEn ?? '',
              originStationName: latestJ.originStationId ? stnById.get(latestJ.originStationId)?.name ?? '' : '',
              latestLocationText: latestJ.latestLocationText,
              latestLatitude: latestJ.latestLatitude,
              latestLongitude: latestJ.latestLongitude,
              latestLocationSource: latestJ.latestLocationSource,
              latestLocationAt: latestJ.latestLocationAt,
              shipmentCount: latestShipmentCount,
            }
          : null,
      };
    });

    res.json({ vehicles: enriched, drivers: sanitizedDrivers, operators: operatorRows });
  } catch (err) {
    console.error('Vehicles fetch error:', err);
    res.status(500).json({ error: 'Unable to load vehicle registry.' });
  }
});

apiRouter.post(
  '/vehicles',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  requirePermissions('CREATE'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const plateNumber = String(body.plateNumber || '').trim().toUpperCase();
      const vehicleType = String(body.vehicleType || '').trim();
      const manufacturer = String(body.manufacturer || '').trim();
      const model = String(body.model || '').trim();
      const capacityKg = Number(body.capacityKg);
      const registeredOwnerName = String(body.registeredOwnerName || '').trim();
      const gpsDeviceId = body.gpsDeviceId ? String(body.gpsDeviceId).trim() : null;
      const isDemo = Boolean(body.isDemo);

      if (!plateNumber || !vehicleType || !manufacturer || !registeredOwnerName || !Number.isFinite(capacityKg) || capacityKg <= 0) {
        return res.status(400).json({ error: 'Plate number, type, manufacturer, owner, and positive capacity are required.' });
      }

      const [created] = await db
        .insert(vehicles)
        .values({
          plateNumber,
          vehicleType,
          manufacturer,
          model: model || vehicleType,
          capacityKg: capacityKg.toFixed(2),
          registeredOwnerName,
          gpsDeviceId,
          monitoringStatus: gpsDeviceId ? 'UNCONNECTED' : 'MANUAL_CHECKPOINT_ONLY',
          registrationStatus: 'VERIFIED',
          isDemo,
        })
        .returning();

      await recordAuditEvent({
        actor,
        action: 'VEHICLE_REGISTERED',
        entityType: 'VEHICLE',
        entityId: created.plateNumber,
        newValue: { vehicleType, capacityKg, isDemo },
      });

      res.status(201).json({ vehicle: created });
    } catch (err) {
      console.error('Vehicle creation error:', err);
      res.status(500).json({ error: 'Unable to register vehicle (plate number may already exist).' });
    }
  }
);

apiRouter.post(
  '/drivers',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  requirePermissions('CREATE'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const fullName = String(body.fullName || '').trim();
      const phone = String(body.phone || '').trim();
      const licenseReference = String(body.licenseReference || '').trim().toUpperCase();
      const assignedVehicleId = body.assignedVehicleId ? Number(body.assignedVehicleId) : null;
      const driverUserUid = body.driverUserUid ? String(body.driverUserUid).trim() : null;
      const isDemo = Boolean(body.isDemo);

      if (!fullName || !phone || !licenseReference) {
        return res.status(400).json({ error: 'Driver full name, phone, and driving licence reference are required.' });
      }
      if (!validateEthiopianPhone(phone)) {
        return res.status(400).json({ error: 'Invalid Ethiopian driver phone number.' });
      }

      const [created] = await db
        .insert(drivers)
        .values({
          fullName,
          phone,
          licenseReference,
          assignedVehicleId,
          driverUserUid,
          verificationStatus: 'VERIFIED',
          isDemo,
        })
        .returning();

      await recordAuditEvent({
        actor,
        action: 'DRIVER_REGISTERED',
        entityType: 'DRIVER',
        entityId: created.licenseReference,
        newValue: { fullName, assignedVehicleId, isDemo },
      });

      res.status(201).json({ driver: created });
    } catch (err) {
      console.error('Driver creation error:', err);
      res.status(500).json({ error: 'Unable to register driver.' });
    }
  }
);

// ============================================================
// JOURNEYS, MULTI-MERCHANT CONSOLIDATION, GPS & DELIVERY
// ============================================================

apiRouter.get('/journeys', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const [{ ownerIds, actorDriverIds, actorVehicleIds }, jrnRows, vehRows, drvRows, regRows, stnRows, cargoRows, ownerRows, eventRows, statusHistoryRows] =
      await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(journeys).orderBy(desc(journeys.createdAt)),
        db.select().from(vehicles),
        db.select().from(drivers),
        db.select().from(regions),
        db.select().from(loadingStations),
        db.select().from(cargoMovements),
        db.select().from(cargoOwners),
        db.select().from(vehicleLocationEvents).orderBy(desc(vehicleLocationEvents.recordedAt)),
        db.select().from(journeyStatusHistory).orderBy(desc(journeyStatusHistory.createdAt)),
      ]);

    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const drvById = new Map(drvRows.map((d) => [d.id, d]));
    const regById = new Map(regRows.map((r) => [r.id, r]));
    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const ownerById = new Map(ownerRows.map((o) => [o.id, o]));
    const stationZoneById = new Map(stnRows.map((s) => [s.id, s.zoneId]));
    const stationWoredaById = new Map(stnRows.map((s) => [s.id, s.woredaId]));
    const ownerCargoIds = new Set(cargoRows.filter((c) => ownerIds.has(c.cargoOwnerId)).map((c) => c.id));

    const visibleJourneys = jrnRows.filter((j) =>
      canAccessJourney(actor, j, {
        stationZoneById,
        stationWoredaById,
        journeyCargos: cargoRows.filter((c) => c.journeyId === j.id),
        ownerCargoIds,
        actorDriverIds,
        actorVehicleIds,
      })
    );

    const enriched = visibleJourneys.map((j) => {
      const allJourneyShipments = cargoRows.filter((c) => c.journeyId === j.id);
      const visibleShipments =
        actor.roleCode === 'CARGO_OWNER'
          ? allJourneyShipments.filter((c) => ownerCargoIds.has(c.id))
          : allJourneyShipments;

      const shipments = visibleShipments.map((c) => ({
        id: c.id,
        cargoMovementId: c.cargoMovementId,
        ownerName:
          actor.roleCode === 'DRIVER' || actor.roleCode === 'TRANSPORT_OPERATOR'
            ? 'Merchant (Protected)'
            : (ownerById.get(c.cargoOwnerId)?.fullNameOrBusiness ?? 'Unknown'),
        description: c.description,
        weightKg: Number(c.weightKg),
        applicableFeeEtb: actor.roleCode === 'DRIVER' ? 0 : Number(c.applicableFeeEtb),
        paymentStatus: c.paymentStatus,
        registrationStatus: c.registrationStatus,
      }));
      const originStn = j.originStationId ? stnById.get(j.originStationId) : null;
      const originReg = regById.get(j.originRegionId);
      const destReg = regById.get(j.destinationRegionId);

      return {
        ...j,
        vehiclePlateNumber: vehById.get(j.vehicleId)?.plateNumber ?? '',
        vehicleType: vehById.get(j.vehicleId)?.vehicleType ?? '',
        vehicleCapacityKg: Number(vehById.get(j.vehicleId)?.capacityKg ?? 0),
        driverName: actor.roleCode === 'CARGO_OWNER' ? 'Assigned Driver' : (drvById.get(j.driverId)?.fullName ?? ''),
        originRegionName: originReg?.nameEn ?? '',
        originStationName: originStn?.name ?? '',
        originStationAddress: originStn?.address ?? null,
        destinationRegionName: destReg?.nameEn ?? '',
        originLatitude: originStn?.latitude ?? originReg?.latitude ?? null,
        originLongitude: originStn?.longitude ?? originReg?.longitude ?? null,
        destinationLatitude: destReg?.latitude ?? null,
        destinationLongitude: destReg?.longitude ?? null,
        totalLoadedWeightKg: allJourneyShipments.reduce((s, c) => s + Number(c.weightKg), 0),
        shipmentCount: shipments.length,
        shipments,
        locationEvents: eventRows.filter((e) => e.journeyId === j.id).slice(0, 15),
        statusHistory: statusHistoryRows.filter((h) => h.journeyId === j.id).slice(0, 20),
      };
    });

    res.json({ journeys: enriched });
  } catch (err) {
    console.error('Journeys fetch error:', err);
    res.status(500).json({ error: 'Unable to load truck journeys.' });
  }
});

apiRouter.post(
  '/journeys',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  requirePermissions('CREATE'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const vehicleId = Number(body.vehicleId);
      const driverId = Number(body.driverId);
      const originRegionId = Number(body.originRegionId);
      const originStationId = body.originStationId ? Number(body.originStationId) : null;
      const destinationRegionId = Number(body.destinationRegionId);
      const destinationWoredaId = body.destinationWoredaId ? Number(body.destinationWoredaId) : null;
      const expectedArrivalDate = body.expectedArrivalDate ? new Date(body.expectedArrivalDate) : null;
      const isDemo = Boolean(body.isDemo);

      if (!vehicleId || !driverId || !originRegionId || !destinationRegionId) {
        return res.status(400).json({ error: 'Vehicle, driver, origin region, and destination region are required.' });
      }
      if (!canAccessRegion(actor, originRegionId)) {
        return res.status(403).json({ error: 'Forbidden: origin region is outside your jurisdiction.' });
      }
      if (STATION_ROLES.has(actor.roleCode)) {
        if (!actor.assignedStationId || originStationId !== actor.assignedStationId) {
          return res.status(403).json({ error: 'Forbidden: station officers may only open journeys from their assigned station.' });
        }
      }
      if (originStationId) {
        const [stn] = await db.select().from(loadingStations).where(eq(loadingStations.id, originStationId)).limit(1);
        if (!stn || stn.regionId !== originRegionId) {
          return res.status(400).json({ error: 'Origin loading station does not belong to the selected origin region.' });
        }
      }

      const created = await db.transaction(async (tx) => {
        const journeyCode = await allocateSequentialCode(tx, 'JOURNEY');

        const [jrn] = await tx
          .insert(journeys)
          .values({
            journeyCode,
            vehicleId,
            driverId,
            originRegionId,
            originStationId,
            destinationRegionId,
            destinationWoredaId,
            expectedArrivalDate,
            status: 'REGISTERED',
            latestLocationText: 'Journey registered (awaiting cargo loading)',
            latestLocationSource: 'LOCATION_UNAVAILABLE',
            isDemo,
            createdByUid: actor.uid,
          })
          .returning();

        await tx.insert(journeyStatusHistory).values({
          journeyId: jrn.id,
          previousStatus: null,
          newStatus: 'REGISTERED',
          note: 'Journey initiated',
          actorUid: actor.uid,
        });

        return jrn;
      });

      await recordAuditEvent({
        actor,
        action: 'JOURNEY_CREATED',
        entityType: 'JOURNEY',
        entityId: created.journeyCode,
        newValue: { vehicleId, driverId, originRegionId, destinationRegionId },
      });

      res.status(201).json({ journey: created });
    } catch (err) {
      console.error('Journey creation error:', err);
      res.status(500).json({ error: 'Unable to create journey.' });
    }
  }
);

apiRouter.patch(
  '/journeys/:id/status',
  requireAuth,
  requireRoles(
    'FEDERAL_SUPER_ADMIN',
    'REGIONAL_ADMIN',
    'REGIONAL_TRANSPORT_OFFICER',
    'ZONE_TRANSPORT_OFFICER',
    'WOREDA_TRANSPORT_OFFICER',
    'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER',
    'DRIVER'
  ),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const nextStatus = String(req.body?.status || '').toUpperCase() as JourneyStatus;
      const note = String(req.body?.note || '').trim();

      const validStatuses: JourneyStatus[] = [
        'REGISTERED',
        'LOADING',
        'READY_FOR_DEPARTURE',
        'IN_TRANSIT',
        'AT_CHECKPOINT',
        'DELAYED',
        'ARRIVED',
        'DELIVERY_COMPLETED',
        'CANCELLED',
      ];
      if (!validStatuses.includes(nextStatus)) {
        return res.status(400).json({ error: 'Unsupported journey status.' });
      }

      const [{ actorDriverIds }, [existing], stnRows, journeyCargos] = await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(journeys).where(eq(journeys.id, id)).limit(1),
        db.select().from(loadingStations),
        db.select().from(cargoMovements).where(eq(cargoMovements.journeyId, id)),
      ]);

      if (!existing) {
        return res.status(404).json({ error: 'Journey not found.' });
      }

      const actionKind = nextStatus === 'CANCELLED' ? 'CANCEL' : 'STATUS';
      if (
        !canMutateJourney(actor, existing, actionKind, {
          stationZoneById: new Map(stnRows.map((s) => [s.id, s.zoneId])),
          stationWoredaById: new Map(stnRows.map((s) => [s.id, s.woredaId])),
          journeyCargos,
          actorDriverIds,
        })
      ) {
        return res.status(403).json({ error: 'Forbidden: you are not authorized to modify this journey.' });
      }

      if (!isValidJourneyTransition(existing.status as JourneyStatus, nextStatus)) {
        return res.status(400).json({
          error: `Invalid journey status transition from ${existing.status} to ${nextStatus}.`,
        });
      }

      const [updated] = await db
        .update(journeys)
        .set({
          status: nextStatus,
          actualArrivalDate: nextStatus === 'ARRIVED' || nextStatus === 'DELIVERY_COMPLETED' ? new Date() : existing.actualArrivalDate,
          updatedAt: new Date(),
        })
        .where(eq(journeys.id, id))
        .returning();

      await db.insert(journeyStatusHistory).values({
        journeyId: id,
        previousStatus: existing.status,
        newStatus: nextStatus,
        note: note || `Status updated to ${nextStatus}`,
        actorUid: actor.uid,
      });

      await recordAuditEvent({
        actor,
        action: 'JOURNEY_STATUS_CHANGED',
        entityType: 'JOURNEY',
        entityId: existing.journeyCode,
        previousValue: { status: existing.status },
        newValue: { status: nextStatus },
        reason: note || `Transitioned to ${nextStatus}`,
      });

      if (['READY_FOR_DEPARTURE', 'IN_TRANSIT', 'DELAYED', 'ARRIVED', 'DELIVERY_COMPLETED'].includes(nextStatus)) {
        await createNotification({
          targetRole: 'CARGO_OWNER',
          regionId: existing.originRegionId,
          title: `Journey ${existing.journeyCode}: ${nextStatus.replace(/_/g, ' ')}`,
          message: note || `Assigned freight vehicle status changed to ${nextStatus.replace(/_/g, ' ')}.`,
          category: 'JOURNEY_STATUS_UPDATE',
          entityCode: existing.journeyCode,
        });
      }

      res.json({ journey: updated });
    } catch (err) {
      console.error('Journey status error:', err);
      res.status(500).json({ error: 'Unable to update journey status.' });
    }
  }
);

apiRouter.post(
  '/journeys/:id/location',
  requireAuth,
  requireRoles(
    'FEDERAL_SUPER_ADMIN',
    'REGIONAL_ADMIN',
    'REGIONAL_TRANSPORT_OFFICER',
    'ZONE_TRANSPORT_OFFICER',
    'WOREDA_TRANSPORT_OFFICER',
    'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER',
    'DRIVER'
  ),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const body = req.body ?? {};
      const sourceType = String(body.sourceType || 'MANUAL_CHECKPOINT').toUpperCase() as LocationSourceType;
      const checkpointId = body.checkpointId ? Number(body.checkpointId) : null;
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      const locationLabel = String(body.locationLabel || '').trim();
      const connectivityMode = String(body.connectivityMode || 'ONLINE').toUpperCase();
      const recordedAt = body.recordedAt ? new Date(body.recordedAt) : new Date();

      if (!['MANUAL_CHECKPOINT', 'DRIVER_APP', 'LAST_KNOWN_GPS', 'LIVE_GPS', 'SIMULATED_DEMO'].includes(sourceType)) {
        return res.status(400).json({ error: 'Unsupported location source type.' });
      }
      if (sourceType === 'LIVE_GPS') {
        return res.status(400).json({
          error:
            'Live GPS events can only arrive through the authenticated /api/gps/ingest hardware adapter when GPS_PROVIDER_API_KEY is configured.',
        });
      }
      if (sourceType === 'DRIVER_APP' && actor.roleCode !== 'DRIVER' && actor.roleCode !== 'FEDERAL_SUPER_ADMIN') {
        return res.status(403).json({
          error: 'Forbidden: DRIVER_APP location sharing is restricted to the authorized assigned driver.',
        });
      }
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180 ||
        !locationLabel
      ) {
        return res.status(400).json({ error: 'Valid coordinates (-90..90, -180..180) and location label are required.' });
      }
      if (isNaN(recordedAt.getTime()) || recordedAt.getTime() > Date.now() + 5 * 60_000) {
        return res.status(400).json({ error: 'Invalid or future location event timestamp rejected.' });
      }

      const [{ actorDriverIds }, [journey], stnRows, journeyCargos] = await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(journeys).where(eq(journeys.id, id)).limit(1),
        db.select().from(loadingStations),
        db.select().from(cargoMovements).where(eq(cargoMovements.journeyId, id)),
      ]);
      if (!journey) {
        return res.status(404).json({ error: 'Journey not found.' });
      }
      if (
        !canMutateJourney(actor, journey, 'LOCATION', {
          stationZoneById: new Map(stnRows.map((s) => [s.id, s.zoneId])),
          stationWoredaById: new Map(stnRows.map((s) => [s.id, s.woredaId])),
          journeyCargos,
          actorDriverIds,
        })
      ) {
        return res.status(403).json({ error: 'Forbidden: you are not authorized to record telemetry for this journey.' });
      }

      const providerName =
        sourceType === 'MANUAL_CHECKPOINT'
          ? 'Authorized Officer / Checkpoint Manual Log'
          : sourceType === 'DRIVER_APP'
            ? 'Authorized Driver App Location Sharing'
            : sourceType === 'SIMULATED_DEMO'
              ? 'Simulated Demo Telemetry Adapter (Not Live GPS)'
              : 'Last Known Reported Location';

      const [event] = await db
        .insert(vehicleLocationEvents)
        .values({
          journeyId: id,
          vehicleId: journey.vehicleId,
          checkpointId,
          sourceType,
          providerName,
          latitude,
          longitude,
          locationLabel,
          connectivityMode: connectivityMode === 'LOW_BANDWIDTH_SYNC' ? 'LOW_BANDWIDTH_SYNC' : 'ONLINE',
          recordedAt,
          createdByUid: actor.uid,
        })
        .returning();

      await db
        .update(journeys)
        .set({
          latestLocationText: locationLabel,
          latestLatitude: latitude,
          latestLongitude: longitude,
          latestLocationSource: sourceType,
          latestLocationAt: recordedAt,
          status: checkpointId && journey.status === 'IN_TRANSIT' ? 'AT_CHECKPOINT' : journey.status,
          updatedAt: new Date(),
        })
        .where(eq(journeys.id, id));

      await recordAuditEvent({
        actor,
        action: 'LOCATION_EVENT_RECORDED',
        entityType: 'JOURNEY',
        entityId: journey.journeyCode,
        newValue: { sourceType, locationLabel, latitude, longitude, recordedAt: recordedAt.toISOString() },
      });

      if (checkpointId) {
        await createNotification({
          targetRole: 'CARGO_OWNER',
          regionId: journey.originRegionId,
          title: `Checkpoint Recorded: ${journey.journeyCode}`,
          message: `Vehicle passed ${locationLabel} (${sourceType.replace(/_/g, ' ')}).`,
          category: 'CHECKPOINT_UPDATE',
          entityCode: journey.journeyCode,
        });
      }

      res.status(201).json({ locationEvent: event });
    } catch (err) {
      console.error('Location event error:', err);
      res.status(500).json({ error: 'Unable to record journey location.' });
    }
  }
);

// Authenticated GPS Hardware / Telematics Provider Adapter (Fail-Closed until GPS_PROVIDER_API_KEY is configured)
apiRouter.post('/gps/ingest', async (req: Request, res: Response) => {
  try {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('gps-ingest', ip, 120)) {
      return res.status(429).json({ error: 'GPS ingestion rate limit exceeded.' });
    }

    const configuredKey = (process.env.GPS_PROVIDER_API_KEY || '').trim();
    if (!configuredKey) {
      return res.status(503).json({
        error: 'Live GPS telematics provider adapter is not configured.',
        code: 'gps_provider_not_configured',
      });
    }

    const providedKey = String(req.headers['x-gps-provider-key'] || '').trim();
    if (!providedKey || !isTimingSafeMatch(providedKey, configuredKey)) {
      return res.status(401).json({ error: 'Unauthorized: invalid GPS provider API key.' });
    }

    const body = req.body ?? {};
    const gpsDeviceId = body.gpsDeviceId ? String(body.gpsDeviceId).trim() : '';
    const vehiclePlateNumber = body.vehiclePlateNumber ? String(body.vehiclePlateNumber).trim().toUpperCase() : '';
    const providerName = String(body.providerName || 'Configured GPS Telematics Provider').trim();
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const locationLabel = String(body.locationLabel || 'Live GPS Telemetry Ping').trim();
    const recordedAt = body.recordedAt ? new Date(body.recordedAt) : new Date();

    if (!gpsDeviceId && !vehiclePlateNumber) {
      return res.status(400).json({ error: 'Either gpsDeviceId or vehiclePlateNumber is required.' });
    }
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({ error: 'Invalid GPS coordinates.' });
    }
    if (isNaN(recordedAt.getTime()) || recordedAt.getTime() > Date.now() + 5 * 60_000) {
      return res.status(400).json({ error: 'Invalid or future GPS timestamp.' });
    }

    const [vehicle] = await db
      .select()
      .from(vehicles)
      .where(gpsDeviceId ? eq(vehicles.gpsDeviceId, gpsDeviceId) : eq(vehicles.plateNumber, vehiclePlateNumber))
      .limit(1);

    if (!vehicle) {
      return res.status(404).json({ error: 'Registered vehicle / GPS device not found.' });
    }

    const [activeJourney] = await db
      .select()
      .from(journeys)
      .where(
        and(
          eq(journeys.vehicleId, vehicle.id),
          inArray(journeys.status, ['LOADING', 'READY_FOR_DEPARTURE', 'IN_TRANSIT', 'AT_CHECKPOINT', 'DELAYED'])
        )
      )
      .orderBy(desc(journeys.createdAt))
      .limit(1);

    if (!activeJourney) {
      return res.status(404).json({ error: 'No active journey found for this vehicle.' });
    }

    const [event] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(vehicleLocationEvents)
        .values({
          journeyId: activeJourney.id,
          vehicleId: vehicle.id,
          checkpointId: null,
          sourceType: 'LIVE_GPS',
          providerName,
          latitude,
          longitude,
          locationLabel,
          connectivityMode: 'ONLINE',
          recordedAt,
          createdByUid: `GPS_PROVIDER:${providerName}`,
        })
        .returning();

      await tx
        .update(journeys)
        .set({
          latestLocationText: locationLabel,
          latestLatitude: latitude,
          latestLongitude: longitude,
          latestLocationSource: 'LIVE_GPS',
          latestLocationAt: recordedAt,
          updatedAt: new Date(),
        })
        .where(eq(journeys.id, activeJourney.id));

      await tx.update(vehicles).set({ monitoringStatus: 'LIVE_GPS_ADAPTER' }).where(eq(vehicles.id, vehicle.id));
      return inserted;
    });

    await recordAuditEvent({
      actor: { uid: `GPS_PROVIDER:${providerName}`, email: null, roleCode: 'GPS_ADAPTER' },
      action: 'GPS_INGEST_RECEIVED',
      entityType: 'JOURNEY',
      entityId: activeJourney.journeyCode,
      newValue: { latitude, longitude, providerName, recordedAt: recordedAt.toISOString() },
    });

    res.status(201).json({ locationEvent: event, journeyCode: activeJourney.journeyCode });
  } catch (err) {
    console.error('GPS ingest error:', err);
    res.status(500).json({ error: 'Unable to process GPS telemetry payload.' });
  }
});

apiRouter.post(
  '/delivery-confirmations',
  requireAuth,
  requireRoles(
    'FEDERAL_SUPER_ADMIN',
    'REGIONAL_ADMIN',
    'REGIONAL_TRANSPORT_OFFICER',
    'ZONE_TRANSPORT_OFFICER',
    'WOREDA_TRANSPORT_OFFICER',
    'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER',
    'DRIVER'
  ),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const cargoMovementDbId = Number(req.body?.cargoMovementId);
      const recipientName = String(req.body?.recipientName || '').trim();
      const conditionNote = String(req.body?.conditionNote || '').trim();

      if (!cargoMovementDbId || !recipientName) {
        return res.status(400).json({ error: 'Cargo shipment ID and recipient name are required.' });
      }

      const [{ actorDriverIds }, [cargo]] = await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(cargoMovements).where(eq(cargoMovements.id, cargoMovementDbId)).limit(1),
      ]);
      if (!cargo) {
        return res.status(404).json({ error: 'Cargo shipment not found.' });
      }
      if (cargo.registrationStatus === 'CANCELLED') {
        return res.status(400).json({ error: 'Cancelled cargo cannot be confirmed as delivered.' });
      }
      if (!cargo.journeyId) {
        return res.status(400).json({ error: 'Cargo shipment is not assigned to a journey.' });
      }

      const isAuthorized =
        actor.roleCode === 'DRIVER'
          ? actorDriverIds.has(cargo.driverId)
          : canMutateCargoJurisdiction(actor, cargo, true);
      if (!isAuthorized) {
        return res.status(403).json({ error: 'Forbidden: you are not authorized to confirm delivery for this shipment.' });
      }

      const confirmation = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(deliveryConfirmations)
          .values({
            cargoMovementId: cargo.id,
            journeyId: cargo.journeyId!,
            confirmedByUid: actor.uid,
            recipientName,
            conditionNote: conditionNote || 'Delivered intact',
          })
          .returning();

        const siblingCargos = await tx
          .select()
          .from(cargoMovements)
          .where(and(eq(cargoMovements.journeyId, cargo.journeyId!), ne(cargoMovements.registrationStatus, 'CANCELLED')));
        const confirmedRows = await tx
          .select()
          .from(deliveryConfirmations)
          .where(eq(deliveryConfirmations.journeyId, cargo.journeyId!));

        if (confirmedRows.length >= siblingCargos.length) {
          await tx
            .update(journeys)
            .set({ status: 'DELIVERY_COMPLETED', actualArrivalDate: new Date(), updatedAt: new Date() })
            .where(eq(journeys.id, cargo.journeyId!));
        }

        return inserted;
      });

      await recordAuditEvent({
        actor,
        action: 'DELIVERY_CONFIRMED',
        entityType: 'CARGO_MOVEMENT',
        entityId: cargo.cargoMovementId,
        newValue: { recipientName, conditionNote },
      });

      await createNotification({
        targetRole: 'CARGO_OWNER',
        title: `Delivery Confirmed: ${cargo.cargoMovementId}`,
        message: `Received by ${recipientName}.`,
        category: 'DELIVERY_COMPLETED',
        entityCode: cargo.cargoMovementId,
      });

      res.status(201).json({ confirmation });
    } catch (err) {
      console.error('Delivery confirmation error:', err);
      res.status(500).json({ error: 'Unable to confirm delivery (may already be confirmed).' });
    }
  }
);

// ============================================================
// FEE SCHEDULES, PAYMENTS, RECEIPTS & MAKER-CHECKER APPROVALS
// ============================================================

apiRouter.get('/fees', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [schedules, cats, regs] = await Promise.all([
      db.select().from(feeSchedules).orderBy(desc(feeSchedules.createdAt)),
      db.select().from(cargoCategories),
      db.select().from(regions),
    ]);
    const catMap = new Map(cats.map((c) => [c.id, c.nameEn]));
    const regMap = new Map(regs.map((r) => [r.id, r.nameEn]));
    res.json({
      feeSchedules: schedules.map((s) => ({
        ...s,
        categoryName: s.cargoCategoryId ? catMap.get(s.cargoCategoryId) ?? 'All' : 'All Categories',
        regionName: s.regionId ? regMap.get(s.regionId) ?? 'National' : 'National',
      })),
    });
  } catch (err) {
    console.error('Fee schedule fetch error:', err);
    res.status(500).json({ error: 'Unable to load fee schedules.' });
  }
});

apiRouter.post('/fees/preview', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const weight = Number(req.body?.weight || 0);
    const unit = (String(req.body?.measurementUnit || 'KG').toUpperCase() as MeasurementUnit);
    const packageCount = Number(req.body?.packageCount || 1);
    const cargoCategoryId = Number(req.body?.cargoCategoryId || 0);
    const loadingRegionId = Number(req.body?.loadingRegionId || 0);

    const weightKg = weight > 0 ? normalizeWeightToKg(weight, unit) : 0;
    const allSchedules = await db.select().from(feeSchedules);
    const calc = calculateAuthorizedFee({
      weightKg,
      packageCount,
      cargoCategoryId,
      loadingRegionId,
      schedules: allSchedules,
    });
    res.json({ preview: calc, weightKg });
  } catch (err) {
    console.error('Fee preview error:', err);
    res.status(400).json({ error: 'Invalid fee preview inputs.' });
  }
});

apiRouter.post('/fees', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    if (!canModifyTariffs(actor)) {
      return res.status(403).json({
        error: 'Forbidden: ordinary registration or station officers cannot configure government tariffs.',
      });
    }

    const body = req.body ?? {};
    const title = String(body.title || '').trim();
    const feeType = String(body.feeType || 'GOV_REGISTRATION_FEE');
    const calculationMethod = String(body.calculationMethod || 'PER_QUINTAL');
    const rateEtb = Number(body.rateEtb ?? 0);
    const approvalReference = String(body.approvalReference || '').trim();
    const authorizedInstitution = String(body.authorizedInstitution || '').trim();
    const legalBasisNote = String(body.legalBasisNote || '').trim();
    const cargoCategoryId = body.cargoCategoryId ? Number(body.cargoCategoryId) : null;
    const regionId = body.regionId ? Number(body.regionId) : null;
    const effectiveFrom = body.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
    const effectiveTo = body.effectiveTo ? new Date(body.effectiveTo) : null;
    const isDemo = Boolean(body.isDemo ?? true);

    if (!title || !approvalReference || !authorizedInstitution || !legalBasisNote) {
      return res.status(400).json({
        error: 'Title, legal approval reference, authorized institution, and legal basis note are required.',
      });
    }
    if (!Number.isFinite(rateEtb) || rateEtb < 0) {
      return res.status(400).json({ error: 'Tariff rate must be zero or a positive number.' });
    }
    if (!['PER_KG', 'PER_QUINTAL', 'PER_TONNE', 'PER_PACKAGE', 'FLAT_SHIPMENT', 'ZERO_FEE'].includes(calculationMethod)) {
      return res.status(400).json({ error: 'Unsupported fee calculation method.' });
    }
    if (isNaN(effectiveFrom.getTime()) || (effectiveTo && (isNaN(effectiveTo.getTime()) || effectiveTo <= effectiveFrom))) {
      return res.status(400).json({ error: 'Invalid tariff effective date window.' });
    }
    if (actor.roleCode === 'REGIONAL_ADMIN') {
      if (!actor.assignedRegionId || regionId !== actor.assignedRegionId) {
        return res.status(403).json({
          error: 'Forbidden: Regional Administrators may only propose fee schedules scoped to their assigned region.',
        });
      }
    }

    const code = `TRF-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await db.transaction(async (tx) => {
      const [schedule] = await tx
        .insert(feeSchedules)
        .values({
          code,
          title,
          feeType,
          calculationMethod,
          rateEtb: rateEtb.toFixed(2),
          cargoCategoryId,
          regionId,
          approvalReference,
          authorizedInstitution,
          legalBasisNote,
          effectiveFrom,
          effectiveTo,
          approvalStatus: 'PENDING_APPROVAL',
          isDemo,
          createdByUid: actor.uid,
        })
        .returning();

      await tx.insert(approvalRequests).values({
        requestType: 'TARIFF_ACTIVATION',
        entityType: 'FEE_SCHEDULE',
        entityId: String(schedule.id),
        payload: { code: schedule.code, title, rateEtb, calculationMethod, approvalReference, regionId, isDemo },
        reason: legalBasisNote,
        status: 'PENDING',
        requestedByUid: actor.uid,
      });

      return schedule;
    });

    await recordAuditEvent({
      actor,
      action: 'TARIFF_PROPOSED_PENDING_APPROVAL',
      entityType: 'FEE_SCHEDULE',
      entityId: created.code,
      newValue: { rateEtb, calculationMethod, approvalReference, regionId, isDemo },
    });

    res.status(201).json({ feeSchedule: created });
  } catch (err) {
    console.error('Fee schedule creation error:', err);
    res.status(500).json({ error: 'Unable to propose fee schedule.' });
  }
});

apiRouter.get('/payments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const [paymentRows, cargoRows, ownerRows, receiptRows] = await Promise.all([
      db.select().from(payments).orderBy(desc(payments.createdAt)),
      db.select().from(cargoMovements),
      db.select().from(cargoOwners),
      db.select().from(governmentReceipts),
    ]);

    const cargoById = new Map(cargoRows.map((c) => [c.id, c]));
    const ownerById = new Map(ownerRows.map((o) => [o.id, o]));
    const receiptByPaymentId = new Map(receiptRows.map((r) => [r.paymentId, r]));

    const filtered = paymentRows.filter((p) => {
      const cargo = cargoById.get(p.cargoMovementId);
      if (!cargo) return false;
      const owner = ownerById.get(cargo.cargoOwnerId);
      return canAccessPayment(actor, cargo, owner?.ownerUserUid);
    });

    const visiblePaymentIds = new Set(filtered.map((p) => p.id));
    const visibleReceipts = receiptRows.filter((r) => visiblePaymentIds.has(r.paymentId));

    const enriched = filtered.map((p) => {
      const cargo = cargoById.get(p.cargoMovementId);
      const owner = cargo ? ownerById.get(cargo.cargoOwnerId) : null;
      const receipt = receiptByPaymentId.get(p.id) ?? null;
      return {
        ...p,
        cargoMovementCode: cargo?.cargoMovementId ?? '',
        cargoOwnerName: owner?.fullNameOrBusiness ?? 'Unknown',
        receipt: receipt ? { ...receipt, isReversed: p.status === 'REVERSED' } : null,
      };
    });

    res.json({ payments: enriched, receipts: visibleReceipts });
  } catch (err) {
    console.error('Payments fetch error:', err);
    res.status(500).json({ error: 'Unable to fetch payment records.' });
  }
});

apiRouter.post('/payments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    if (actor.roleCode === 'AUDITOR' || actor.roleCode === 'DRIVER' || actor.roleCode === 'TRANSPORT_OPERATOR') {
      return res.status(403).json({ error: 'Forbidden: your role is not permitted to submit fee payments.' });
    }

    const cargoMovementDbId = Number(req.body?.cargoMovementId);
    const paymentMethod = String(req.body?.paymentMethod || 'BANK_TRANSFER').toUpperCase();
    const paymentProvider = String(req.body?.paymentProvider || 'DEMO_BANK_SANDBOX').trim();
    const verificationReference = String(req.body?.verificationReference || '').trim();

    if (!cargoMovementDbId || !verificationReference) {
      return res.status(400).json({ error: 'Cargo shipment and bank/provider transaction reference are required.' });
    }
    if (!['BANK_TRANSFER', 'MOBILE_MONEY', 'AUTHORIZED_PSP', 'GOV_PAYMENT_REF', 'CASH_PERMITTED'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Unsupported payment method.' });
    }

    const [cargo] = await db.select().from(cargoMovements).where(eq(cargoMovements.id, cargoMovementDbId)).limit(1);
    if (!cargo) {
      return res.status(404).json({ error: 'Cargo shipment not found.' });
    }
    const [owner] = await db.select().from(cargoOwners).where(eq(cargoOwners.id, cargo.cargoOwnerId)).limit(1);

    if (!canAccessPayment(actor, cargo, owner?.ownerUserUid)) {
      return res.status(403).json({ error: 'Forbidden: cannot submit payment for a shipment outside your scope.' });
    }
    if (cargo.registrationStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'Cannot record payment for a cancelled cargo movement.' });
    }
    if (Number(cargo.applicableFeeEtb) <= 0) {
      return res.status(400).json({ error: 'This shipment is under a zero-fee regime; no payment is required.' });
    }

    const paymentReference = `PAY-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const outcome = await db.transaction(async (tx) => {
      // Prevent duplicate payments or reused provider transaction references
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${cargo.id})`);

      const existingActive = await tx
        .select({ id: payments.id, paymentReference: payments.paymentReference, status: payments.status })
        .from(payments)
        .where(and(eq(payments.cargoMovementId, cargo.id), inArray(payments.status, ['SUBMITTED', 'VERIFIED'])))
        .limit(1);

      if (existingActive.length > 0) {
        return {
          conflict: `Duplicate payment blocked: shipment already has an active/verified payment (${existingActive[0].paymentReference}, status ${existingActive[0].status}).`,
        };
      }

      const duplicateRef = await tx
        .select({ id: payments.id, paymentReference: payments.paymentReference })
        .from(payments)
        .where(and(eq(payments.verificationReference, verificationReference), inArray(payments.status, ['SUBMITTED', 'VERIFIED'])))
        .limit(1);

      if (duplicateRef.length > 0) {
        return {
          conflict: `Duplicate transaction reference blocked: "${verificationReference}" is already recorded on ${duplicateRef[0].paymentReference}.`,
        };
      }

      const [inserted] = await tx
        .insert(payments)
        .values({
          paymentReference,
          cargoMovementId: cargo.id,
          feeScheduleId: cargo.feeScheduleId,
          amountEtb: cargo.applicableFeeEtb,
          currency: 'ETB',
          paymentMethod,
          paymentProvider,
          environmentMode: cargo.isDemo ? 'DEMO_ENVIRONMENT' : 'MANUAL_VERIFICATION',
          status: 'SUBMITTED',
          verificationReference,
          isDemo: cargo.isDemo,
          submittedByUid: actor.uid,
        })
        .returning();

      await tx
        .update(cargoMovements)
        .set({ paymentStatus: 'SUBMITTED', updatedAt: new Date() })
        .where(eq(cargoMovements.id, cargo.id));

      return { created: inserted };
    });

    if ('conflict' in outcome && outcome.conflict) {
      return res.status(409).json({ error: outcome.conflict });
    }

    const created = outcome.created!;

    await recordAuditEvent({
      actor,
      action: 'PAYMENT_SUBMITTED_FOR_VERIFICATION',
      entityType: 'PAYMENT',
      entityId: created.paymentReference,
      newValue: { amountEtb: created.amountEtb, paymentMethod, verificationReference },
    });

    await createNotification({
      targetRole: 'PAYMENT_RECONCILIATION_OFFICER',
      regionId: cargo.loadingRegionId,
      title: `Payment Submitted: ${created.paymentReference}`,
      message: `ETB ${created.amountEtb} for ${cargo.cargoMovementId} awaits verification.`,
      category: 'PAYMENT_RECONCILIATION',
      entityCode: cargo.cargoMovementId,
    });

    res.status(201).json({ payment: created });
  } catch (err) {
    console.error('Payment submission error:', err);
    res.status(500).json({ error: 'Unable to submit payment record.' });
  }
});

apiRouter.post(
  '/payments/:id/verify',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'PAYMENT_RECONCILIATION_OFFICER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const paymentId = Number(req.params.id);
      const bankRef = String(req.body?.verificationReference || '').trim();
      const outcome = String(req.body?.outcome || 'VERIFIED').toUpperCase();

      if (!bankRef) {
        return res.status(400).json({ error: 'Verified bank or PSP reference is mandatory before verification.' });
      }
      if (!['VERIFIED', 'FAILED'].includes(outcome)) {
        return res.status(400).json({ error: 'Outcome must be VERIFIED or FAILED.' });
      }

      const [existing] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Payment record not found.' });
      }
      if (existing.status !== 'SUBMITTED') {
        return res.status(400).json({ error: `Payment in status ${existing.status} cannot be verified.` });
      }
      if (existing.submittedByUid === actor.uid) {
        return res.status(403).json({
          error: 'Maker-checker violation: the submitter of a payment reference cannot verify their own payment.',
        });
      }

      const [cargo] = await db
        .select()
        .from(cargoMovements)
        .where(eq(cargoMovements.id, existing.cargoMovementId))
        .limit(1);
      if (!cargo) {
        return res.status(404).json({ error: 'Linked cargo movement not found.' });
      }
      if (!canVerifyPayment(actor, cargo.loadingRegionId)) {
        return res.status(403).json({ error: 'Forbidden: payment belongs to a cargo movement outside your regional jurisdiction.' });
      }

      const [owner] = await db.select().from(cargoOwners).where(eq(cargoOwners.id, cargo.cargoOwnerId)).limit(1);

      const result = await db.transaction(async (tx) => {
        if (outcome === 'VERIFIED') {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${bankRef}))`);
          const [reused] = await tx
            .select({ id: payments.id })
            .from(payments)
            .where(and(eq(payments.verificationReference, bankRef), eq(payments.status, 'VERIFIED'), ne(payments.id, paymentId)))
            .limit(1);
          if (reused) return 'DUPLICATE_REFERENCE' as const;
        }

        const updatedRows = await tx
          .update(payments)
          .set({
            status: outcome,
            verificationReference: bankRef,
            verifiedByUid: actor.uid,
            reconciledByUid: actor.uid,
            reconciledAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(eq(payments.id, paymentId), eq(payments.status, 'SUBMITTED')))
          .returning();

        if (updatedRows.length === 0) {
          return null;
        }
        const updatedPayment = updatedRows[0];

        await tx
          .update(cargoMovements)
          .set({ paymentStatus: outcome, updatedAt: new Date() })
          .where(eq(cargoMovements.id, cargo.id));

        let receipt = null;
        if (outcome === 'VERIFIED') {
          const receiptNumber = `ECC-RCPT-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const qrVerificationCode = `RCPT-${cargo.cargoMovementId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const [insertedReceipt] = await tx
            .insert(governmentReceipts)
            .values({
              receiptNumber,
              paymentId: updatedPayment.id,
              cargoMovementId: cargo.id,
              cargoMovementCode: cargo.cargoMovementId,
              cargoOwnerName: owner?.fullNameOrBusiness ?? 'Cargo Owner',
              amountEtb: updatedPayment.amountEtb,
              feeDescription: existing.isDemo
                ? 'Demonstration Registration Fee (Illustrative Only)'
                : 'Authorized Domestic Cargo Registration Fee',
              qrVerificationCode,
              isDemo: existing.isDemo,
            })
            .returning();
          receipt = insertedReceipt;
        }

        return { updatedPayment, receipt };
      });

      if (result === 'DUPLICATE_REFERENCE') {
        return res.status(409).json({ error: 'This bank reference has already verified another payment.' });
      }
      if (!result) {
        return res.status(409).json({ error: 'Payment was already processed concurrently.' });
      }

      await recordAuditEvent({
        actor,
        action: `PAYMENT_${outcome}`,
        entityType: 'PAYMENT',
        entityId: existing.paymentReference,
        previousValue: { status: existing.status },
        newValue: { status: outcome, verificationReference: bankRef },
      });

      res.json(result);
    } catch (err) {
      console.error('Payment verification error:', err);
      res.status(500).json({ error: 'Unable to verify payment.' });
    }
  }
);

apiRouter.post(
  '/payments/:id/reverse-request',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'PAYMENT_RECONCILIATION_OFFICER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const paymentId = Number(req.params.id);
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        return res.status(400).json({ error: 'Reversal justification reason is required.' });
      }

      const [existing] = await db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
      if (!existing || existing.status !== 'VERIFIED') {
        return res.status(400).json({ error: 'Only verified payments can enter reversal approval.' });
      }

      const [cargo] = await db.select().from(cargoMovements).where(eq(cargoMovements.id, existing.cargoMovementId)).limit(1);
      if (!cargo || !canVerifyPayment(actor, cargo.loadingRegionId)) {
        return res.status(403).json({ error: 'Forbidden: payment reversal request outside your regional jurisdiction.' });
      }

      const existingPending = await db
        .select({ id: approvalRequests.id })
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.requestType, 'PAYMENT_REVERSAL'),
            eq(approvalRequests.entityId, String(paymentId)),
            eq(approvalRequests.status, 'PENDING')
          )
        )
        .limit(1);
      if (existingPending.length > 0) {
        return res.status(409).json({ error: 'A reversal request is already pending approval for this payment.' });
      }

      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestType: 'PAYMENT_REVERSAL',
          entityType: 'PAYMENT',
          entityId: String(paymentId),
          payload: {
            paymentReference: existing.paymentReference,
            amountEtb: existing.amountEtb,
            regionId: cargo.loadingRegionId,
          },
          reason,
          status: 'PENDING',
          requestedByUid: actor.uid,
        })
        .returning();

      await recordAuditEvent({
        actor,
        action: 'PAYMENT_REVERSAL_REQUESTED',
        entityType: 'PAYMENT',
        entityId: existing.paymentReference,
        reason,
      });

      res.status(201).json({ approval });
    } catch (err) {
      console.error('Reversal request error:', err);
      res.status(500).json({ error: 'Unable to request payment reversal.' });
    }
  }
);

// ============================================================
// APPROVALS (MAKER-CHECKER), GEOGRAPHY, USERS, AUDIT, REPORTS
// ============================================================

apiRouter.get(
  '/approvals',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'FEDERAL_OFFICER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const rows = await db.select().from(approvalRequests).orderBy(desc(approvalRequests.createdAt));

      if (actor.roleCode === 'REGIONAL_ADMIN') {
        const filtered = rows.filter((a) => {
          const payloadRegion = typeof a.payload?.regionId === 'number' ? a.payload.regionId : null;
          return Boolean(actor.assignedRegionId && payloadRegion === actor.assignedRegionId);
        });
        return res.json({ approvals: filtered });
      }

      res.json({ approvals: rows });
    } catch (err) {
      console.error('Approvals fetch error:', err);
      res.status(500).json({ error: 'Unable to fetch approval requests.' });
    }
  }
);

apiRouter.post(
  '/approvals/:id/decide',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const approvalId = Number(req.params.id);
      const decision = String(req.body?.decision || '').toUpperCase();
      const reviewNote = String(req.body?.reviewNote || '').trim();

      if (!['APPROVED', 'REJECTED'].includes(decision)) {
        return res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
      }

      const [approval] = await db.select().from(approvalRequests).where(eq(approvalRequests.id, approvalId)).limit(1);
      if (!approval) {
        return res.status(404).json({ error: 'Approval request not found.' });
      }
      if (approval.status !== 'PENDING') {
        return res.status(400).json({ error: 'Approval request has already been decided.' });
      }
      if (approval.requestedByUid === actor.uid) {
        return res.status(403).json({
          error: 'Maker-checker violation: you cannot approve or reject your own request.',
        });
      }

      // Enforce regional boundary for REGIONAL_ADMIN decisions
      if (actor.roleCode === 'REGIONAL_ADMIN') {
        if (!actor.assignedRegionId) {
          return res.status(403).json({ error: 'Forbidden: unassigned Regional Administrator cannot decide approvals.' });
        }
        if (approval.requestType === 'TARIFF_ACTIVATION') {
          const [sched] = await db.select().from(feeSchedules).where(eq(feeSchedules.id, Number(approval.entityId))).limit(1);
          if (!sched || sched.regionId !== actor.assignedRegionId) {
            return res.status(403).json({ error: 'Forbidden: national or out-of-region tariffs require Federal Super Admin approval.' });
          }
        } else if (approval.requestType === 'PAYMENT_REVERSAL') {
          const [pay] = await db.select().from(payments).where(eq(payments.id, Number(approval.entityId))).limit(1);
          const [cargo] = pay ? await db.select().from(cargoMovements).where(eq(cargoMovements.id, pay.cargoMovementId)).limit(1) : [null];
          if (!cargo || cargo.loadingRegionId !== actor.assignedRegionId) {
            return res.status(403).json({ error: 'Forbidden: payment reversal belongs to another region.' });
          }
        } else if (approval.requestType === 'CARGO_CORRECTION') {
          const [cargo] = await db.select().from(cargoMovements).where(eq(cargoMovements.id, Number(approval.entityId))).limit(1);
          if (!cargo || cargo.loadingRegionId !== actor.assignedRegionId) {
            return res.status(403).json({ error: 'Forbidden: cargo correction belongs to another region.' });
          }
        } else {
          return res.status(403).json({ error: 'Forbidden: approval type requires Federal Super Administrator.' });
        }
      }

      await db.transaction(async (tx) => {
        const updatedApproval = await tx
          .update(approvalRequests)
          .set({
            status: decision,
            reviewedByUid: actor.uid,
            reviewNote: reviewNote || decision,
            reviewedAt: new Date(),
          })
          .where(and(eq(approvalRequests.id, approvalId), eq(approvalRequests.status, 'PENDING')))
          .returning();

        if (updatedApproval.length === 0) {
          throw new Error('APPROVAL_CONFLICT');
        }

        if (approval.requestType === 'TARIFF_ACTIVATION') {
          await tx
            .update(feeSchedules)
            .set({
              approvalStatus: decision,
              approvedByUid: decision === 'APPROVED' ? actor.uid : null,
            })
            .where(eq(feeSchedules.id, Number(approval.entityId)));
        } else if (approval.requestType === 'PAYMENT_REVERSAL' && decision === 'APPROVED') {
          const [pay] = await tx
            .update(payments)
            .set({ status: 'REVERSED', reversalReason: approval.reason, updatedAt: new Date() })
            .where(eq(payments.id, Number(approval.entityId)))
            .returning();
          if (pay) {
            await tx
              .update(cargoMovements)
              .set({ paymentStatus: 'REVERSED', updatedAt: new Date() })
              .where(eq(cargoMovements.id, pay.cargoMovementId));
          }
        } else if (approval.requestType === 'CARGO_CORRECTION' && decision === 'APPROVED') {
          const payload = approval.payload as {
            description?: string;
            weight?: number;
            weightKg?: number;
            packageCount?: number;
          };
          const [cargo] = await tx.select().from(cargoMovements).where(eq(cargoMovements.id, Number(approval.entityId))).limit(1);
          if (cargo) {
            await tx
              .update(cargoMovements)
              .set({
                description: payload.description ?? cargo.description,
                quantity: payload.weight !== undefined ? Number(payload.weight).toFixed(2) : cargo.quantity,
                weightKg: payload.weightKg !== undefined ? Number(payload.weightKg).toFixed(2) : cargo.weightKg,
                packageCount: payload.packageCount ?? cargo.packageCount,
                correctionReason: approval.reason,
                updatedAt: new Date(),
              })
              .where(eq(cargoMovements.id, cargo.id));
          }
        }
      });

      await recordAuditEvent({
        actor,
        action: `MAKER_CHECKER_${decision}`,
        entityType: approval.entityType,
        entityId: approval.entityId,
        newValue: { decision, reviewNote },
        reason: reviewNote || approval.reason,
      });

      res.json({ status: decision });
    } catch (err) {
      if (err instanceof Error && err.message === 'APPROVAL_CONFLICT') {
        return res.status(409).json({ error: 'Approval request was already decided concurrently.' });
      }
      console.error('Approval decision error:', err);
      res.status(500).json({ error: 'Unable to process approval decision.' });
    }
  }
);

apiRouter.get(
  '/admin/users',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'AUDITOR'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const [userRows, roleRows] = await Promise.all([
        actor.roleCode === 'REGIONAL_ADMIN'
          ? actor.assignedRegionId
            ? db.select().from(users).where(eq(users.assignedRegionId, actor.assignedRegionId)).orderBy(desc(users.createdAt))
            : Promise.resolve([])
          : db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(roles),
      ]);
      res.json({ users: userRows, roles: roleRows });
    } catch (err) {
      console.error('Users fetch error:', err);
      res.status(500).json({ error: 'Unable to load users.' });
    }
  }
);

apiRouter.patch('/admin/users/:id', requireAuth, requireRoles('FEDERAL_SUPER_ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const userId = Number(req.params.id);
    const { roleCode, assignedRegionId, assignedZoneId, assignedWoredaId, assignedStationId, status, institutionName, phone } =
      req.body ?? {};

    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (roleCode !== undefined) {
      const [roleExists] = await db.select().from(roles).where(eq(roles.code, String(roleCode))).limit(1);
      if (!roleExists) {
        return res.status(400).json({ error: 'Invalid RBAC role code.' });
      }
    }
    if (status !== undefined && !['ACTIVE', 'SUSPENDED'].includes(String(status))) {
      return res.status(400).json({ error: 'Status must be ACTIVE or SUSPENDED.' });
    }
    if (phone && !validateEthiopianPhone(String(phone))) {
      return res.status(400).json({ error: 'Invalid Ethiopian phone number format.' });
    }

    // Prevent removing or suspending the last active Federal Super Administrator
    const nextRole = roleCode ?? existing.roleCode;
    const nextStatus = status ?? existing.status;
    if (existing.roleCode === 'FEDERAL_SUPER_ADMIN' && (nextRole !== 'FEDERAL_SUPER_ADMIN' || nextStatus !== 'ACTIVE')) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(and(eq(users.roleCode, 'FEDERAL_SUPER_ADMIN'), eq(users.status, 'ACTIVE')));
      if (count <= 1) {
        return res.status(409).json({ error: 'Cannot demote or suspend the sole active Federal Super Administrator.' });
      }
    }

    const [updated] = await db
      .update(users)
      .set({
        roleCode: nextRole,
        assignedRegionId: assignedRegionId !== undefined ? assignedRegionId : existing.assignedRegionId,
        assignedZoneId: assignedZoneId !== undefined ? assignedZoneId : existing.assignedZoneId,
        assignedWoredaId: assignedWoredaId !== undefined ? assignedWoredaId : existing.assignedWoredaId,
        assignedStationId: assignedStationId !== undefined ? assignedStationId : existing.assignedStationId,
        status: nextStatus,
        institutionName: institutionName !== undefined ? institutionName : existing.institutionName,
        phone: phone !== undefined ? phone : existing.phone,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    await recordAuditEvent({
      actor,
      action: 'USER_PERMISSION_UPDATED',
      entityType: 'USER',
      entityId: existing.email,
      previousValue: {
        roleCode: existing.roleCode,
        assignedRegionId: existing.assignedRegionId,
        assignedZoneId: existing.assignedZoneId,
        assignedWoredaId: existing.assignedWoredaId,
        assignedStationId: existing.assignedStationId,
        status: existing.status,
      },
      newValue: {
        roleCode: updated.roleCode,
        assignedRegionId: updated.assignedRegionId,
        assignedZoneId: updated.assignedZoneId,
        assignedWoredaId: updated.assignedWoredaId,
        assignedStationId: updated.assignedStationId,
        status: updated.status,
      },
    });

    res.json({ user: updated });
  } catch (err) {
    console.error('User update error:', err);
    res.status(500).json({ error: 'Unable to update user role assignment.' });
  }
});

apiRouter.post('/geography/stations', requireAuth, requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const body = req.body ?? {};
    const name = String(body.name || '').trim();
    const regionId = Number(body.regionId);
    const zoneId = Number(body.zoneId);
    const woredaId = Number(body.woredaId);
    const address = String(body.address || '').trim();
    const latitude = Number(body.latitude || 9.0);
    const longitude = Number(body.longitude || 38.75);

    if (!name || !regionId || !zoneId || !woredaId || !address) {
      return res.status(400).json({ error: 'Station name, region, zone, woreda, and address are required.' });
    }
    if (!canAccessRegion(actor, regionId)) {
      return res.status(403).json({ error: 'Forbidden: cannot create stations outside your region.' });
    }

    const code = `STN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [station] = await db
      .insert(loadingStations)
      .values({ code, name, regionId, zoneId, woredaId, address, latitude, longitude, status: 'ACTIVE' })
      .returning();

    const verificationStatus = body.verifyImmediately ? 'VERIFIED' : 'UNDER_VERIFICATION';
    const isPubliclyVisible = Boolean(body.isPubliclyVisible && body.verifyImmediately);
    await db.insert(loadingPointDetails).values({
      code: `LPD-${station.code}`,
      stationId: station.id,
      name: station.name,
      localName: body.localName ? String(body.localName).trim() : null,
      neighborhoodOrTera: body.neighborhoodOrTera ? String(body.neighborhoodOrTera).trim() : null,
      city: body.city ? String(body.city).trim() : 'Addis Ababa',
      regionId,
      zoneId,
      woredaId,
      pointCategory: 'LOADING_STATION',
      address,
      directionsText: body.directionsText ? String(body.directionsText).trim() : null,
      latitude,
      longitude,
      publicContactPhone: body.publicContactPhone ? String(body.publicContactPhone).trim() : null,
      publicContactApproved: Boolean(body.publicContactApproved),
      operatingHoursText: body.operatingHoursText ? String(body.operatingHoursText).trim() : null,
      operationalStatus: verificationStatus === 'VERIFIED' ? 'OPEN' : 'UNDER_VERIFICATION',
      verificationStatus,
      isPubliclyVisible,
      merchantInstructions: 'Take your goods to this verified loading location.',
      responsibleOfficerUid: actor.uid,
      verifiedByUid: verificationStatus === 'VERIFIED' ? actor.uid : null,
      verifiedAt: verificationStatus === 'VERIFIED' ? new Date() : null,
    });

    await recordAuditEvent({
      actor,
      action: 'LOADING_STATION_CREATED',
      entityType: 'LOADING_STATION',
      entityId: station.code,
      newValue: { name, regionId, address, verificationStatus, isPubliclyVisible },
    });

    res.status(201).json({ station });
  } catch (err) {
    console.error('Station creation error:', err);
    res.status(500).json({ error: 'Unable to create loading station.' });
  }
});

// ============================================================
// OFFICER GEOGRAPHY, MERCATO MICRO-LOCATIONS & TRUCK ASSIGNMENTS
// ============================================================

apiRouter.get(
  '/geography/loading-points',
  requireAuth,
  requireRoles(
    'FEDERAL_SUPER_ADMIN',
    'FEDERAL_OFFICER',
    'REGIONAL_ADMIN',
    'REGIONAL_TRANSPORT_OFFICER',
    'ZONE_TRANSPORT_OFFICER',
    'WOREDA_TRANSPORT_OFFICER',
    'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER',
    'AUDITOR'
  ),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const [lpdRows, destRows, verifRows, activityRows] = await Promise.all([
        db.select().from(loadingPointDetails).orderBy(loadingPointDetails.name),
        db.select().from(freightDestinations).orderBy(freightDestinations.nameEn),
        db.select().from(mapVerificationRecords).orderBy(desc(mapVerificationRecords.createdAt)).limit(100),
        db.select().from(loadingActivityEvents).orderBy(desc(loadingActivityEvents.createdAt)).limit(50),
      ]);

      const scopedPoints = FEDERAL_ROLES.has(actor.roleCode)
        ? lpdRows
        : lpdRows.filter((p) => canAccessRegion(actor, p.regionId));

      res.json({
        loadingPoints: scopedPoints,
        destinations: destRows,
        verificationHistory: verifRows,
        activityEvents: activityRows,
      });
    } catch (err) {
      console.error('Officer loading points fetch error:', err);
      res.status(500).json({ error: 'Unable to load officer GIS points.' });
    }
  }
);

apiRouter.post(
  '/geography/destinations',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const nameEn = String(body.nameEn || '').trim();
      const nameAm = String(body.nameAm || nameEn).trim();
      const nameOm = String(body.nameOm || nameEn).trim();
      const regionId = Number(body.regionId);
      const corridorName = String(body.corridorName || '').trim();
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      const verificationStatus = String(body.verificationStatus || 'AWAITING_VERIFICATION').toUpperCase();

      if (!nameEn || !regionId || !corridorName || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return res.status(400).json({ error: 'Destination name, region, corridor, and valid coordinates are required.' });
      }
      if (!canAccessRegion(actor, regionId)) {
        return res.status(403).json({ error: 'Forbidden: cannot create destinations outside your region.' });
      }
      if (!['VERIFIED', 'AWAITING_VERIFICATION'].includes(verificationStatus)) {
        return res.status(400).json({ error: 'Invalid verificationStatus.' });
      }

      const slug = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const code = `DEST-${slug.toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const [created] = await db
        .insert(freightDestinations)
        .values({
          code,
          slug: `${slug}-${crypto.randomBytes(2).toString('hex')}`,
          nameEn,
          nameAm,
          nameOm,
          regionId,
          zoneId: body.zoneId ? Number(body.zoneId) : null,
          woredaId: body.woredaId ? Number(body.woredaId) : null,
          corridorName,
          latitude,
          longitude,
          verificationStatus,
          isPubliclyVisible: body.isPubliclyVisible !== false,
          operationalNotes: body.operationalNotes ? String(body.operationalNotes).trim() : null,
          verifiedByUid: verificationStatus === 'VERIFIED' ? actor.uid : null,
          verifiedAt: verificationStatus === 'VERIFIED' ? new Date() : null,
        })
        .returning();

      await db.insert(mapVerificationRecords).values({
        entityType: 'DESTINATION',
        entityId: created.id,
        action: verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'SUBMITTED',
        previousState: null,
        newState: verificationStatus,
        fieldNotes: created.operationalNotes,
        officerUid: actor.uid,
      });

      await recordAuditEvent({
        actor,
        action: 'DESTINATION_CREATED',
        entityType: 'FREIGHT_DESTINATION',
        entityId: created.code,
        newValue: { nameEn, verificationStatus, corridorName },
      });

      res.status(201).json({ destination: created });
    } catch (err) {
      console.error('Destination creation error:', err);
      res.status(500).json({ error: 'Unable to create freight destination.' });
    }
  }
);

apiRouter.patch(
  '/geography/destinations/:id',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(freightDestinations).where(eq(freightDestinations.id, id)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Destination not found.' });
      }
      if (!canAccessRegion(actor, existing.regionId)) {
        return res.status(403).json({ error: 'Forbidden: destination is outside your region.' });
      }

      const body = req.body ?? {};
      const nextVerification = body.verificationStatus
        ? String(body.verificationStatus).toUpperCase()
        : existing.verificationStatus;
      if (!['VERIFIED', 'AWAITING_VERIFICATION'].includes(nextVerification)) {
        return res.status(400).json({ error: 'Invalid verificationStatus.' });
      }

      const [updated] = await db
        .update(freightDestinations)
        .set({
          verificationStatus: nextVerification,
          isPubliclyVisible: body.isPubliclyVisible !== undefined ? Boolean(body.isPubliclyVisible) : existing.isPubliclyVisible,
          operationalNotes: body.operationalNotes !== undefined ? String(body.operationalNotes).trim() : existing.operationalNotes,
          verifiedByUid: nextVerification === 'VERIFIED' ? actor.uid : existing.verifiedByUid,
          verifiedAt: nextVerification === 'VERIFIED' ? new Date() : existing.verifiedAt,
          updatedAt: new Date(),
        })
        .where(eq(freightDestinations.id, id))
        .returning();

      await db.insert(mapVerificationRecords).values({
        entityType: 'DESTINATION',
        entityId: id,
        action: nextVerification === 'VERIFIED' ? 'VERIFIED' : 'HELD_UNVERIFIED',
        previousState: existing.verificationStatus,
        newState: nextVerification,
        fieldNotes: updated.operationalNotes,
        officerUid: actor.uid,
      });

      await recordAuditEvent({
        actor,
        action: 'DESTINATION_UPDATED',
        entityType: 'FREIGHT_DESTINATION',
        entityId: existing.code,
        previousValue: { verificationStatus: existing.verificationStatus, isPubliclyVisible: existing.isPubliclyVisible },
        newValue: { verificationStatus: updated.verificationStatus, isPubliclyVisible: updated.isPubliclyVisible },
      });

      res.json({ destination: updated });
    } catch (err) {
      console.error('Destination update error:', err);
      res.status(500).json({ error: 'Unable to update destination.' });
    }
  }
);

apiRouter.post(
  '/geography/loading-points',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const name = String(body.name || '').trim();
      const regionId = Number(body.regionId);
      const address = String(body.address || '').trim();
      const latitude = Number(body.latitude);
      const longitude = Number(body.longitude);
      const pointCategory = String(body.pointCategory || 'LOADING_AREA').toUpperCase() as LoadingPointCategory;
      const validCats = [
        'LOADING_STATION',
        'TRUCK_PARKING',
        'LOADING_AREA',
        'UNLOADING_AREA',
        'WAREHOUSE',
        'DEPARTURE_GATE',
        'TRUCK_ROAD',
        'RESTRICTED_ZONE',
        'REFERENCE_LANDMARK',
      ];

      if (!name || !regionId || !address || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return res.status(400).json({ error: 'Point name, region, address, and valid coordinates are required.' });
      }
      if (!validCats.includes(pointCategory)) {
        return res.status(400).json({ error: 'Unsupported loading point category.' });
      }
      if (!canAccessRegion(actor, regionId)) {
        return res.status(403).json({ error: 'Forbidden: cannot map loading points outside your jurisdiction.' });
      }

      const canVerifyDirectly = actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN';
      const requestedVerified = Boolean(body.verifyImmediately) && canVerifyDirectly;
      const verificationStatus = requestedVerified ? 'VERIFIED' : 'UNDER_VERIFICATION';
      const isPubliclyVisible = requestedVerified && Boolean(body.isPubliclyVisible);
      const operationalStatus = requestedVerified ? 'OPEN' : 'UNDER_VERIFICATION';
      const code = `LPD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      let linkedStationId: number | null = null;
      if (pointCategory === 'LOADING_STATION' && requestedVerified && body.zoneId && body.woredaId) {
        const [stn] = await db
          .insert(loadingStations)
          .values({
            code: `STN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            name,
            regionId,
            zoneId: Number(body.zoneId),
            woredaId: Number(body.woredaId),
            address,
            latitude,
            longitude,
            status: 'ACTIVE',
          })
          .returning();
        linkedStationId = stn.id;
      }

      const [created] = await db
        .insert(loadingPointDetails)
        .values({
          code,
          stationId: linkedStationId,
          name,
          localName: body.localName ? String(body.localName).trim() : null,
          neighborhoodOrTera: body.neighborhoodOrTera ? String(body.neighborhoodOrTera).trim() : null,
          city: body.city ? String(body.city).trim() : 'Addis Ababa',
          subCity: body.subCity ? String(body.subCity).trim() : null,
          woredaName: body.woredaName ? String(body.woredaName).trim() : null,
          kebele: body.kebele ? String(body.kebele).trim() : null,
          regionId,
          zoneId: body.zoneId ? Number(body.zoneId) : null,
          woredaId: body.woredaId ? Number(body.woredaId) : null,
          pointCategory,
          address,
          directionsText: body.directionsText ? String(body.directionsText).trim() : null,
          latitude,
          longitude,
          geometryJson: Array.isArray(body.geometryJson) ? body.geometryJson : null,
          publicContactPhone: body.publicContactPhone ? String(body.publicContactPhone).trim() : null,
          publicContactApproved: Boolean(body.publicContactApproved),
          operatingHoursText: body.operatingHoursText ? String(body.operatingHoursText).trim() : null,
          operationalStatus,
          verificationStatus,
          isPubliclyVisible,
          merchantInstructions: body.merchantInstructions ? String(body.merchantInstructions).trim() : null,
          responsibleOfficerUid: actor.uid,
          verifiedByUid: requestedVerified ? actor.uid : null,
          verifiedAt: requestedVerified ? new Date() : null,
          lastStatusNote: body.lastStatusNote ? String(body.lastStatusNote).trim() : null,
        })
        .returning();

      await db.insert(mapVerificationRecords).values({
        entityType: 'LOADING_POINT',
        entityId: created.id,
        action: requestedVerified ? 'VERIFIED' : 'SUBMITTED',
        previousState: null,
        newState: verificationStatus,
        fieldNotes: body.lastStatusNote ? String(body.lastStatusNote).trim() : `${pointCategory} mapped`,
        officerUid: actor.uid,
      });

      await recordAuditEvent({
        actor,
        action: 'LOADING_POINT_MAPPED',
        entityType: 'LOADING_POINT',
        entityId: created.code,
        newValue: { name, pointCategory, verificationStatus, isPubliclyVisible, latitude, longitude },
      });

      res.status(201).json({ loadingPoint: created });
    } catch (err) {
      console.error('Loading point creation error:', err);
      res.status(500).json({ error: 'Unable to save loading point.' });
    }
  }
);

apiRouter.patch(
  '/geography/loading-points/:id',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const [existing] = await db.select().from(loadingPointDetails).where(eq(loadingPointDetails.id, id)).limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Loading point not found.' });
      }
      if (!canAccessRegion(actor, existing.regionId)) {
        return res.status(403).json({ error: 'Forbidden: loading point is outside your regional jurisdiction.' });
      }
      if (STATION_ROLES.has(actor.roleCode) && existing.stationId && actor.assignedStationId !== existing.stationId) {
        return res.status(403).json({ error: 'Forbidden: station admin may only update their assigned station.' });
      }

      const body = req.body ?? {};
      const nextOpStatus = body.operationalStatus
        ? (String(body.operationalStatus).toUpperCase() as StationOperationalStatus)
        : (existing.operationalStatus as StationOperationalStatus);
      if (!isValidStationOperationalStatus(nextOpStatus)) {
        return res.status(400).json({ error: 'Invalid station operational status.' });
      }

      const isVerificationOrVisibilityChange =
        (body.verificationStatus !== undefined && body.verificationStatus !== existing.verificationStatus) ||
        (body.isPubliclyVisible !== undefined && Boolean(body.isPubliclyVisible) !== existing.isPubliclyVisible);

      if (isVerificationOrVisibilityChange && !['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'].includes(actor.roleCode)) {
        return res.status(403).json({
          error: 'Forbidden: only Federal Super Admin or Regional Admin can verify or publish loading points.',
        });
      }

      const nextVerification = body.verificationStatus
        ? String(body.verificationStatus).toUpperCase()
        : existing.verificationStatus;
      if (!['VERIFIED', 'UNDER_VERIFICATION', 'UNVERIFIED', 'REJECTED'].includes(nextVerification)) {
        return res.status(400).json({ error: 'Invalid verificationStatus.' });
      }

      const nextPublic =
        body.isPubliclyVisible !== undefined ? Boolean(body.isPubliclyVisible) : existing.isPubliclyVisible;
      if (nextPublic && nextVerification !== 'VERIFIED') {
        return res.status(400).json({
          error: 'Unverified loading points cannot be made publicly visible until explicitly verified.',
        });
      }

      const [updated] = await db
        .update(loadingPointDetails)
        .set({
          operationalStatus: nextOpStatus,
          verificationStatus: nextVerification,
          isPubliclyVisible: nextPublic,
          operatingHoursText:
            body.operatingHoursText !== undefined ? String(body.operatingHoursText).trim() : existing.operatingHoursText,
          directionsText: body.directionsText !== undefined ? String(body.directionsText).trim() : existing.directionsText,
          publicContactPhone:
            body.publicContactPhone !== undefined ? String(body.publicContactPhone).trim() : existing.publicContactPhone,
          publicContactApproved:
            body.publicContactApproved !== undefined ? Boolean(body.publicContactApproved) : existing.publicContactApproved,
          lastStatusNote: body.lastStatusNote !== undefined ? String(body.lastStatusNote).trim() : existing.lastStatusNote,
          verifiedByUid: nextVerification === 'VERIFIED' ? actor.uid : existing.verifiedByUid,
          verifiedAt: nextVerification === 'VERIFIED' && existing.verificationStatus !== 'VERIFIED' ? new Date() : existing.verifiedAt,
          updatedAt: new Date(),
        })
        .where(eq(loadingPointDetails.id, id))
        .returning();

      if (nextOpStatus !== existing.operationalStatus) {
        await db.insert(loadingActivityEvents).values({
          stationId: existing.stationId,
          loadingPointId: existing.id,
          activityType: 'STATION_STATUS_CHANGE',
          previousStatus: existing.operationalStatus,
          newStatus: nextOpStatus,
          note: updated.lastStatusNote || `Status updated to ${nextOpStatus}`,
          actorUid: actor.uid,
        });
      }

      if (isVerificationOrVisibilityChange) {
        await db.insert(mapVerificationRecords).values({
          entityType: 'LOADING_POINT',
          entityId: id,
          action: nextVerification === 'VERIFIED' ? (nextPublic ? 'PUBLISHED' : 'VERIFIED') : 'HELD_UNVERIFIED',
          previousState: `${existing.verificationStatus}/${existing.isPubliclyVisible ? 'PUBLIC' : 'HIDDEN'}`,
          newState: `${nextVerification}/${nextPublic ? 'PUBLIC' : 'HIDDEN'}`,
          fieldNotes: updated.lastStatusNote,
          officerUid: actor.uid,
        });
      }

      await recordAuditEvent({
        actor,
        action: 'LOADING_POINT_UPDATED',
        entityType: 'LOADING_POINT',
        entityId: existing.code,
        previousValue: {
          operationalStatus: existing.operationalStatus,
          verificationStatus: existing.verificationStatus,
          isPubliclyVisible: existing.isPubliclyVisible,
        },
        newValue: {
          operationalStatus: updated.operationalStatus,
          verificationStatus: updated.verificationStatus,
          isPubliclyVisible: updated.isPubliclyVisible,
        },
        reason: updated.lastStatusNote || undefined,
      });

      res.json({ loadingPoint: updated });
    } catch (err) {
      console.error('Loading point update error:', err);
      res.status(500).json({ error: 'Unable to update loading point.' });
    }
  }
);

apiRouter.get('/fleet/assignments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    if (actor.roleCode === 'CARGO_OWNER') {
      return res.status(403).json({ error: 'Forbidden: use public destination discovery for vehicle availability.' });
    }

    const [{ actorDriverIds, actorVehicleIds }, assignRows, vehRows, destRows, stnRows, jrnRows, drvRows] =
      await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(vehicleDestinationAssignments).orderBy(desc(vehicleDestinationAssignments.updatedAt)),
        db.select().from(vehicles),
        db.select().from(freightDestinations),
        db.select().from(loadingStations),
        db.select().from(journeys),
        db.select().from(drivers),
      ]);

    const vehById = new Map(vehRows.map((v) => [v.id, v]));
    const destById = new Map(destRows.map((d) => [d.id, d]));
    const stnById = new Map(stnRows.map((s) => [s.id, s]));
    const jrnById = new Map(jrnRows.map((j) => [j.id, j]));

    const visible = assignRows.filter((a) => {
      if (FEDERAL_ROLES.has(actor.roleCode)) return true;
      const stn = stnById.get(a.loadingStationId);
      if (REGIONAL_ROLES.has(actor.roleCode)) {
        return Boolean(actor.assignedRegionId && stn?.regionId === actor.assignedRegionId);
      }
      if (STATION_ROLES.has(actor.roleCode)) {
        return Boolean(actor.assignedStationId && a.loadingStationId === actor.assignedStationId);
      }
      if (actor.roleCode === 'TRANSPORT_OPERATOR') {
        return actorVehicleIds.has(a.vehicleId);
      }
      if (actor.roleCode === 'DRIVER') {
        return drvRows.some((d) => actorDriverIds.has(d.id) && d.assignedVehicleId === a.vehicleId);
      }
      return Boolean(actor.assignedRegionId && stn?.regionId === actor.assignedRegionId);
    });

    const enriched = visible.map((a) => {
      const veh = vehById.get(a.vehicleId);
      const dest = destById.get(a.destinationId);
      const stn = stnById.get(a.loadingStationId);
      const jrn = a.journeyId ? jrnById.get(a.journeyId) : undefined;
      return {
        ...a,
        plateNumber: veh?.plateNumber ?? '',
        vehicleType: veh ? `${veh.manufacturer} ${veh.vehicleType}` : '',
        capacityKg: veh ? Number(veh.capacityKg) : 0,
        availableCapacityKg: a.availableCapacityKg != null ? Number(a.availableCapacityKg) : null,
        destinationName: dest?.nameEn ?? '',
        destinationSlug: dest?.slug ?? '',
        loadingStationName: stn?.name ?? '',
        loadingStationCode: stn?.code ?? '',
        journeyCode: jrn?.journeyCode ?? null,
        journeyStatus: jrn?.status ?? null,
        mapStatus: derivePublicMapVehicleStatus(a.truckStatus, jrn?.status ?? null),
      };
    });

    res.json({ assignments: enriched });
  } catch (err) {
    console.error('Assignments fetch error:', err);
    res.status(500).json({ error: 'Unable to load vehicle destination assignments.' });
  }
});

apiRouter.post(
  '/fleet/assignments',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'),
  requirePermissions('CREATE'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const body = req.body ?? {};
      const vehicleId = Number(body.vehicleId);
      const destinationId = Number(body.destinationId);
      const loadingStationId = Number(body.loadingStationId);
      const truckStatus = String(body.truckStatus || 'WAITING_FOR_CARGO').toUpperCase() as TruckLoadingStatus;
      const availableCapacityKg =
        body.availableCapacityKg !== undefined && body.availableCapacityKg !== null && body.availableCapacityKg !== ''
          ? Number(body.availableCapacityKg)
          : null;
      const scheduledDepartureAt = body.scheduledDepartureAt ? new Date(body.scheduledDepartureAt) : null;
      const confirmedDeparture = Boolean(body.confirmedDeparture && scheduledDepartureAt);
      const journeyId = body.journeyId ? Number(body.journeyId) : null;
      const isPubliclyVisible = body.isPubliclyVisible !== false;

      if (!vehicleId || !destinationId || !loadingStationId) {
        return res.status(400).json({ error: 'Vehicle, destination, and loading station are required.' });
      }
      if (!isValidTruckLoadingStatus(truckStatus)) {
        return res.status(400).json({ error: 'Unsupported truck loading status.' });
      }
      if (availableCapacityKg !== null && (!Number.isFinite(availableCapacityKg) || availableCapacityKg < 0)) {
        return res.status(400).json({ error: 'Available capacity must be zero or positive when specified.' });
      }

      const [[veh], [dest], [stn]] = await Promise.all([
        db.select().from(vehicles).where(eq(vehicles.id, vehicleId)).limit(1),
        db.select().from(freightDestinations).where(eq(freightDestinations.id, destinationId)).limit(1),
        db.select().from(loadingStations).where(eq(loadingStations.id, loadingStationId)).limit(1),
      ]);

      if (!veh || !dest || !stn) {
        return res.status(404).json({ error: 'Selected vehicle, destination, or loading station was not found.' });
      }
      if (!canAccessRegion(actor, stn.regionId)) {
        return res.status(403).json({ error: 'Forbidden: loading station is outside your regional jurisdiction.' });
      }
      if (STATION_ROLES.has(actor.roleCode) && actor.assignedStationId !== stn.id) {
        return res.status(403).json({ error: 'Forbidden: station officers may only assign trucks at their assigned station.' });
      }

      const [saved] = await db
        .insert(vehicleDestinationAssignments)
        .values({
          vehicleId,
          destinationId,
          loadingStationId,
          journeyId,
          truckStatus,
          availableCapacityKg: availableCapacityKg !== null ? availableCapacityKg.toFixed(2) : null,
          scheduledDepartureAt,
          confirmedDeparture,
          publicNotes: body.publicNotes ? String(body.publicNotes).trim() : null,
          isPubliclyVisible,
          isDemo: Boolean(veh.isDemo || body.isDemo),
          updatedByUid: actor.uid,
        })
        .onConflictDoUpdate({
          target: [
            vehicleDestinationAssignments.vehicleId,
            vehicleDestinationAssignments.destinationId,
            vehicleDestinationAssignments.loadingStationId,
          ],
          set: {
            journeyId,
            truckStatus,
            availableCapacityKg: availableCapacityKg !== null ? availableCapacityKg.toFixed(2) : null,
            scheduledDepartureAt,
            confirmedDeparture,
            publicNotes: body.publicNotes ? String(body.publicNotes).trim() : null,
            isPubliclyVisible,
            updatedByUid: actor.uid,
            updatedAt: new Date(),
          },
        })
        .returning();

      await db.insert(loadingActivityEvents).values({
        stationId: stn.id,
        vehicleId: veh.id,
        assignmentId: saved.id,
        activityType: 'TRUCK_ASSIGNED',
        previousStatus: null,
        newStatus: truckStatus,
        note: `${veh.plateNumber} assigned to ${dest.nameEn} at ${stn.name}`,
        actorUid: actor.uid,
      });

      await recordAuditEvent({
        actor,
        action: 'VEHICLE_DESTINATION_ASSIGNED',
        entityType: 'VEHICLE_ASSIGNMENT',
        entityId: `${veh.plateNumber}->${dest.code}`,
        newValue: { truckStatus, loadingStationId: stn.code, confirmedDeparture, isPubliclyVisible },
      });

      res.status(201).json({ assignment: saved });
    } catch (err) {
      console.error('Assignment creation error:', err);
      res.status(500).json({ error: 'Unable to save vehicle destination assignment.' });
    }
  }
);

apiRouter.patch(
  '/fleet/assignments/:id',
  requireAuth,
  requireRoles(
    'FEDERAL_SUPER_ADMIN',
    'REGIONAL_ADMIN',
    'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER',
    'DRIVER'
  ),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const id = Number(req.params.id);
      const [existing] = await db
        .select()
        .from(vehicleDestinationAssignments)
        .where(eq(vehicleDestinationAssignments.id, id))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'Vehicle assignment not found.' });
      }

      const [{ actorDriverIds }, [stn], [veh], drvRows] = await Promise.all([
        resolveExternalActorLinks(actor),
        db.select().from(loadingStations).where(eq(loadingStations.id, existing.loadingStationId)).limit(1),
        db.select().from(vehicles).where(eq(vehicles.id, existing.vehicleId)).limit(1),
        actor.roleCode === 'DRIVER' ? db.select().from(drivers) : Promise.resolve([]),
      ]);

      if (!stn || !veh) {
        return res.status(404).json({ error: 'Linked station or vehicle not found.' });
      }

      if (actor.roleCode === 'DRIVER') {
        const assignedToDriver = drvRows.some((d) => actorDriverIds.has(d.id) && d.assignedVehicleId === veh.id);
        if (!assignedToDriver) {
          return res.status(403).json({ error: 'Forbidden: driver can only update their assigned vehicle.' });
        }
      } else {
        if (!canAccessRegion(actor, stn.regionId)) {
          return res.status(403).json({ error: 'Forbidden: station is outside your jurisdiction.' });
        }
        if (STATION_ROLES.has(actor.roleCode) && actor.assignedStationId !== stn.id) {
          return res.status(403).json({ error: 'Forbidden: station officer may only update assignments at their assigned station.' });
        }
      }

      const body = req.body ?? {};
      const nextStatus = body.truckStatus
        ? (String(body.truckStatus).toUpperCase() as TruckLoadingStatus)
        : (existing.truckStatus as TruckLoadingStatus);
      if (!isValidTruckLoadingStatus(nextStatus)) {
        return res.status(400).json({ error: 'Invalid truck loading status.' });
      }

      const nextAvailCap =
        body.availableCapacityKg === null
          ? null
          : body.availableCapacityKg !== undefined && body.availableCapacityKg !== ''
            ? Number(body.availableCapacityKg).toFixed(2)
            : existing.availableCapacityKg;

      const nextSched =
        body.scheduledDepartureAt !== undefined
          ? body.scheduledDepartureAt
            ? new Date(body.scheduledDepartureAt)
            : null
          : existing.scheduledDepartureAt;

      const [updated] = await db
        .update(vehicleDestinationAssignments)
        .set({
          truckStatus: nextStatus,
          availableCapacityKg: nextAvailCap,
          scheduledDepartureAt: nextSched,
          confirmedDeparture:
            body.confirmedDeparture !== undefined ? Boolean(body.confirmedDeparture && nextSched) : existing.confirmedDeparture,
          journeyId: body.journeyId !== undefined ? (body.journeyId ? Number(body.journeyId) : null) : existing.journeyId,
          isPubliclyVisible:
            body.isPubliclyVisible !== undefined ? Boolean(body.isPubliclyVisible) : existing.isPubliclyVisible,
          publicNotes: body.publicNotes !== undefined ? String(body.publicNotes).trim() : existing.publicNotes,
          updatedByUid: actor.uid,
          updatedAt: new Date(),
        })
        .where(eq(vehicleDestinationAssignments.id, id))
        .returning();

      if (nextStatus !== existing.truckStatus) {
        await db.insert(loadingActivityEvents).values({
          stationId: stn.id,
          vehicleId: veh.id,
          assignmentId: id,
          activityType: nextStatus === 'DEPARTED' ? 'DEPARTURE_CONFIRMED' : 'TRUCK_STATUS_CHANGE',
          previousStatus: existing.truckStatus,
          newStatus: nextStatus,
          note: body.note ? String(body.note).trim() : `${veh.plateNumber} status updated to ${nextStatus}`,
          actorUid: actor.uid,
        });
      }

      await recordAuditEvent({
        actor,
        action: 'VEHICLE_ASSIGNMENT_UPDATED',
        entityType: 'VEHICLE_ASSIGNMENT',
        entityId: String(id),
        previousValue: { truckStatus: existing.truckStatus, journeyId: existing.journeyId },
        newValue: { truckStatus: updated.truckStatus, journeyId: updated.journeyId },
      });

      res.json({ assignment: updated });
    } catch (err) {
      console.error('Assignment update error:', err);
      res.status(500).json({ error: 'Unable to update vehicle assignment.' });
    }
  }
);

apiRouter.get(
  '/audit-logs',
  requireAuth,
  requireRoles('FEDERAL_SUPER_ADMIN', 'AUDITOR', 'REGIONAL_ADMIN', 'FEDERAL_OFFICER'),
  async (req: AuthRequest, res: Response) => {
    try {
      const actor = req.actor!;
      const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(150);

      if (actor.roleCode === 'REGIONAL_ADMIN') {
        if (!actor.assignedRegionId) {
          return res.json({ auditLogs: [] });
        }
        const regionUsers = await db
          .select({ uid: users.uid })
          .from(users)
          .where(eq(users.assignedRegionId, actor.assignedRegionId));
        const allowedUids = new Set(regionUsers.map((u) => u.uid));
        allowedUids.add(actor.uid);
        return res.json({ auditLogs: logs.filter((l) => allowedUids.has(l.actorUid)) });
      }

      res.json({ auditLogs: logs });
    } catch (err) {
      console.error('Audit logs fetch error:', err);
      res.status(500).json({ error: 'Unable to fetch audit logs.' });
    }
  }
);

apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const rows = await db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(50);
    const visible = rows.filter((n) => {
      if (n.recipientUid && n.recipientUid === actor.uid) return true;
      if (actor.roleCode === 'FEDERAL_SUPER_ADMIN') return true;
      if (n.targetRole && n.targetRole === actor.roleCode) {
        if (n.regionId && actor.assignedRegionId) return n.regionId === actor.assignedRegionId;
        if (n.regionId && !actor.assignedRegionId && !FEDERAL_ROLES.has(actor.roleCode)) return false;
        return true;
      }
      return false;
    });
    res.json({ notifications: visible });
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.status(500).json({ error: 'Unable to fetch notifications.' });
  }
});

apiRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const id = Number(req.params.id);
    const [existing] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    const isOwner =
      (existing.recipientUid && existing.recipientUid === actor.uid) ||
      actor.roleCode === 'FEDERAL_SUPER_ADMIN' ||
      (existing.targetRole === actor.roleCode && (!existing.regionId || existing.regionId === actor.assignedRegionId));
    if (!isOwner) {
      return res.status(403).json({ error: 'Forbidden: notification belongs to another user or region.' });
    }

    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Notification mark read error:', err);
    res.status(500).json({ error: 'Unable to update notification.' });
  }
});

apiRouter.get('/reports/export', requireAuth, requirePermissions('EXPORT'), async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    const [{ ownerIds, actorDriverIds, actorVehicleIds }, cargoRows, ownerRows, regRows, catRows] = await Promise.all([
      resolveExternalActorLinks(actor),
      db.select().from(cargoMovements).orderBy(desc(cargoMovements.createdAt)),
      db.select().from(cargoOwners),
      db.select().from(regions),
      db.select().from(cargoCategories),
    ]);
    const ownerMap = new Map(ownerRows.map((o) => [o.id, o.fullNameOrBusiness]));
    const ownerUidMap = new Map(ownerRows.map((o) => [o.id, o.ownerUserUid]));
    const regMap = new Map(regRows.map((r) => [r.id, r.nameEn]));
    const catMap = new Map(catRows.map((c) => [c.id, c.nameEn]));

    const allowed = cargoRows.filter((c) =>
      canAccessCargo(actor, c, {
        ownerUserUid: ownerUidMap.get(c.cargoOwnerId) ?? (ownerIds.has(c.cargoOwnerId) ? actor.uid : null),
        actorDriverIds,
        actorVehicleIds,
      })
    );

    const header = [
      'CargoMovementID',
      'Environment',
      'CargoOwner',
      'Category',
      'WeightKG',
      'OriginRegion',
      'DestinationRegion',
      'RegistrationStatus',
      'ApplicableFeeETB',
      'PaymentStatus',
      'CreatedAt',
    ].join(',');

    const lines = allowed.map((c) =>
      [
        c.cargoMovementId,
        c.isDemo ? 'DEMO' : 'PRODUCTION',
        `"${(ownerMap.get(c.cargoOwnerId) ?? '').replace(/"/g, '""')}"`,
        `"${(catMap.get(c.cargoCategoryId) ?? '').replace(/"/g, '""')}"`,
        c.weightKg,
        `"${regMap.get(c.loadingRegionId) ?? ''}"`,
        `"${regMap.get(c.destinationRegionId) ?? ''}"`,
        c.registrationStatus,
        c.applicableFeeEtb,
        c.paymentStatus,
        new Date(c.createdAt).toISOString(),
      ].join(',')
    );

    await recordAuditEvent({
      actor,
      action: 'CARGO_REPORT_EXPORTED',
      entityType: 'REPORT',
      entityId: 'CSV_EXPORT',
      newValue: { rowCount: lines.length },
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ethio-cargo-control-report.csv"');
    res.send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('CSV export error:', err);
    res.status(500).json({ error: 'Unable to export report.' });
  }
});

apiRouter.post('/demo/reset', requireAuth, requireRoles('FEDERAL_SUPER_ADMIN'), async (req: AuthRequest, res: Response) => {
  try {
    const actor = req.actor!;
    if (!demoDataEnabled()) {
      return res.status(403).json({ error: 'Demonstration reset is disabled on the live system.' });
    }
    await resetDemoData();
    await recordAuditEvent({
      actor,
      action: 'DEMO_ENVIRONMENT_RESET',
      entityType: 'SYSTEM',
      entityId: 'DEMO_ENVIRONMENT',
      reason: 'Administrator reset demonstration dataset (production records preserved).',
    });
    res.json({ ok: true, message: 'Demonstration records have been reset cleanly.' });
  } catch (err) {
    console.error('Demo reset error:', err);
    res.status(500).json({ error: 'Unable to reset demonstration data.' });
  }
});
