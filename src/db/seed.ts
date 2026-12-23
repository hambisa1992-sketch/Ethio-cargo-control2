import { demoDataEnabled } from '../lib/production.ts';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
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
  vehicleDestinationAssignments,
  vehicleLocationEvents,
  vehicles,
  woredas,
  zones,
} from '../db/schema.ts';

let bootstrapPromise: Promise<void> | null = null;

export const PLATFORM_ROLES = [
  {
    code: 'FEDERAL_SUPER_ADMIN',
    name: 'Federal Super Administrator',
    description: 'Full national oversight, maker-checker governance, and system configuration.',
    scopeLevel: 'FEDERAL',
    permissions: ['VIEW', 'CREATE', 'EDIT', 'VERIFY', 'APPROVE', 'CANCEL', 'RECONCILE', 'EXPORT', 'CONFIGURE'],
  },
  {
    code: 'FEDERAL_OFFICER',
    name: 'Federal Government Officer',
    description: 'National cargo intelligence, cross-regional monitoring, and consolidated reporting.',
    scopeLevel: 'FEDERAL',
    permissions: ['VIEW', 'VERIFY', 'EXPORT'],
  },
  {
    code: 'REGIONAL_ADMIN',
    name: 'Regional Administrator',
    description: 'Regional bureau administration, station oversight, and regional approvals.',
    scopeLevel: 'REGIONAL',
    permissions: ['VIEW', 'CREATE', 'EDIT', 'VERIFY', 'APPROVE', 'CANCEL', 'EXPORT'],
  },
  {
    code: 'REGIONAL_TRANSPORT_OFFICER',
    name: 'Regional Transport Officer',
    description: 'Regional freight monitoring, journey oversight, and regional reports.',
    scopeLevel: 'REGIONAL',
    permissions: ['VIEW', 'VERIFY', 'EXPORT'],
  },
  {
    code: 'ZONE_TRANSPORT_OFFICER',
    name: 'Zone Transport Officer',
    description: 'Zone-level cargo verification and checkpoint oversight.',
    scopeLevel: 'ZONE',
    permissions: ['VIEW', 'VERIFY', 'EXPORT'],
  },
  {
    code: 'WOREDA_TRANSPORT_OFFICER',
    name: 'Woreda Transport Officer',
    description: 'Woreda-level station monitoring and delivery verification.',
    scopeLevel: 'WOREDA',
    permissions: ['VIEW', 'VERIFY'],
  },
  {
    code: 'LOADING_STATION_ADMIN',
    name: 'Loading Station Administrator',
    description: 'Manages loading station operations, vehicles, journeys, and station officers.',
    scopeLevel: 'STATION',
    permissions: ['VIEW', 'CREATE', 'EDIT', 'VERIFY', 'CANCEL'],
  },
  {
    code: 'CARGO_REGISTRATION_OFFICER',
    name: 'Cargo Registration Officer',
    description: 'Registers merchants, cargo movements, weight verification, and QR receipts at assigned station.',
    scopeLevel: 'STATION',
    permissions: ['VIEW', 'CREATE', 'EDIT'],
  },
  {
    code: 'PAYMENT_RECONCILIATION_OFFICER',
    name: 'Payment Reconciliation Officer',
    description: 'Verifies bank/PSP references, reconciles receipts, and initiates reversal approvals.',
    scopeLevel: 'FEDERAL',
    permissions: ['VIEW', 'VERIFY', 'RECONCILE', 'EXPORT'],
  },
  {
    code: 'AUDITOR',
    name: 'Auditor',
    description: 'Read-only access to financial ledgers, audit logs, and compliance reports.',
    scopeLevel: 'FEDERAL',
    permissions: ['VIEW', 'EXPORT'],
  },
  {
    code: 'TRANSPORT_OPERATOR',
    name: 'Transport Operator',
    description: 'Views fleet vehicles, drivers, and assigned transport journeys.',
    scopeLevel: 'EXTERNAL',
    permissions: ['VIEW'],
  },
  {
    code: 'DRIVER',
    name: 'Driver',
    description: 'Views assigned active journeys and submits permitted location/arrival checkpoints.',
    scopeLevel: 'EXTERNAL',
    permissions: ['VIEW', 'CREATE'],
  },
  {
    code: 'CARGO_OWNER',
    name: 'Cargo Owner',
    description: 'Views only own registered cargo movements and digital receipts.',
    scopeLevel: 'EXTERNAL',
    permissions: ['VIEW'],
  },
];

export async function ensureBootstrapData(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = runBootstrap().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

async function runBootstrap(): Promise<void> {
  for (const role of PLATFORM_ROLES) {
    await db
      .insert(roles)
      .values(role)
      .onConflictDoUpdate({
        target: roles.code,
        set: {
          name: role.name,
          description: role.description,
          scopeLevel: role.scopeLevel,
          permissions: role.permissions,
        },
      });
  }

  const existingRegions = await db.select().from(regions).limit(1);
  if (existingRegions.length === 0) {
    await seedReferenceGeographyAndCategories();
    if (demoDataEnabled()) await seedDemoDataInternal();
  }
  await ensureMercatoReferenceData();
  await ensureDestinationAndMercatoMappingSeed();
}

async function ensureMercatoReferenceData(): Promise<void> {
  const [regAA] = await db.select().from(regions).where(eq(regions.code, 'AA')).limit(1);
  if (!regAA) return;

  await db
    .insert(zones)
    .values({
      regionId: regAA.id,
      code: 'AA-ADK',
      nameEn: 'Addis Ketema Sub-City (Mercato)',
      nameAm: 'አዲስ ከተማ ክ/ከተማ (መርካቶ)',
      nameOm: 'Kutaa Magaalaa Addis Katamaa (Markaatoo)',
    })
    .onConflictDoNothing();

  const [zoneMercato] = await db.select().from(zones).where(eq(zones.code, 'AA-ADK')).limit(1);
  if (!zoneMercato) return;

  await db
    .insert(woredas)
    .values({
      zoneId: zoneMercato.id,
      code: 'AA-ADK-01',
      nameEn: 'Mercato Commercial Woreda 01',
      nameAm: 'መርካቶ ንግድ ወረዳ 01',
      nameOm: 'Markaatoo Aanaa Daldalaa 01',
    })
    .onConflictDoNothing();

  const [woredaMercato] = await db.select().from(woredas).where(eq(woredas.code, 'AA-ADK-01')).limit(1);
  if (!woredaMercato) return;

  await db
    .insert(loadingStations)
    .values({
      code: 'STN-AA-MERCATO',
      name: 'Mercato Freight Consolidation Hub',
      regionId: regAA.id,
      zoneId: zoneMercato.id,
      woredaId: woredaMercato.id,
      address: 'Addis Ketema / Gojjam Ber Commercial Freight Zone, Mercato, Addis Ababa',
      latitude: 9.0318,
      longitude: 38.7382,
      status: 'ACTIVE',
      isDemo: false,
    })
    .onConflictDoNothing();

  await db
    .insert(checkpoints)
    .values({
      code: 'CHK-AA-MERCATO',
      name: 'Gojjam Ber / Mercato Freight Gate',
      corridorName: 'Mercato – Addis Ababa Inner Freight Ring',
      regionId: regAA.id,
      latitude: 9.0342,
      longitude: 38.7365,
      status: 'ACTIVE',
    })
    .onConflictDoNothing();
}

async function ensureDestinationAndMercatoMappingSeed(): Promise<void> {
  // 1. Ensure Benishangul-Gumuz (Asosa) & Harari (Harar) regions exist idempotently
  await db
    .insert(regions)
    .values([
      {
        code: 'BG',
        nameEn: 'Benishangul-Gumuz',
        nameAm: 'ቤኒሻንጉል ጉሙዝ',
        nameOm: 'Beenishaangul Gumuz',
        capitalCity: 'Asosa',
        latitude: 10.062,
        longitude: 34.531,
      },
      {
        code: 'HR',
        nameEn: 'Harari',
        nameAm: 'ሐረሪ',
        nameOm: 'Hararii',
        capitalCity: 'Harar',
        latitude: 9.3139,
        longitude: 42.1182,
      },
    ])
    .onConflictDoNothing();

  const allRegions = await db.select().from(regions);
  const regByCode = Object.fromEntries(allRegions.map((r) => [r.code, r]));

  // Ensure key destination zones & woredas exist idempotently
  const zoneSpecs = [
    { regionId: regByCode.BG?.id, code: 'BG-AS', nameEn: 'Asosa Zone', nameAm: 'አሶሳ ዞን', nameOm: 'Godina Asoosaa' },
    { regionId: regByCode.HR?.id, code: 'HR-CT', nameEn: 'Harar City', nameAm: 'ሐረር ከተማ', nameOm: 'Magaalaa Harar' },
    { regionId: regByCode.TG?.id, code: 'TG-MK', nameEn: 'Mekelle Special Zone', nameAm: 'መቀሌ', nameOm: 'Maqalee' },
    { regionId: regByCode.OR?.id, code: 'OR-JM', nameEn: 'Jimma Zone', nameAm: 'ጅማ ዞን', nameOm: 'Godina Jimmaa' },
    { regionId: regByCode.AM?.id, code: 'AM-GD', nameEn: 'Central Gondar Zone', nameAm: 'ማዕከላዊ ጎንደር', nameOm: 'Gondar Giddugaleessaa' },
    { regionId: regByCode.SM?.id, code: 'SM-JJ', nameEn: 'Fafan Zone (Jijiga)', nameAm: 'ፋፈን (ጅግጅጋ)', nameOm: 'Faafan (Jigjigaa)' },
  ].filter((z): z is { regionId: number; code: string; nameEn: string; nameAm: string; nameOm: string } => Boolean(z.regionId));

  if (zoneSpecs.length > 0) {
    await db.insert(zones).values(zoneSpecs).onConflictDoNothing();
  }

  const allZones = await db.select().from(zones);
  const zoneByCode = Object.fromEntries(allZones.map((z) => [z.code, z]));

  const woredaSpecs = [
    { zoneId: zoneByCode['BG-AS']?.id, code: 'BG-AS-01', nameEn: 'Asosa Town', nameAm: 'አሶሳ ከተማ', nameOm: 'Magaalaa Asoosaa' },
    { zoneId: zoneByCode['HR-CT']?.id, code: 'HR-CT-01', nameEn: 'Harar Abadir Woreda', nameAm: 'ሐረር አባድር', nameOm: 'Harar Abaadira' },
    { zoneId: zoneByCode['TG-MK']?.id, code: 'TG-MK-01', nameEn: 'Mekelle Kedamay Weyane', nameAm: 'መቀሌ', nameOm: 'Maqalee' },
    { zoneId: zoneByCode['OR-JM']?.id, code: 'OR-JM-01', nameEn: 'Jimma Town', nameAm: 'ጅማ ከተማ', nameOm: 'Magaalaa Jimmaa' },
    { zoneId: zoneByCode['AM-GD']?.id, code: 'AM-GD-01', nameEn: 'Gondar City', nameAm: 'ጎንደር ከተማ', nameOm: 'Magaalaa Gondar' },
    { zoneId: zoneByCode['SM-JJ']?.id, code: 'SM-JJ-01', nameEn: 'Jijiga City', nameAm: 'ጅግጅጋ ከተማ', nameOm: 'Magaalaa Jigjigaa' },
  ].filter((w): w is { zoneId: number; code: string; nameEn: string; nameAm: string; nameOm: string } => Boolean(w.zoneId));

  if (woredaSpecs.length > 0) {
    await db.insert(woredas).values(woredaSpecs).onConflictDoNothing();
  }

  const allWoredas = await db.select().from(woredas);
  const woredaByCode = Object.fromEntries(allWoredas.map((w) => [w.code, w]));

  // 2. Ensure Ethiopian Freight Destinations (strictly distinguishing VERIFIED vs AWAITING_VERIFICATION)
  const destSpecs = [
    {
      code: 'DEST-ASOSA',
      slug: 'asosa',
      nameEn: 'Asosa',
      nameAm: 'አሶሳ',
      nameOm: 'Asoosaa',
      regionId: regByCode.BG?.id ?? regByCode.OR.id,
      zoneId: zoneByCode['BG-AS']?.id ?? null,
      woredaId: woredaByCode['BG-AS-01']?.id ?? null,
      corridorName: 'Addis Ababa – Ambo – Nekemte – Asosa Western Corridor',
      latitude: 10.062,
      longitude: 34.531,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Served from verified Addis Ababa Mercato & Kality loading stations via Nekemte corridor.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-DIRE-DAWA',
      slug: 'dire-dawa',
      nameEn: 'Dire Dawa',
      nameAm: 'ድሬዳዋ',
      nameOm: 'Dirree Dhawaa',
      regionId: regByCode.DD.id,
      zoneId: zoneByCode['DD-CT']?.id ?? null,
      woredaId: woredaByCode['DD-CT-01']?.id ?? null,
      corridorName: 'Addis Ababa – Modjo – Awash – Dire Dawa Eastern Corridor',
      latitude: 9.6009,
      longitude: 41.8501,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Served from verified Kality and Modjo freight loading terminals.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-NEKEMTE',
      slug: 'nekemte',
      nameEn: 'Nekemte',
      nameAm: 'ነቀምቴ',
      nameOm: 'Naqamtee',
      regionId: regByCode.OR.id,
      zoneId: zoneByCode['OR-EW']?.id ?? null,
      woredaId: woredaByCode['OR-EW-NK']?.id ?? null,
      corridorName: 'Addis Ababa – Ambo – Nekemte Western Corridor',
      latitude: 9.089,
      longitude: 36.555,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Verified Western Oromia destination with regional depot and active corridor checkpoints.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-HAWASSA',
      slug: 'hawassa',
      nameEn: 'Hawassa',
      nameAm: 'ሀዋሳ',
      nameOm: 'Hawaasaa',
      regionId: regByCode.SD.id,
      zoneId: zoneByCode['SD-HW']?.id ?? null,
      woredaId: woredaByCode['SD-HW-01']?.id ?? null,
      corridorName: 'Addis Ababa – Modjo – Batu – Hawassa Southern Corridor',
      latitude: 7.0504,
      longitude: 38.4955,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Verified Sidama agro-freight corridor served via Modjo & Kality terminals.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-BAHIR-DAR',
      slug: 'bahir-dar',
      nameEn: 'Bahir Dar',
      nameAm: 'ባህር ዳር',
      nameOm: 'Baahir Daar',
      regionId: regByCode.AM.id,
      zoneId: zoneByCode['AM-BD']?.id ?? null,
      woredaId: woredaByCode['AM-BD-01']?.id ?? null,
      corridorName: 'Addis Ababa – Debre Markos – Bahir Dar Northern Corridor',
      latitude: 11.5742,
      longitude: 37.3614,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Verified Amhara freight terminal connected via Debre Markos weighbridge.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-MODJO',
      slug: 'modjo',
      nameEn: 'Modjo',
      nameAm: 'ሞጆ',
      nameOm: 'Mojoo',
      regionId: regByCode.OR.id,
      zoneId: zoneByCode['OR-ES']?.id ?? null,
      woredaId: woredaByCode['OR-ES-MJ']?.id ?? null,
      corridorName: 'Addis Ababa – Modjo Logistics Corridor',
      latitude: 8.5905,
      longitude: 39.1208,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Verified consolidation interchange for Eastern & Southern corridors.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'DEST-HARAR',
      slug: 'harar',
      nameEn: 'Harar',
      nameAm: 'ሐረር',
      nameOm: 'Harar',
      regionId: regByCode.HR?.id ?? regByCode.OR.id,
      zoneId: zoneByCode['HR-CT']?.id ?? null,
      woredaId: woredaByCode['HR-CT-01']?.id ?? null,
      corridorName: 'Addis Ababa – Awash – Dire Dawa – Harar Corridor',
      latitude: 9.3139,
      longitude: 42.1182,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Destination hub awaiting loading station assignment verification by regional officer.',
      isDemo: false,
    },
    {
      code: 'DEST-MEKELLE',
      slug: 'mekelle',
      nameEn: 'Mekelle',
      nameAm: 'መቀሌ',
      nameOm: 'Maqalee',
      regionId: regByCode.TG.id,
      zoneId: zoneByCode['TG-MK']?.id ?? null,
      woredaId: woredaByCode['TG-MK-01']?.id ?? null,
      corridorName: 'Addis Ababa – Dessie – Mekelle Northern Corridor',
      latitude: 13.4967,
      longitude: 39.4753,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Awaiting regional bureau loading bay and active vehicle verification.',
      isDemo: false,
    },
    {
      code: 'DEST-JIMMA',
      slug: 'jimma',
      nameEn: 'Jimma',
      nameAm: 'ጅማ',
      nameOm: 'Jimmaa',
      regionId: regByCode.OR.id,
      zoneId: zoneByCode['OR-JM']?.id ?? null,
      woredaId: woredaByCode['OR-JM-01']?.id ?? null,
      corridorName: 'Addis Ababa – Woliso – Jimma Southwestern Corridor',
      latitude: 7.6734,
      longitude: 36.8344,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Awaiting station coordinate and operator verification before public dispatch listing.',
      isDemo: false,
    },
    {
      code: 'DEST-GONDAR',
      slug: 'gondar',
      nameEn: 'Gondar',
      nameAm: 'ጎንደር',
      nameOm: 'Gondar',
      regionId: regByCode.AM.id,
      zoneId: zoneByCode['AM-GD']?.id ?? null,
      woredaId: woredaByCode['AM-GD-01']?.id ?? null,
      corridorName: 'Addis Ababa – Bahir Dar – Gondar Northwestern Corridor',
      latitude: 12.603,
      longitude: 37.4521,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Awaiting destination station verification by Amhara Regional Bureau.',
      isDemo: false,
    },
    {
      code: 'DEST-ADAMA',
      slug: 'adama',
      nameEn: 'Adama',
      nameAm: 'አዳማ',
      nameOm: 'Adaamaa',
      regionId: regByCode.OR.id,
      zoneId: zoneByCode['OR-ES']?.id ?? null,
      woredaId: woredaByCode['OR-ES-AD']?.id ?? null,
      corridorName: 'Addis Ababa – Adama Expressway Freight Corridor',
      latitude: 8.54,
      longitude: 39.27,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Awaiting city terminal boundary confirmation before public vehicle dispatch.',
      isDemo: false,
    },
    {
      code: 'DEST-JIJIGA',
      slug: 'jijiga',
      nameEn: 'Jijiga',
      nameAm: 'ጅግጅጋ',
      nameOm: 'Jigjigaa',
      regionId: regByCode.SM.id,
      zoneId: zoneByCode['SM-JJ']?.id ?? null,
      woredaId: woredaByCode['SM-JJ-01']?.id ?? null,
      corridorName: 'Addis Ababa – Dire Dawa – Harar – Jijiga Eastern Corridor',
      latitude: 9.35,
      longitude: 42.8,
      verificationStatus: 'AWAITING_VERIFICATION',
      isPubliclyVisible: true,
      operationalNotes: 'Awaiting regional station and corridor checkpoint verification.',
      isDemo: false,
    },
    {
      code: 'DEST-ADDIS-ABABA',
      slug: 'addis-ababa',
      nameEn: 'Addis Ababa (Mercato & Kality)',
      nameAm: 'አዲስ አበባ (መርካቶ እና ቃሊቲ)',
      nameOm: 'Finfinnee (Markaatoo fi Qaallittii)',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      corridorName: 'National Inbound Hub — Addis Ababa',
      latitude: 9.0192,
      longitude: 38.7525,
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      operationalNotes: 'Verified primary origin and inbound commercial hub.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
  ];

  await db.insert(freightDestinations).values(destSpecs).onConflictDoNothing();

  // 3. Ensure Loading Point Details for verified stations, Mercato micro-locations, and UNVERIFIED Minalesh Tera reference
  const allStations = await db.select().from(loadingStations);
  const stnByCode = Object.fromEntries(allStations.map((s) => [s.code, s]));

  const lpdSpecs = [
    stnByCode['STN-AA-MERCATO']
      ? {
          code: 'LPD-AA-MERCATO',
          stationId: stnByCode['STN-AA-MERCATO'].id,
          name: stnByCode['STN-AA-MERCATO'].name,
          localName: 'Gojjam Ber Tera / Mercato Freight Yard',
          neighborhoodOrTera: 'Gojjam Ber / Addis Ketema, Mercato',
          city: 'Addis Ababa',
          subCity: 'Addis Ketema',
          woredaName: 'Woreda 01',
          kebele: '01/02',
          regionId: stnByCode['STN-AA-MERCATO'].regionId,
          zoneId: stnByCode['STN-AA-MERCATO'].zoneId,
          woredaId: stnByCode['STN-AA-MERCATO'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-AA-MERCATO'].address,
          directionsText: 'Enter via Gojjam Ber northern freight access lane next to Addis Ketema Freight Gate. Register cargo with the station desk before loading.',
          latitude: stnByCode['STN-AA-MERCATO'].latitude,
          longitude: stnByCode['STN-AA-MERCATO'].longitude,
          publicContactPhone: '+251112750100',
          publicContactApproved: true,
          operatingHoursText: 'Mon–Sat 06:00–19:00 EAT · Sun 07:30–14:00 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location and confirm Cargo Movement ID at the station desk.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          lastStatusNote: 'Primary Mercato verified loading hub serving Western & Northern corridors.',
          isDemo: false,
        }
      : null,
    stnByCode['STN-AA-KALITY']
      ? {
          code: 'LPD-AA-KALITY',
          stationId: stnByCode['STN-AA-KALITY'].id,
          name: stnByCode['STN-AA-KALITY'].name,
          localName: 'Kality Ring Road Freight Terminal',
          neighborhoodOrTera: 'Kality Industrial Ring Road',
          city: 'Addis Ababa',
          subCity: 'Akaki Kality',
          woredaName: 'Woreda 05',
          kebele: '05',
          regionId: stnByCode['STN-AA-KALITY'].regionId,
          zoneId: stnByCode['STN-AA-KALITY'].zoneId,
          woredaId: stnByCode['STN-AA-KALITY'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-AA-KALITY'].address,
          directionsText: 'Located on Kality Ring Road 400m south of Kality Interchange. Heavy-truck weighbridge and multi-corridor dispatch yard.',
          latitude: stnByCode['STN-AA-KALITY'].latitude,
          longitude: stnByCode['STN-AA-KALITY'].longitude,
          publicContactPhone: '+251114390220',
          publicContactApproved: true,
          operatingHoursText: 'Mon–Sun 05:30–20:30 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location. Weighbridge clearance and QR receipt issued inside Gate 2.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          lastStatusNote: 'Primary heavy-truck terminal for Dire Dawa, Asosa, Hawassa, and Modjo corridors.',
          isDemo: false,
        }
      : null,
    stnByCode['STN-OR-MODJO']
      ? {
          code: 'LPD-OR-MODJO',
          stationId: stnByCode['STN-OR-MODJO'].id,
          name: stnByCode['STN-OR-MODJO'].name,
          localName: 'Modjo Highway Consolidation Yard',
          neighborhoodOrTera: 'Modjo Dry Port Road',
          city: 'Modjo',
          subCity: 'East Shewa',
          woredaName: 'Lome',
          regionId: stnByCode['STN-OR-MODJO'].regionId,
          zoneId: stnByCode['STN-OR-MODJO'].zoneId,
          woredaId: stnByCode['STN-OR-MODJO'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-OR-MODJO'].address,
          directionsText: 'Adjacent to Addis–Adama Expressway Modjo interchange.',
          latitude: stnByCode['STN-OR-MODJO'].latitude,
          longitude: stnByCode['STN-OR-MODJO'].longitude,
          publicContactApproved: false,
          operatingHoursText: 'Mon–Sat 06:00–19:30 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          isDemo: false,
        }
      : null,
    stnByCode['STN-OR-NEKEMTE']
      ? {
          code: 'LPD-OR-NEKEMTE',
          stationId: stnByCode['STN-OR-NEKEMTE'].id,
          name: stnByCode['STN-OR-NEKEMTE'].name,
          localName: 'Nekemte Western Freight Depot',
          neighborhoodOrTera: 'Nekemte Highway Terminal',
          city: 'Nekemte',
          subCity: 'East Wollega',
          woredaName: 'Nekemte City',
          regionId: stnByCode['STN-OR-NEKEMTE'].regionId,
          zoneId: stnByCode['STN-OR-NEKEMTE'].zoneId,
          woredaId: stnByCode['STN-OR-NEKEMTE'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-OR-NEKEMTE'].address,
          directionsText: 'Western Corridor highway terminal at Nekemte main bypass.',
          latitude: stnByCode['STN-OR-NEKEMTE'].latitude,
          longitude: stnByCode['STN-OR-NEKEMTE'].longitude,
          publicContactApproved: false,
          operatingHoursText: 'Mon–Sat 06:30–18:30 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          isDemo: false,
        }
      : null,
    stnByCode['STN-SD-HAWASSA']
      ? {
          code: 'LPD-SD-HAWASSA',
          stationId: stnByCode['STN-SD-HAWASSA'].id,
          name: stnByCode['STN-SD-HAWASSA'].name,
          localName: 'Hawassa Industrial Yard',
          neighborhoodOrTera: 'Hawassa Industrial Corridor',
          city: 'Hawassa',
          subCity: 'Hawassa',
          woredaName: 'Industrial Woreda',
          regionId: stnByCode['STN-SD-HAWASSA'].regionId,
          zoneId: stnByCode['STN-SD-HAWASSA'].zoneId,
          woredaId: stnByCode['STN-SD-HAWASSA'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-SD-HAWASSA'].address,
          directionsText: 'North entrance of Hawassa industrial freight zone.',
          latitude: stnByCode['STN-SD-HAWASSA'].latitude,
          longitude: stnByCode['STN-SD-HAWASSA'].longitude,
          publicContactApproved: false,
          operatingHoursText: 'Mon–Sat 06:30–18:30 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          isDemo: false,
        }
      : null,
    stnByCode['STN-AM-BAHIRDAR']
      ? {
          code: 'LPD-AM-BAHIRDAR',
          stationId: stnByCode['STN-AM-BAHIRDAR'].id,
          name: stnByCode['STN-AM-BAHIRDAR'].name,
          localName: 'Bahir Dar Ring Yard',
          neighborhoodOrTera: 'Bahir Dar Northern Ring',
          city: 'Bahir Dar',
          subCity: 'Bahir Dar',
          woredaName: 'Bahir Dar Center',
          regionId: stnByCode['STN-AM-BAHIRDAR'].regionId,
          zoneId: stnByCode['STN-AM-BAHIRDAR'].zoneId,
          woredaId: stnByCode['STN-AM-BAHIRDAR'].woredaId,
          pointCategory: 'LOADING_STATION',
          address: stnByCode['STN-AM-BAHIRDAR'].address,
          directionsText: 'Bahir Dar northern ring logistics depot.',
          latitude: stnByCode['STN-AM-BAHIRDAR'].latitude,
          longitude: stnByCode['STN-AM-BAHIRDAR'].longitude,
          publicContactApproved: false,
          operatingHoursText: 'Mon–Sat 06:30–18:30 EAT',
          operationalStatus: 'OPEN',
          verificationStatus: 'VERIFIED',
          isPubliclyVisible: true,
          merchantInstructions: 'Take your goods to this verified loading location.',
          verifiedByUid: 'SYSTEM_BOOTSTRAP',
          verifiedAt: new Date(),
          isDemo: false,
        }
      : null,
    // Mercato Officer-Mapped Micro-Locations
    {
      code: 'PRK-AA-MERCATO-NW',
      stationId: null,
      name: 'Gojjam Ber Truck Staging & Parking Bay',
      localName: 'Gojjam Ber Truck Park',
      neighborhoodOrTera: 'Gojjam Ber, Mercato',
      city: 'Addis Ababa',
      subCity: 'Addis Ketema',
      woredaName: 'Woreda 01',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      pointCategory: 'TRUCK_PARKING',
      address: 'North of Gojjam Ber Gate, Addis Ketema, Addis Ababa',
      directionsText: 'Verified commercial truck staging zone awaiting loading bay entry.',
      latitude: 9.0334,
      longitude: 38.7372,
      publicContactApproved: false,
      operatingHoursText: '24/7 Staging Queue',
      operationalStatus: 'OPEN',
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      merchantInstructions: 'Truck staging area only; deliver merchant cargo inside Mercato Freight Consolidation Hub.',
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'GATE-AA-GOJJAM-BER',
      stationId: null,
      name: 'Gojjam Ber Freight Departure Gate',
      localName: 'Gojjam Ber Departure Gate',
      neighborhoodOrTera: 'Gojjam Ber, Mercato',
      city: 'Addis Ababa',
      subCity: 'Addis Ketema',
      woredaName: 'Woreda 01',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      pointCategory: 'DEPARTURE_GATE',
      address: 'Gojjam Ber Arterial Exit, Addis Ketema',
      directionsText: 'Official freight vehicle departure & QR manifest check gate.',
      latitude: 9.0342,
      longitude: 38.7365,
      publicContactApproved: false,
      operatingHoursText: 'Mon–Sun 05:30–21:00 EAT',
      operationalStatus: 'OPEN',
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'ROAD-AA-MERCATO-WEST',
      stationId: null,
      name: 'Mercato – Abebe Bikila Truck Freight Corridor',
      localName: 'Western Mercato Truck Access Road',
      neighborhoodOrTera: 'Addis Ketema Freight Corridor',
      city: 'Addis Ababa',
      subCity: 'Addis Ketema',
      woredaName: 'Woreda 01',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      pointCategory: 'TRUCK_ROAD',
      address: 'Gojjam Ber to Abebe Bikila Arterial',
      directionsText: 'Verified heavy-truck access corridor connecting Mercato hub to the Western Ring Road.',
      latitude: 9.0329,
      longitude: 38.735,
      geometryJson: [
        { lat: 9.0342, lng: 38.7365 },
        { lat: 9.0329, lng: 38.735 },
        { lat: 9.0318, lng: 38.7331 },
        { lat: 9.0298, lng: 38.7302 },
      ],
      publicContactApproved: false,
      operatingHoursText: 'Truck Corridor Active',
      operationalStatus: 'OPEN',
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    {
      code: 'RST-AA-MERCATO-CORE',
      stationId: null,
      name: 'Central Market Retail Pedestrian Zone (Heavy Truck Restricted)',
      localName: 'Inner Market Restricted Core',
      neighborhoodOrTera: 'Central Mercato Retail Core',
      city: 'Addis Ababa',
      subCity: 'Addis Ketema',
      woredaName: 'Woreda 01',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      pointCategory: 'RESTRICTED_ZONE',
      address: 'Inner Retail Pedestrian Lanes, Mercato',
      directionsText: 'Heavy freight trucks restricted 08:00–18:00 EAT; use Gojjam Ber loading bay.',
      latitude: 9.0308,
      longitude: 38.7398,
      geometryJson: [
        { lat: 9.0315, lng: 38.7392 },
        { lat: 9.0315, lng: 38.7412 },
        { lat: 9.0299, lng: 38.7412 },
        { lat: 9.0299, lng: 38.7392 },
      ],
      publicContactApproved: false,
      operatingHoursText: 'Heavy Trucks Restricted 08:00–18:00 EAT',
      operationalStatus: 'OPEN',
      verificationStatus: 'VERIFIED',
      isPubliclyVisible: true,
      verifiedByUid: 'SYSTEM_BOOTSTRAP',
      verifiedAt: new Date(),
      isDemo: false,
    },
    // CRITICAL REQUIREMENT: Minalesh Tera MUST remain UNVERIFIED and NOT classified as a regional freight loading station
    {
      code: 'REF-AA-MINALESH',
      stationId: null,
      name: 'Minalesh Tera Area (Mapping Reference Only)',
      localName: 'Minalesh Tera',
      neighborhoodOrTera: 'Minalesh Tera, Addis Ketema',
      city: 'Addis Ababa',
      subCity: 'Addis Ketema',
      woredaName: 'Woreda 01',
      regionId: regByCode.AA.id,
      zoneId: zoneByCode['AA-ADK']?.id ?? null,
      woredaId: woredaByCode['AA-ADK-01']?.id ?? null,
      pointCategory: 'REFERENCE_LANDMARK',
      address: 'Minalesh Tera Commercial Block, Mercato, Addis Ababa',
      directionsText: 'Initial GIS mapping reference only. Awaiting field inspection by authorized Addis Ababa transport officer.',
      latitude: 9.0306,
      longitude: 38.7422,
      publicContactApproved: false,
      operatingHoursText: null,
      operationalStatus: 'UNDER_VERIFICATION',
      verificationStatus: 'UNVERIFIED',
      isPubliclyVisible: false,
      merchantInstructions: null,
      lastStatusNote: 'NOT VERIFIED: Initial mapping reference only; never classified as an official regional loading station until explicitly verified.',
      isDemo: false,
    },
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  await db.insert(loadingPointDetails).values(lpdSpecs).onConflictDoNothing();

  const [minaleshRow] = await db
    .select()
    .from(loadingPointDetails)
    .where(eq(loadingPointDetails.code, 'REF-AA-MINALESH'))
    .limit(1);
  if (minaleshRow) {
    const existingVerif = await db
      .select({ id: mapVerificationRecords.id })
      .from(mapVerificationRecords)
      .where(eq(mapVerificationRecords.entityId, minaleshRow.id))
      .limit(1);
    if (existingVerif.length === 0) {
      await db.insert(mapVerificationRecords).values({
        entityType: 'LOADING_POINT',
        entityId: minaleshRow.id,
        action: 'HELD_UNVERIFIED',
        previousState: null,
        newState: 'UNVERIFIED',
        fieldNotes: 'Seeded strictly as initial Mercato reference landmark. Excluded from public loading station listings until field officer verification.',
        officerUid: 'SYSTEM_BOOTSTRAP',
      });
    }
  }

  // 4. Seed Demo Truck Assignments for Asosa and Dire Dawa (strictly flagged isDemo = true)
  const existingAssignments = await db.select({ id: vehicleDestinationAssignments.id }).from(vehicleDestinationAssignments).limit(1);
  if (demoDataEnabled() && existingAssignments.length === 0) {
    const allDest = await db.select().from(freightDestinations);
    const destBySlug = Object.fromEntries(allDest.map((d) => [d.slug, d]));

    // Ensure a 3rd clearly-labeled demo truck exists for Asosa Kality readiness demo
    await db
      .insert(vehicles)
      .values({
        plateNumber: '3-52410-AA',
        vehicleType: 'Sinotruk',
        manufacturer: 'Sinotruk',
        model: 'HOWO A7 Cargo (Demo Truck 003)',
        capacityKg: '20000.00',
        registeredOwnerName: 'Demo Western Corridor Cooperative',
        gpsDeviceId: null,
        monitoringStatus: 'MANUAL_CHECKPOINT_ONLY',
        registrationStatus: 'VERIFIED',
        isDemo: true,
      })
      .onConflictDoNothing();

    const allVeh = await db.select().from(vehicles);
    const veh1 = allVeh.find((v) => v.plateNumber === '3-04512-AA');
    const veh2 = allVeh.find((v) => v.plateNumber === '3-18920-OR');
    const veh3 = allVeh.find((v) => v.plateNumber === '3-52410-AA');
    const allJourneys = await db.select().from(journeys);
    const jrn1 = allJourneys.find((j) => j.journeyCode === 'JRN-2026-000001');

    const assignmentsToSeed = [
      veh1 && destBySlug['asosa'] && stnByCode['STN-AA-MERCATO']
        ? {
            vehicleId: veh1.id,
            destinationId: destBySlug['asosa'].id,
            loadingStationId: stnByCode['STN-AA-MERCATO'].id,
            journeyId: null,
            truckStatus: 'LOADING',
            availableCapacityKg: '18500.00',
            scheduledDepartureAt: new Date(Date.now() + 4 * 3600 * 1000),
            confirmedDeparture: true,
            publicNotes: 'DEMO Truck loading Western Corridor consolidated retail goods for Asosa.',
            isPubliclyVisible: true,
            isDemo: true,
            updatedByUid: 'SYSTEM_DEMO_SEED',
          }
        : null,
      veh3 && destBySlug['asosa'] && stnByCode['STN-AA-KALITY']
        ? {
            vehicleId: veh3.id,
            destinationId: destBySlug['asosa'].id,
            loadingStationId: stnByCode['STN-AA-KALITY'].id,
            journeyId: null,
            truckStatus: 'READY_FOR_DEPARTURE',
            availableCapacityKg: '4200.00',
            scheduledDepartureAt: new Date(Date.now() + 2 * 3600 * 1000),
            confirmedDeparture: true,
            publicNotes: 'DEMO Truck finalizing loading at Kality Terminal for Asosa.',
            isPubliclyVisible: true,
            isDemo: true,
            updatedByUid: 'SYSTEM_DEMO_SEED',
          }
        : null,
      veh2 && destBySlug['dire-dawa'] && stnByCode['STN-AA-KALITY']
        ? {
            vehicleId: veh2.id,
            destinationId: destBySlug['dire-dawa'].id,
            loadingStationId: stnByCode['STN-AA-KALITY'].id,
            journeyId: null,
            truckStatus: 'WAITING_FOR_CARGO',
            availableCapacityKg: null, // Intentionally unmaintained -> displays "Not specified"
            scheduledDepartureAt: null,
            confirmedDeparture: false,
            publicNotes: 'DEMO Truck staged at Kality Terminal awaiting Eastern Corridor cargo.',
            isPubliclyVisible: true,
            isDemo: true,
            updatedByUid: 'SYSTEM_DEMO_SEED',
          }
        : null,
      veh1 && destBySlug['nekemte'] && stnByCode['STN-AA-KALITY']
        ? {
            vehicleId: veh1.id,
            destinationId: destBySlug['nekemte'].id,
            loadingStationId: stnByCode['STN-AA-KALITY'].id,
            journeyId: jrn1?.id ?? null,
            truckStatus: 'DEPARTED',
            availableCapacityKg: '0.00',
            scheduledDepartureAt: jrn1?.departureDate ?? new Date(Date.now() - 4 * 3600 * 1000),
            confirmedDeparture: true,
            publicNotes: 'DEMO active corridor journey reported at Ambo checkpoint.',
            isPubliclyVisible: true,
            isDemo: true,
            updatedByUid: 'SYSTEM_DEMO_SEED',
          }
        : null,
    ].filter((x): x is NonNullable<typeof x> => x !== null);

    if (assignmentsToSeed.length > 0) {
      await db.insert(vehicleDestinationAssignments).values(assignmentsToSeed).onConflictDoNothing();
    }
  }
}

async function seedReferenceGeographyAndCategories(): Promise<void> {
  const insertedRegions = await db
    .insert(regions)
    .values([
      {
        code: 'AA',
        nameEn: 'Addis Ababa',
        nameAm: 'አዲስ አበባ',
        nameOm: 'Finfinnee',
        capitalCity: 'Addis Ababa',
        latitude: 9.0192,
        longitude: 38.7525,
      },
      {
        code: 'OR',
        nameEn: 'Oromia',
        nameAm: 'ኦሮሚያ',
        nameOm: 'Oromiyaa',
        capitalCity: 'Adama / Finfinnee',
        latitude: 8.54,
        longitude: 39.27,
      },
      {
        code: 'AM',
        nameEn: 'Amhara',
        nameAm: 'አማራ',
        nameOm: 'Amaaraa',
        capitalCity: 'Bahir Dar',
        latitude: 11.5742,
        longitude: 37.3614,
      },
      {
        code: 'SD',
        nameEn: 'Sidama',
        nameAm: 'ሲዳማ',
        nameOm: 'Sidaamaa',
        capitalCity: 'Hawassa',
        latitude: 7.0504,
        longitude: 38.4955,
      },
      {
        code: 'DD',
        nameEn: 'Dire Dawa',
        nameAm: 'ድሬዳዋ',
        nameOm: 'Dirree Dhawaa',
        capitalCity: 'Dire Dawa',
        latitude: 9.6009,
        longitude: 41.8501,
      },
      {
        code: 'TG',
        nameEn: 'Tigray',
        nameAm: 'ትግራይ',
        nameOm: 'Tigraay',
        capitalCity: 'Mekelle',
        latitude: 13.4967,
        longitude: 39.4753,
      },
      {
        code: 'SM',
        nameEn: 'Somali',
        nameAm: 'ሶማሌ',
        nameOm: 'Somaalee',
        capitalCity: 'Jigjiga',
        latitude: 9.35,
        longitude: 42.8,
      },
    ])
    .returning();

  const regByCode = Object.fromEntries(insertedRegions.map((r) => [r.code, r.id]));

  const insertedZones = await db
    .insert(zones)
    .values([
      { regionId: regByCode.AA, code: 'AA-AK', nameEn: 'Akaki Kality Sub-City', nameAm: 'አቃቂ ቃሊቲ', nameOm: 'Aqaaqii Qaallittii' },
      { regionId: regByCode.OR, code: 'OR-ES', nameEn: 'East Shewa Zone', nameAm: 'ምስራቅ ሸዋ', nameOm: 'Shawaa Bahaa' },
      { regionId: regByCode.OR, code: 'OR-EW', nameEn: 'East Wollega Zone', nameAm: 'ምስራቅ ወለጋ', nameOm: 'Wallagga Bahaa' },
      { regionId: regByCode.AM, code: 'AM-BD', nameEn: 'Bahir Dar Special Zone', nameAm: 'ባህር ዳር', nameOm: 'Baahir Daar' },
      { regionId: regByCode.SD, code: 'SD-HW', nameEn: 'Hawassa City Administration', nameAm: 'ሀዋሳ', nameOm: 'Hawaasaa' },
      { regionId: regByCode.DD, code: 'DD-CT', nameEn: 'Dire Dawa Urban', nameAm: 'ድሬዳዋ ከተማ', nameOm: 'Dirree Dhawaa' },
    ])
    .returning();

  const zoneByCode = Object.fromEntries(insertedZones.map((z) => [z.code, z.id]));

  const insertedWoredas = await db
    .insert(woredas)
    .values([
      { zoneId: zoneByCode['AA-AK'], code: 'AA-AK-01', nameEn: 'Kality Woreda 05', nameAm: 'ቃሊቲ ወረዳ 05', nameOm: 'Qaallittii Aanaa 05' },
      { zoneId: zoneByCode['OR-ES'], code: 'OR-ES-MJ', nameEn: 'Lome (Modjo)', nameAm: 'ሎሜ (ሞጆ)', nameOm: 'Loomii (Mojoo)' },
      { zoneId: zoneByCode['OR-ES'], code: 'OR-ES-AD', nameEn: 'Adama City Woreda', nameAm: 'አዳማ ወረዳ', nameOm: 'Adaamaa' },
      { zoneId: zoneByCode['OR-EW'], code: 'OR-EW-NK', nameEn: 'Nekemte City', nameAm: 'ነቀምቴ', nameOm: 'Naqamtee' },
      { zoneId: zoneByCode['AM-BD'], code: 'AM-BD-01', nameEn: 'Bahir Dar Center', nameAm: 'ባህር ዳር ማዕከል', nameOm: 'Baahir Daar' },
      { zoneId: zoneByCode['SD-HW'], code: 'SD-HW-01', nameEn: 'Hawassa Industrial Woreda', nameAm: 'ሀዋሳ ኢንዱስትሪ', nameOm: 'Hawaasaa' },
      { zoneId: zoneByCode['DD-CT'], code: 'DD-CT-01', nameEn: 'Dire Dawa Melka Jebdu', nameAm: 'መልካ ጀብዱ', nameOm: 'Malkaa Jabduu' },
    ])
    .returning();

  const woredaByCode = Object.fromEntries(insertedWoredas.map((w) => [w.code, w.id]));

  await db.insert(loadingStations).values([
    {
      code: 'STN-AA-KALITY',
      name: 'Kality Freight Loading Terminal',
      regionId: regByCode.AA,
      zoneId: zoneByCode['AA-AK'],
      woredaId: woredaByCode['AA-AK-01'],
      address: 'Kality Ring Road Freight Yard, Addis Ababa',
      latitude: 8.912,
      longitude: 38.774,
      status: 'ACTIVE',
      isDemo: false,
    },
    {
      code: 'STN-OR-MODJO',
      name: 'Modjo Domestic Consolidation Station',
      regionId: regByCode.OR,
      zoneId: zoneByCode['OR-ES'],
      woredaId: woredaByCode['OR-ES-MJ'],
      address: 'Modjo Logistics Corridor, East Shewa',
      latitude: 8.5905,
      longitude: 39.1208,
      status: 'ACTIVE',
      isDemo: false,
    },
    {
      code: 'STN-OR-NEKEMTE',
      name: 'Nekemte Regional Freight Depot',
      regionId: regByCode.OR,
      zoneId: zoneByCode['OR-EW'],
      woredaId: woredaByCode['OR-EW-NK'],
      address: 'Nekemte Western Highway Terminal',
      latitude: 9.089,
      longitude: 36.555,
      status: 'ACTIVE',
      isDemo: false,
    },
    {
      code: 'STN-SD-HAWASSA',
      name: 'Hawassa Agro-Freight Station',
      regionId: regByCode.SD,
      zoneId: zoneByCode['SD-HW'],
      woredaId: woredaByCode['SD-HW-01'],
      address: 'Hawassa Southern Corridor Yard',
      latitude: 7.062,
      longitude: 38.476,
      status: 'ACTIVE',
      isDemo: false,
    },
    {
      code: 'STN-AM-BAHIRDAR',
      name: 'Bahir Dar Freight Station',
      regionId: regByCode.AM,
      zoneId: zoneByCode['AM-BD'],
      woredaId: woredaByCode['AM-BD-01'],
      address: 'Bahir Dar Northern Ring Yard',
      latitude: 11.593,
      longitude: 37.39,
      status: 'ACTIVE',
      isDemo: false,
    },
  ]);

  await db.insert(checkpoints).values([
    {
      code: 'CHK-WEST-AMBO',
      name: 'Ambo Corridor Checkpoint',
      corridorName: 'Addis Ababa – Nekemte Corridor',
      regionId: regByCode.OR,
      latitude: 8.9833,
      longitude: 37.85,
      status: 'ACTIVE',
    },
    {
      code: 'CHK-SOUTH-ZIWAY',
      name: 'Batu (Ziway) Weighing & Checkpoint',
      corridorName: 'Addis Ababa – Hawassa Corridor',
      regionId: regByCode.OR,
      latitude: 7.934,
      longitude: 38.719,
      status: 'ACTIVE',
    },
    {
      code: 'CHK-NORTH-DB',
      name: 'Debre Markos Weighbridge',
      corridorName: 'Addis Ababa – Bahir Dar Corridor',
      regionId: regByCode.AM,
      latitude: 10.3333,
      longitude: 37.7333,
      status: 'ACTIVE',
    },
    {
      code: 'CHK-EAST-AWASH',
      name: 'Awash Arba Inspection Gate',
      corridorName: 'Addis Ababa – Dire Dawa Corridor',
      regionId: regByCode.OR,
      latitude: 9.01,
      longitude: 40.17,
      status: 'ACTIVE',
    },
  ]);

  await db.insert(cargoCategories).values([
    { code: 'CONSUMER', nameEn: 'Consumer Goods', nameAm: 'የፍጆታ እቃዎች', nameOm: 'Meeshaalee Fayyadamaa', description: 'Packaged retail and household merchandise' },
    { code: 'AGRO', nameEn: 'Agricultural Produce', nameAm: 'የግብርና ምርቶች', nameOm: 'Oomisha Qonnaa', description: 'Grains, teff, pulses, horticulture' },
    { code: 'CONST', nameEn: 'Construction Materials', nameAm: 'የግንባታ እቃዎች', nameOm: 'Meeshaalee Ijaarsaa', description: 'Cement, rebar, timber, aggregates' },
    { code: 'INDUST', nameEn: 'Industrial & Manufacturing Inputs', nameAm: 'የኢንዱስትሪ ግብዓቶች', nameOm: 'Galteewwan Industirii', description: 'Raw materials and machinery parts' },
    { code: 'MEDICAL', nameEn: 'Medical & Relief Supplies', nameAm: 'የህክምና እና የእርዳታ እቃዎች', nameOm: 'Dhiyeessii Yaalaa', description: 'Pharmaceuticals and humanitarian aid (fee-exempt eligible)' },
    { code: 'COFFEE', nameEn: 'Domestic Coffee & Cash Crops', nameAm: 'ቡና እና የንግድ ሰብሎች', nameOm: 'Bunaafi Midhaan Daldalaa', description: 'Domestic wholesale coffee and oilseeds' },
  ]);

  await db
    .insert(systemSettings)
    .values([
      {
        key: 'platform_mode',
        value: {
          environment: 'DEMONSTRATION_MODE',
          legalNotice:
            'ETHIO CARGO CONTROL demonstration environment. Illustrative tariffs only; external PSP and live GPS providers remain unconnected until official institutional credentials are configured.',
          gpsAdaptersConnected: false,
          externalPaymentGatewayConnected: false,
          smsNotificationsEnabled: false,
        },
        updatedByUid: 'SYSTEM_BOOTSTRAP',
      },
      {
        key: 'duplicate_detection',
        value: {
          enabled: true,
          windowMinutes: 120,
        },
        updatedByUid: 'SYSTEM_BOOTSTRAP',
      },
    ])
    .onConflictDoNothing();
}

export async function seedDemoDataInternal(): Promise<void> {
  const allRegions = await db.select().from(regions);
  const allZones = await db.select().from(zones);
  const allWoredas = await db.select().from(woredas);
  const allStations = await db.select().from(loadingStations);
  const allCategories = await db.select().from(cargoCategories);
  const allCheckpoints = await db.select().from(checkpoints);

  const regAA = allRegions.find((r) => r.code === 'AA')!;
  const regOR = allRegions.find((r) => r.code === 'OR')!;
  const regSD = allRegions.find((r) => r.code === 'SD')!;

  const zoneAA = allZones.find((z) => z.code === 'AA-AK')!;
  const zoneORW = allZones.find((z) => z.code === 'OR-EW')!;
  const zoneORES = allZones.find((z) => z.code === 'OR-ES')!;
  const zoneSD = allZones.find((z) => z.code === 'SD-HW')!;

  const woredaAA = allWoredas.find((w) => w.code === 'AA-AK-01')!;
  const woredaNekemte = allWoredas.find((w) => w.code === 'OR-EW-NK')!;
  const woredaModjo = allWoredas.find((w) => w.code === 'OR-ES-MJ')!;
  const woredaHawassa = allWoredas.find((w) => w.code === 'SD-HW-01')!;

  const stnKality = allStations.find((s) => s.code === 'STN-AA-KALITY')!;
  const stnModjo = allStations.find((s) => s.code === 'STN-OR-MODJO')!;

  const catConsumer = allCategories.find((c) => c.code === 'CONSUMER')!;
  const catAgro = allCategories.find((c) => c.code === 'AGRO')!;
  const catMedical = allCategories.find((c) => c.code === 'MEDICAL')!;

  const chkAmbo = allCheckpoints.find((c) => c.code === 'CHK-WEST-AMBO')!;
  const chkZiway = allCheckpoints.find((c) => c.code === 'CHK-SOUTH-ZIWAY')!;

  const [demoOperator] = await db
    .insert(transportOperators)
    .values({
      name: 'Demo Highland Freight Cooperative',
      licenseNumber: 'DEMO-OP-2026-01',
      phone: '+251911000111',
      regionId: regAA.id,
      status: 'ACTIVE',
      isDemo: true,
    })
    .returning();

  const [demoTruck1, demoTruck2] = await db
    .insert(vehicles)
    .values([
      {
        plateNumber: '3-04512-AA',
        vehicleType: 'HOWO',
        manufacturer: 'Sinotruk',
        model: 'HOWO 371 Heavy Freight (Demo Truck 001)',
        capacityKg: '25000.00',
        registeredOwnerName: 'Demo Highland Freight Cooperative',
        operatorId: demoOperator.id,
        gpsDeviceId: null,
        monitoringStatus: 'MANUAL_CHECKPOINT_ONLY',
        registrationStatus: 'VERIFIED',
        isDemo: true,
      },
      {
        plateNumber: '3-18920-OR',
        vehicleType: 'Isuzu',
        manufacturer: 'Isuzu',
        model: 'FSR 800 Medium Cargo (Demo Truck 002)',
        capacityKg: '10000.00',
        registeredOwnerName: 'Demo Rift Valley Logistics',
        operatorId: demoOperator.id,
        gpsDeviceId: null,
        monitoringStatus: 'MANUAL_CHECKPOINT_ONLY',
        registrationStatus: 'VERIFIED',
        isDemo: true,
      },
    ])
    .returning();

  const [driver1, driver2] = await db
    .insert(drivers)
    .values([
      {
        fullName: 'Abebe Kebede (DEMO)',
        phone: '+251911223344',
        licenseReference: 'DEMO-DL-AA-88210',
        assignedVehicleId: demoTruck1.id,
        operatorId: demoOperator.id,
        employmentRelation: 'EMPLOYED',
        verificationStatus: 'VERIFIED',
        isDemo: true,
      },
      {
        fullName: 'Dawit Tadesse (DEMO)',
        phone: '+251922334455',
        licenseReference: 'DEMO-DL-OR-44109',
        assignedVehicleId: demoTruck2.id,
        operatorId: demoOperator.id,
        employmentRelation: 'CONTRACT',
        verificationStatus: 'VERIFIED',
        isDemo: true,
      },
    ])
    .returning();

  const [demoTariffQuintal, demoZeroFee] = await db
    .insert(feeSchedules)
    .values([
      {
        code: 'DEMO-TARIFF-QUINTAL-2026',
        title: 'Illustrative Demonstration Cargo Registration Fee (ETB 10 / 100 kg)',
        feeType: 'GOV_REGISTRATION_FEE',
        calculationMethod: 'PER_QUINTAL',
        rateEtb: '10.00',
        cargoCategoryId: null,
        regionId: null,
        approvalReference: 'DEMO-REF-2026-001 (NOT LEGAL ENACTMENT)',
        authorizedInstitution: 'Demonstration Environment (Illustrative Only)',
        legalBasisNote:
          'ILLUSTRATIVE DEMONSTRATION RATE ONLY. Not an enacted Ethiopian government tariff or compulsory tax.',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        effectiveTo: null,
        approvalStatus: 'APPROVED',
        isDemo: true,
        createdByUid: 'SYSTEM_DEMO_SEED',
        approvedByUid: 'SYSTEM_DEMO_CHECKER',
      },
      {
        code: 'DEMO-ZERO-FEE-MEDICAL-2026',
        title: 'Medical & Relief Zero-Fee Exemption Schedule',
        feeType: 'ZERO_FEE_REGIME',
        calculationMethod: 'ZERO_FEE',
        rateEtb: '0.00',
        cargoCategoryId: catMedical.id,
        regionId: null,
        approvalReference: 'DEMO-EXEMPT-2026-002',
        authorizedInstitution: 'Demonstration Environment (Zero-Fee Regime)',
        legalBasisNote: 'Zero-fee registration applies where no legally authorized tariff is active.',
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        effectiveTo: null,
        approvalStatus: 'APPROVED',
        isDemo: true,
        createdByUid: 'SYSTEM_DEMO_SEED',
        approvedByUid: 'SYSTEM_DEMO_CHECKER',
      },
    ])
    .returning();

  const [ownerA, ownerB, ownerC] = await db
    .insert(cargoOwners)
    .values([
      {
        fullNameOrBusiness: 'Demo Merchant A',
        phone: '+251911550001',
        businessIdNumber: 'DEMO-TIN-0001',
        isDemo: true,
      },
      {
        fullNameOrBusiness: 'Demo Merchant B (Nekemte Grain Trading)',
        phone: '+251911550002',
        businessIdNumber: 'DEMO-TIN-0002',
        isDemo: true,
      },
      {
        fullNameOrBusiness: 'Demo Merchant C (Hawassa Medical Depot)',
        phone: '+251911550003',
        businessIdNumber: 'DEMO-TIN-0003',
        isDemo: true,
      },
    ])
    .returning();

  const [journey1, journey2] = await db
    .insert(journeys)
    .values([
      {
        journeyCode: 'JRN-2026-000001',
        vehicleId: demoTruck1.id,
        driverId: driver1.id,
        originRegionId: regAA.id,
        originStationId: stnKality.id,
        destinationRegionId: regOR.id,
        destinationWoredaId: woredaNekemte.id,
        departureDate: new Date(Date.now() - 4 * 3600 * 1000),
        expectedArrivalDate: new Date(Date.now() + 5 * 3600 * 1000),
        status: 'IN_TRANSIT',
        latestLocationText: 'Ambo Corridor Checkpoint (Manual Checkpoint Update)',
        latestLatitude: chkAmbo.latitude,
        latestLongitude: chkAmbo.longitude,
        latestLocationSource: 'MANUAL_CHECKPOINT',
        latestLocationAt: new Date(Date.now() - 45 * 60 * 1000),
        isDemo: true,
        createdByUid: 'SYSTEM_DEMO_SEED',
      },
      {
        journeyCode: 'JRN-2026-000002',
        vehicleId: demoTruck2.id,
        driverId: driver2.id,
        originRegionId: regOR.id,
        originStationId: stnModjo.id,
        destinationRegionId: regSD.id,
        destinationWoredaId: woredaHawassa.id,
        departureDate: new Date(Date.now() - 26 * 3600 * 1000),
        expectedArrivalDate: new Date(Date.now() - 18 * 3600 * 1000),
        actualArrivalDate: new Date(Date.now() - 19 * 3600 * 1000),
        status: 'DELIVERY_COMPLETED',
        latestLocationText: 'Hawassa Agro-Freight Station (Delivery Confirmed)',
        latestLatitude: 7.062,
        latestLongitude: 38.476,
        latestLocationSource: 'MANUAL_CHECKPOINT',
        latestLocationAt: new Date(Date.now() - 19 * 3600 * 1000),
        isDemo: true,
        createdByUid: 'SYSTEM_DEMO_SEED',
      },
    ])
    .returning();

  const [cargo1, cargo2, cargo3] = await db
    .insert(cargoMovements)
    .values([
      {
        cargoMovementId: 'ECC-2026-000001',
        cargoOwnerId: ownerA.id,
        cargoCategoryId: catConsumer.id,
        description: 'Packaged Consumer Goods (Household & Retail Merchandise) — DEMO',
        quantity: '1000.00',
        weightKg: '1000.00',
        measurementUnit: 'KG',
        packageCount: 40,
        declaredValueEtb: '185000.00',
        loadingRegionId: regAA.id,
        loadingZoneId: zoneAA.id,
        loadingWoredaId: woredaAA.id,
        loadingStationId: stnKality.id,
        destinationRegionId: regOR.id,
        destinationZoneId: zoneORW.id,
        destinationWoredaId: woredaNekemte.id,
        vehicleId: demoTruck1.id,
        driverId: driver1.id,
        journeyId: journey1.id,
        registrationStatus: 'APPROVED',
        applicableFeeEtb: '100.00',
        feeScheduleId: demoTariffQuintal.id,
        feeCalculationBreakdown: {
          method: 'PER_QUINTAL',
          rateEtb: 10,
          weightKg: 1000,
          breakdownText: '10.00 quintals (1,000 kg) × ETB 10.00/100kg (Illustrative Demo)',
        },
        paymentStatus: 'VERIFIED',
        qrToken: 'QR-ECC-2026-000001-DEMO',
        duplicateSignature: 'demo-sig-1',
        isDemo: true,
        registeredByUid: 'SYSTEM_DEMO_SEED',
        verifiedByUid: 'SYSTEM_DEMO_SEED',
        approvedByUid: 'SYSTEM_DEMO_SEED',
      },
      {
        cargoMovementId: 'ECC-2026-000002',
        cargoOwnerId: ownerB.id,
        cargoCategoryId: catAgro.id,
        description: 'Bagged Teff & Pulse Consignment (Consolidated Multi-Merchant Load) — DEMO',
        quantity: '25.00',
        weightKg: '2500.00',
        measurementUnit: 'QUINTAL',
        packageCount: 50,
        declaredValueEtb: '240000.00',
        loadingRegionId: regAA.id,
        loadingZoneId: zoneAA.id,
        loadingWoredaId: woredaAA.id,
        loadingStationId: stnKality.id,
        destinationRegionId: regOR.id,
        destinationZoneId: zoneORW.id,
        destinationWoredaId: woredaNekemte.id,
        vehicleId: demoTruck1.id,
        driverId: driver1.id,
        journeyId: journey1.id,
        registrationStatus: 'VERIFIED',
        applicableFeeEtb: '250.00',
        feeScheduleId: demoTariffQuintal.id,
        feeCalculationBreakdown: {
          method: 'PER_QUINTAL',
          rateEtb: 10,
          weightKg: 2500,
          breakdownText: '25.00 quintals (2,500 kg) × ETB 10.00/100kg (Illustrative Demo)',
        },
        paymentStatus: 'SUBMITTED',
        qrToken: 'QR-ECC-2026-000002-DEMO',
        duplicateSignature: 'demo-sig-2',
        isDemo: true,
        registeredByUid: 'SYSTEM_DEMO_SEED',
        verifiedByUid: 'SYSTEM_DEMO_SEED',
      },
      {
        cargoMovementId: 'ECC-2026-000003',
        cargoOwnerId: ownerC.id,
        cargoCategoryId: catMedical.id,
        description: 'Essential Clinic Medical Supplies (Zero-Fee Exempt Category) — DEMO',
        quantity: '800.00',
        weightKg: '800.00',
        measurementUnit: 'KG',
        packageCount: 32,
        declaredValueEtb: '410000.00',
        loadingRegionId: regOR.id,
        loadingZoneId: zoneORES.id,
        loadingWoredaId: woredaModjo.id,
        loadingStationId: stnModjo.id,
        destinationRegionId: regSD.id,
        destinationZoneId: zoneSD.id,
        destinationWoredaId: woredaHawassa.id,
        vehicleId: demoTruck2.id,
        driverId: driver2.id,
        journeyId: journey2.id,
        registrationStatus: 'APPROVED',
        applicableFeeEtb: '0.00',
        feeScheduleId: demoZeroFee.id,
        feeCalculationBreakdown: {
          method: 'ZERO_FEE',
          rateEtb: 0,
          weightKg: 800,
          breakdownText: 'ETB 0.00 (Zero-fee exemption — no fee applicable)',
        },
        paymentStatus: 'ZERO_FEE',
        qrToken: 'QR-ECC-2026-000003-DEMO',
        duplicateSignature: 'demo-sig-3',
        isDemo: true,
        registeredByUid: 'SYSTEM_DEMO_SEED',
        verifiedByUid: 'SYSTEM_DEMO_SEED',
        approvedByUid: 'SYSTEM_DEMO_SEED',
      },
    ])
    .returning();

  await db.insert(journeyStatusHistory).values([
    { journeyId: journey1.id, previousStatus: null, newStatus: 'REGISTERED', note: 'Demo journey created at Kality Terminal', actorUid: 'SYSTEM_DEMO_SEED' },
    { journeyId: journey1.id, previousStatus: 'REGISTERED', newStatus: 'IN_TRANSIT', note: 'Departed Kality with 2 merchant cargo consignments', actorUid: 'SYSTEM_DEMO_SEED' },
    { journeyId: journey2.id, previousStatus: null, newStatus: 'DELIVERY_COMPLETED', note: 'Delivered at Hawassa Agro-Freight Station', actorUid: 'SYSTEM_DEMO_SEED' },
  ]);

  await db.insert(vehicleLocationEvents).values([
    {
      journeyId: journey1.id,
      vehicleId: demoTruck1.id,
      checkpointId: chkAmbo.id,
      sourceType: 'MANUAL_CHECKPOINT',
      providerName: 'Checkpoint Officer Manual Log (Not Live GPS)',
      latitude: chkAmbo.latitude,
      longitude: chkAmbo.longitude,
      locationLabel: 'Ambo Corridor Checkpoint (Manual Checkpoint Update)',
      connectivityMode: 'LOW_BANDWIDTH_SYNC',
      recordedAt: new Date(Date.now() - 45 * 60 * 1000),
      createdByUid: 'SYSTEM_DEMO_SEED',
    },
    {
      journeyId: journey2.id,
      vehicleId: demoTruck2.id,
      checkpointId: chkZiway.id,
      sourceType: 'SIMULATED_DEMO',
      providerName: 'Simulated Demo Telemetry Adapter',
      latitude: chkZiway.latitude,
      longitude: chkZiway.longitude,
      locationLabel: 'Batu (Ziway) Corridor (Simulated Demo)',
      connectivityMode: 'ONLINE',
      recordedAt: new Date(Date.now() - 22 * 3600 * 1000),
      createdByUid: 'SYSTEM_DEMO_SEED',
    },
  ]);

  await db.insert(deliveryConfirmations).values({
    cargoMovementId: cargo3.id,
    journeyId: journey2.id,
    confirmedByUid: 'SYSTEM_DEMO_SEED',
    recipientName: 'Hawassa Regional Health Storekeeper (DEMO)',
    conditionNote: 'All 32 sealed cartons received intact.',
  });

  const [payment1] = await db
    .insert(payments)
    .values([
      {
        paymentReference: 'DEMO-PAY-2026-000001',
        cargoMovementId: cargo1.id,
        feeScheduleId: demoTariffQuintal.id,
        amountEtb: '100.00',
        currency: 'ETB',
        paymentMethod: 'BANK_TRANSFER',
        paymentProvider: 'DEMO_BANK_SANDBOX',
        environmentMode: 'DEMO_ENVIRONMENT',
        status: 'VERIFIED',
        verificationReference: 'DEMO-BNK-REF-991827',
        verifiedByUid: 'SYSTEM_DEMO_CHECKER',
        reconciledByUid: 'SYSTEM_DEMO_CHECKER',
        reconciledAt: new Date(Date.now() - 3 * 3600 * 1000),
        isDemo: true,
        submittedByUid: 'SYSTEM_DEMO_SEED',
      },
      {
        paymentReference: 'DEMO-PAY-2026-000002',
        cargoMovementId: cargo2.id,
        feeScheduleId: demoTariffQuintal.id,
        amountEtb: '250.00',
        currency: 'ETB',
        paymentMethod: 'MOBILE_MONEY',
        paymentProvider: 'DEMO_PSP_SANDBOX',
        environmentMode: 'DEMO_ENVIRONMENT',
        status: 'SUBMITTED',
        verificationReference: 'DEMO-MOB-PENDING-4412',
        isDemo: true,
        submittedByUid: 'SYSTEM_DEMO_SEED',
      },
    ])
    .returning();

  await db.insert(governmentReceipts).values({
    receiptNumber: 'ECC-DEMO-RCPT-2026-000001',
    paymentId: payment1.id,
    cargoMovementId: cargo1.id,
    cargoMovementCode: cargo1.cargoMovementId,
    cargoOwnerName: ownerA.fullNameOrBusiness,
    amountEtb: '100.00',
    feeDescription: 'Illustrative Demonstration Registration Fee (10 Quintals × ETB 10.00)',
    qrVerificationCode: 'RCPT-QR-ECC-2026-000001-DEMO',
    isDemo: true,
  });

  await db.insert(notifications).values([
    {
      targetRole: 'PAYMENT_RECONCILIATION_OFFICER',
      regionId: regAA.id,
      title: 'DEMO Payment Awaiting Reconciliation',
      message: 'DEMO-PAY-2026-000002 for ECC-2026-000002 (ETB 250.00) requires verification.',
      category: 'PAYMENT_RECONCILIATION',
      entityCode: 'ECC-2026-000002',
    },
    {
      targetRole: 'FEDERAL_SUPER_ADMIN',
      regionId: null,
      title: 'Demonstration Environment Active',
      message: 'Sample records ECC-2026-000001 through ECC-2026-000003 are tagged DEMO and isolated from production data.',
      category: 'SYSTEM_NOTICE',
      entityCode: 'JRN-2026-000001',
    },
  ]);

  await db.insert(auditLogs).values({
    correlationId: 'BOOTSTRAP-DEMO-2026',
    actorUid: 'SYSTEM_DEMO_SEED',
    actorEmail: 'system@ethiocargo.local',
    actorRole: 'SYSTEM',
    action: 'DEMO_DATASET_INITIALIZED',
    entityType: 'SYSTEM',
    entityId: 'DEMO_ENVIRONMENT',
    previousValue: null,
    newValue: { demoCargoCount: 3, demoJourneys: 2 },
    reason: 'Initial clearly-labeled demonstration records seeded for evaluation.',
  });
}

export async function resetDemoData(): Promise<void> {
  // Strictly delete ONLY records flagged isDemo = true in reverse FK order
  const demoCargos = await db.select({ id: cargoMovements.id }).from(cargoMovements).where(eq(cargoMovements.isDemo, true));
  const demoCargoIds = demoCargos.map((c) => c.id);

  if (demoCargoIds.length > 0) {
    await db.delete(governmentReceipts).where(eq(governmentReceipts.isDemo, true));
    await db.delete(payments).where(eq(payments.isDemo, true));
    for (const cid of demoCargoIds) {
      await db.delete(deliveryConfirmations).where(eq(deliveryConfirmations.cargoMovementId, cid));
    }
    await db.delete(cargoMovements).where(eq(cargoMovements.isDemo, true));
  }

  const demoAssigns = await db
    .select({ id: vehicleDestinationAssignments.id })
    .from(vehicleDestinationAssignments)
    .where(eq(vehicleDestinationAssignments.isDemo, true));
  for (const a of demoAssigns) {
    await db.delete(loadingActivityEvents).where(eq(loadingActivityEvents.assignmentId, a.id));
  }
  await db.delete(vehicleDestinationAssignments).where(eq(vehicleDestinationAssignments.isDemo, true));

  const demoVehicles = await db.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.isDemo, true));
  for (const v of demoVehicles) {
    await db.delete(loadingActivityEvents).where(eq(loadingActivityEvents.vehicleId, v.id));
    await db.delete(vehicleDestinationAssignments).where(eq(vehicleDestinationAssignments.vehicleId, v.id));
  }

  const demoJourneys = await db.select({ id: journeys.id }).from(journeys).where(eq(journeys.isDemo, true));
  for (const j of demoJourneys) {
    await db.delete(vehicleLocationEvents).where(eq(vehicleLocationEvents.journeyId, j.id));
    await db.delete(journeyStatusHistory).where(eq(journeyStatusHistory.journeyId, j.id));
  }
  await db.delete(journeys).where(eq(journeys.isDemo, true));
  await db.delete(cargoOwners).where(eq(cargoOwners.isDemo, true));
  await db.delete(feeSchedules).where(eq(feeSchedules.isDemo, true));
  await db.delete(drivers).where(eq(drivers.isDemo, true));
  await db.delete(vehicles).where(eq(vehicles.isDemo, true));
  await db.delete(transportOperators).where(eq(transportOperators.isDemo, true));
  await db.execute(sql`DELETE FROM notifications WHERE title LIKE 'DEMO%' OR message LIKE '%DEMO%'`);

  await seedDemoDataInternal();
  await ensureDestinationAndMercatoMappingSeed();
}
