import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================
// IDENTITY & ACCESS CONTROL
// ============================================================

export const roles = pgTable('roles', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  scopeLevel: text('scope_level').notNull(), // FEDERAL | REGIONAL | ZONE | WOREDA | STATION | EXTERNAL
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    roleCode: text('role_code')
      .references(() => roles.code)
      .notNull()
      .default('CARGO_OWNER'),
    assignedRegionId: integer('assigned_region_id'),
    assignedZoneId: integer('assigned_zone_id'),
    assignedWoredaId: integer('assigned_woreda_id'),
    assignedStationId: integer('assigned_station_id'),
    institutionName: text('institution_name'),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    usersRoleIdx: index('users_role_idx').on(table.roleCode),
    usersRegionIdx: index('users_region_idx').on(table.assignedRegionId),
  })
);

// ============================================================
// CONFIGURABLE ETHIOPIAN GEOGRAPHY & LOADING STATIONS
// ============================================================

export const regions = pgTable('regions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  nameEn: text('name_en').notNull(),
  nameAm: text('name_am').notNull(),
  nameOm: text('name_om').notNull(),
  capitalCity: text('capital_city').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const zones = pgTable('zones', {
  id: serial('id').primaryKey(),
  regionId: integer('region_id')
    .references(() => regions.id)
    .notNull(),
  code: text('code').notNull().unique(),
  nameEn: text('name_en').notNull(),
  nameAm: text('name_am').notNull(),
  nameOm: text('name_om').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const woredas = pgTable('woredas', {
  id: serial('id').primaryKey(),
  zoneId: integer('zone_id')
    .references(() => zones.id)
    .notNull(),
  code: text('code').notNull().unique(),
  nameEn: text('name_en').notNull(),
  nameAm: text('name_am').notNull(),
  nameOm: text('name_om').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const loadingStations = pgTable('loading_stations', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  regionId: integer('region_id')
    .references(() => regions.id)
    .notNull(),
  zoneId: integer('zone_id')
    .references(() => zones.id)
    .notNull(),
  woredaId: integer('woreda_id')
    .references(() => woredas.id)
    .notNull(),
  address: text('address').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  status: text('status').notNull().default('ACTIVE'), // PENDING_APPROVAL | ACTIVE | SUSPENDED
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const checkpoints = pgTable('checkpoints', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  corridorName: text('corridor_name').notNull(),
  regionId: integer('region_id')
    .references(() => regions.id)
    .notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  status: text('status').notNull().default('ACTIVE'),
});

// ============================================================
// VEHICLES, OPERATORS & DRIVERS
// ============================================================

export const transportOperators = pgTable('transport_operators', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  licenseNumber: text('license_number').notNull().unique(),
  phone: text('phone').notNull(),
  regionId: integer('region_id').references(() => regions.id),
  ownerUserUid: text('owner_user_uid'),
  status: text('status').notNull().default('ACTIVE'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vehicles = pgTable('vehicles', {
  id: serial('id').primaryKey(),
  plateNumber: text('plate_number').notNull().unique(),
  vehicleType: text('vehicle_type').notNull(), // Mercedes-Benz | Isuzu | Sinotruk | HOWO | FAW | Other Commercial
  manufacturer: text('manufacturer').notNull(),
  model: text('model').notNull(),
  capacityKg: numeric('capacity_kg', { precision: 12, scale: 2 }).notNull(),
  registeredOwnerName: text('registered_owner_name').notNull(),
  operatorId: integer('operator_id').references(() => transportOperators.id),
  gpsDeviceId: text('gps_device_id'),
  monitoringStatus: text('monitoring_status').notNull().default('MANUAL_CHECKPOINT_ONLY'), // LIVE_GPS_ADAPTER | UNCONNECTED | MANUAL_CHECKPOINT_ONLY
  registrationStatus: text('registration_status').notNull().default('VERIFIED'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const drivers = pgTable('drivers', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  licenseReference: text('license_reference').notNull().unique(),
  assignedVehicleId: integer('assigned_vehicle_id').references(() => vehicles.id),
  operatorId: integer('operator_id').references(() => transportOperators.id),
  driverUserUid: text('driver_user_uid'),
  employmentRelation: text('employment_relation').notNull().default('EMPLOYED'),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// CARGO CATEGORIES, OWNERS & CARGO MOVEMENTS
// ============================================================

export const cargoCategories = pgTable('cargo_categories', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  nameEn: text('name_en').notNull(),
  nameAm: text('name_am').notNull(),
  nameOm: text('name_om').notNull(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
});

export const cargoOwners = pgTable('cargo_owners', {
  id: serial('id').primaryKey(),
  fullNameOrBusiness: text('full_name_or_business').notNull(),
  phone: text('phone').notNull(),
  businessIdNumber: text('business_id_number'),
  ownerUserUid: text('owner_user_uid'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// JOURNEYS (ONE JOURNEY -> MULTIPLE MERCHANT CARGO SHIPMENTS)
// ============================================================

export const journeys = pgTable(
  'journeys',
  {
    id: serial('id').primaryKey(),
    journeyCode: text('journey_code').notNull().unique(),
    vehicleId: integer('vehicle_id')
      .references(() => vehicles.id)
      .notNull(),
    driverId: integer('driver_id')
      .references(() => drivers.id)
      .notNull(),
    originRegionId: integer('origin_region_id')
      .references(() => regions.id)
      .notNull(),
    originStationId: integer('origin_station_id').references(() => loadingStations.id),
    destinationRegionId: integer('destination_region_id')
      .references(() => regions.id)
      .notNull(),
    destinationWoredaId: integer('destination_woreda_id').references(() => woredas.id),
    departureDate: timestamp('departure_date').defaultNow().notNull(),
    expectedArrivalDate: timestamp('expected_arrival_date'),
    actualArrivalDate: timestamp('actual_arrival_date'),
    status: text('status').notNull().default('REGISTERED'),
    // REGISTERED | LOADING | READY_FOR_DEPARTURE | IN_TRANSIT | AT_CHECKPOINT | DELAYED | ARRIVED | DELIVERY_COMPLETED | CANCELLED
    latestLocationText: text('latest_location_text'),
    latestLatitude: doublePrecision('latest_latitude'),
    latestLongitude: doublePrecision('latest_longitude'),
    latestLocationSource: text('latest_location_source').notNull().default('LOCATION_UNAVAILABLE'),
    // LIVE_GPS | LAST_KNOWN_GPS | MANUAL_CHECKPOINT | LOCATION_UNAVAILABLE | SIMULATED_DEMO
    latestLocationAt: timestamp('latest_location_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    journeyVehicleIdx: index('journeys_vehicle_idx').on(table.vehicleId),
    journeyStatusIdx: index('journeys_status_idx').on(table.status),
  })
);

// ============================================================
// CONFIGURABLE GOVERNMENT FEE SCHEDULES
// ============================================================

export const feeSchedules = pgTable('fee_schedules', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  feeType: text('fee_type').notNull().default('GOV_REGISTRATION_FEE'), // GOV_REGISTRATION_FEE | ZERO_FEE_REGIME
  calculationMethod: text('calculation_method').notNull(), // PER_KG | PER_QUINTAL | PER_TONNE | PER_PACKAGE | FLAT_SHIPMENT | ZERO_FEE
  rateEtb: numeric('rate_etb', { precision: 12, scale: 2 }).notNull().default('0'),
  cargoCategoryId: integer('cargo_category_id').references(() => cargoCategories.id),
  regionId: integer('region_id').references(() => regions.id),
  approvalReference: text('approval_reference').notNull(),
  authorizedInstitution: text('authorized_institution').notNull(),
  legalBasisNote: text('legal_basis_note').notNull(),
  effectiveFrom: timestamp('effective_from').notNull(),
  effectiveTo: timestamp('effective_to'),
  approvalStatus: text('approval_status').notNull().default('DRAFT'), // DRAFT | PENDING_APPROVAL | APPROVED | REJECTED | RETIRED
  isDemo: boolean('is_demo').notNull().default(true),
  createdByUid: text('created_by_uid').notNull(),
  approvedByUid: text('approved_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================
// CARGO MOVEMENTS (UNIQUE CARGO MOVEMENT ID PER SHIPMENT)
// ============================================================

export const cargoMovements = pgTable(
  'cargo_movements',
  {
    id: serial('id').primaryKey(),
    cargoMovementId: text('cargo_movement_id').notNull().unique(), // e.g., ECC-2026-000001
    cargoOwnerId: integer('cargo_owner_id')
      .references(() => cargoOwners.id)
      .notNull(),
    cargoCategoryId: integer('cargo_category_id')
      .references(() => cargoCategories.id)
      .notNull(),
    description: text('description').notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull(),
    weightKg: numeric('weight_kg', { precision: 12, scale: 2 }).notNull(),
    measurementUnit: text('measurement_unit').notNull().default('KG'), // KG | QUINTAL | TONNE | PACKAGE | SHIPMENT
    packageCount: integer('package_count').notNull().default(1),
    declaredValueEtb: numeric('declared_value_etb', { precision: 14, scale: 2 }),
    loadingRegionId: integer('loading_region_id')
      .references(() => regions.id)
      .notNull(),
    loadingZoneId: integer('loading_zone_id')
      .references(() => zones.id)
      .notNull(),
    loadingWoredaId: integer('loading_woreda_id')
      .references(() => woredas.id)
      .notNull(),
    loadingStationId: integer('loading_station_id')
      .references(() => loadingStations.id)
      .notNull(),
    destinationRegionId: integer('destination_region_id')
      .references(() => regions.id)
      .notNull(),
    destinationZoneId: integer('destination_zone_id').references(() => zones.id),
    destinationWoredaId: integer('destination_woreda_id').references(() => woredas.id),
    vehicleId: integer('vehicle_id')
      .references(() => vehicles.id)
      .notNull(),
    driverId: integer('driver_id')
      .references(() => drivers.id)
      .notNull(),
    journeyId: integer('journey_id').references(() => journeys.id),
    registrationStatus: text('registration_status').notNull().default('DRAFT'),
    // DRAFT | VERIFIED | APPROVED | CANCELLED
    applicableFeeEtb: numeric('applicable_fee_etb', { precision: 12, scale: 2 }).notNull().default('0'),
    feeScheduleId: integer('fee_schedule_id').references(() => feeSchedules.id),
    feeCalculationBreakdown: jsonb('fee_calculation_breakdown').$type<Record<string, unknown>>(),
    paymentStatus: text('payment_status').notNull().default('PENDING'),
    // PENDING | SUBMITTED | VERIFIED | FAILED | REVERSED | REFUNDED | ZERO_FEE
    qrToken: text('qr_token').notNull().unique(),
    duplicateSignature: text('duplicate_signature'),
    isDemo: boolean('is_demo').notNull().default(false),
    registeredByUid: text('registered_by_uid').notNull(),
    verifiedByUid: text('verified_by_uid'),
    approvedByUid: text('approved_by_uid'),
    correctionReason: text('correction_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    cargoJourneyIdx: index('cargo_journey_idx').on(table.journeyId),
    cargoRegionIdx: index('cargo_region_idx').on(table.loadingRegionId),
    cargoZoneIdx: index('cargo_zone_idx').on(table.loadingZoneId),
    cargoStationIdx: index('cargo_station_idx').on(table.loadingStationId),
    cargoDuplicateIdx: index('cargo_duplicate_idx').on(table.duplicateSignature),
  })
);

export const journeyStatusHistory = pgTable('journey_status_history', {
  id: serial('id').primaryKey(),
  journeyId: integer('journey_id')
    .references(() => journeys.id)
    .notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  note: text('note'),
  actorUid: text('actor_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vehicleLocationEvents = pgTable(
  'vehicle_location_events',
  {
    id: serial('id').primaryKey(),
    journeyId: integer('journey_id')
      .references(() => journeys.id)
      .notNull(),
    vehicleId: integer('vehicle_id')
      .references(() => vehicles.id)
      .notNull(),
    checkpointId: integer('checkpoint_id').references(() => checkpoints.id),
    sourceType: text('source_type').notNull(), // LIVE_GPS | LAST_KNOWN_GPS | MANUAL_CHECKPOINT | SIMULATED_DEMO
    providerName: text('provider_name').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    locationLabel: text('location_label').notNull(),
    connectivityMode: text('connectivity_mode').notNull().default('ONLINE'), // ONLINE | LOW_BANDWIDTH_SYNC
    recordedAt: timestamp('recorded_at').notNull(),
    createdByUid: text('created_by_uid').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    locationJourneyIdx: index('location_journey_idx').on(table.journeyId, table.recordedAt),
  })
);

export const deliveryConfirmations = pgTable('delivery_confirmations', {
  id: serial('id').primaryKey(),
  cargoMovementId: integer('cargo_movement_id')
    .references(() => cargoMovements.id)
    .notNull()
    .unique(),
  journeyId: integer('journey_id')
    .references(() => journeys.id)
    .notNull(),
  confirmedByUid: text('confirmed_by_uid').notNull(),
  recipientName: text('recipient_name').notNull(),
  conditionNote: text('condition_note'),
  confirmedAt: timestamp('confirmed_at').defaultNow().notNull(),
});

// ============================================================
// PAYMENTS & VERIFIABLE DIGITAL RECEIPTS
// ============================================================

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    paymentReference: text('payment_reference').notNull().unique(),
    cargoMovementId: integer('cargo_movement_id')
      .references(() => cargoMovements.id)
      .notNull(),
    feeScheduleId: integer('fee_schedule_id').references(() => feeSchedules.id),
    amountEtb: numeric('amount_etb', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('ETB'),
    paymentMethod: text('payment_method').notNull(), // BANK_TRANSFER | MOBILE_MONEY | AUTHORIZED_PSP | GOV_PAYMENT_REF | CASH_PERMITTED
    paymentProvider: text('payment_provider').notNull(),
    environmentMode: text('environment_mode').notNull().default('DEMO_ENVIRONMENT'), // DEMO_ENVIRONMENT | AUTHORIZED_PRODUCTION
    status: text('status').notNull().default('SUBMITTED'), // PENDING | SUBMITTED | VERIFIED | FAILED | REVERSED | REFUNDED
    verificationReference: text('verification_reference'),
    verifiedByUid: text('verified_by_uid'),
    reconciledByUid: text('reconciled_by_uid'),
    reconciledAt: timestamp('reconciled_at'),
    reversalReason: text('reversal_reason'),
    isDemo: boolean('is_demo').notNull().default(false),
    submittedByUid: text('submitted_by_uid').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    paymentsCargoIdx: index('payments_cargo_idx').on(table.cargoMovementId),
    paymentsStatusIdx: index('payments_status_idx').on(table.status),
  })
);

export const governmentReceipts = pgTable('government_receipts', {
  id: serial('id').primaryKey(),
  receiptNumber: text('receipt_number').notNull().unique(),
  paymentId: integer('payment_id')
    .references(() => payments.id)
    .notNull()
    .unique(),
  cargoMovementId: integer('cargo_movement_id')
    .references(() => cargoMovements.id)
    .notNull(),
  cargoMovementCode: text('cargo_movement_code').notNull(),
  cargoOwnerName: text('cargo_owner_name').notNull(),
  amountEtb: numeric('amount_etb', { precision: 12, scale: 2 }).notNull(),
  feeDescription: text('fee_description').notNull(),
  qrVerificationCode: text('qr_verification_code').notNull().unique(),
  isDemo: boolean('is_demo').notNull().default(false),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

// ============================================================
// MAKER-CHECKER APPROVALS, AUDIT LOGS & NOTIFICATIONS
// ============================================================

export const approvalRequests = pgTable('approval_requests', {
  id: serial('id').primaryKey(),
  requestType: text('request_type').notNull(), // TARIFF_ACTIVATION | PAYMENT_REVERSAL | ROLE_ELEVATION | CARGO_CORRECTION | STATION_APPROVAL
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
  requestedByUid: text('requested_by_uid').notNull(),
  reviewedByUid: text('reviewed_by_uid'),
  reviewNote: text('review_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    correlationId: text('correlation_id').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    previousValue: jsonb('previous_value').$type<Record<string, unknown> | null>(),
    newValue: jsonb('new_value').$type<Record<string, unknown> | null>(),
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    auditEntityIdx: index('audit_entity_idx').on(table.entityType, table.entityId),
    auditTimeIdx: index('audit_time_idx').on(table.createdAt),
  })
);

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  recipientUid: text('recipient_uid'),
  targetRole: text('target_role'),
  regionId: integer('region_id'),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull(),
  entityCode: text('entity_code'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedByUid: text('updated_by_uid'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ============================================================
// RELATIONS
// ============================================================

export const regionsRelations = relations(regions, ({ many }) => ({
  zones: many(zones),
  stations: many(loadingStations),
}));

export const zonesRelations = relations(zones, ({ one, many }) => ({
  region: one(regions, { fields: [zones.regionId], references: [regions.id] }),
  woredas: many(woredas),
}));

export const woredasRelations = relations(woredas, ({ one }) => ({
  zone: one(zones, { fields: [woredas.zoneId], references: [zones.id] }),
}));

export const journeysRelations = relations(journeys, ({ one, many }) => ({
  vehicle: one(vehicles, { fields: [journeys.vehicleId], references: [vehicles.id] }),
  driver: one(drivers, { fields: [journeys.driverId], references: [drivers.id] }),
  cargoMovements: many(cargoMovements),
  locationEvents: many(vehicleLocationEvents),
  statusHistory: many(journeyStatusHistory),
}));

export const cargoMovementsRelations = relations(cargoMovements, ({ one, many }) => ({
  owner: one(cargoOwners, { fields: [cargoMovements.cargoOwnerId], references: [cargoOwners.id] }),
  category: one(cargoCategories, { fields: [cargoMovements.cargoCategoryId], references: [cargoCategories.id] }),
  journey: one(journeys, { fields: [cargoMovements.journeyId], references: [journeys.id] }),
  vehicle: one(vehicles, { fields: [cargoMovements.vehicleId], references: [vehicles.id] }),
  driver: one(drivers, { fields: [cargoMovements.driverId], references: [drivers.id] }),
  payments: many(payments),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  cargoMovement: one(cargoMovements, { fields: [payments.cargoMovementId], references: [cargoMovements.id] }),
  receipt: one(governmentReceipts, { fields: [payments.id], references: [governmentReceipts.paymentId] }),
}));

// ============================================================
// PUBLIC DESTINATION DISCOVERY, MERCATO GIS & VEHICLE ASSIGNMENTS
// ============================================================

export const freightDestinations = pgTable(
  'freight_destinations',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    slug: text('slug').notNull().unique(),
    nameEn: text('name_en').notNull(),
    nameAm: text('name_am').notNull(),
    nameOm: text('name_om').notNull(),
    regionId: integer('region_id')
      .references(() => regions.id)
      .notNull(),
    zoneId: integer('zone_id').references(() => zones.id),
    woredaId: integer('woreda_id').references(() => woredas.id),
    corridorName: text('corridor_name').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    verificationStatus: text('verification_status').notNull().default('AWAITING_VERIFICATION'),
    // VERIFIED | AWAITING_VERIFICATION
    isPubliclyVisible: boolean('is_publicly_visible').notNull().default(true),
    operationalNotes: text('operational_notes'),
    verifiedByUid: text('verified_by_uid'),
    verifiedAt: timestamp('verified_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    destRegionIdx: index('freight_dest_region_idx').on(table.regionId),
    destVerificationIdx: index('freight_dest_verif_idx').on(table.verificationStatus),
  })
);

export const loadingPointDetails = pgTable(
  'loading_point_details',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    stationId: integer('station_id')
      .references(() => loadingStations.id)
      .unique(),
    name: text('name').notNull(),
    localName: text('local_name'),
    neighborhoodOrTera: text('neighborhood_or_tera'),
    city: text('city').notNull().default('Addis Ababa'),
    subCity: text('sub_city'),
    woredaName: text('woreda_name'),
    kebele: text('kebele'),
    regionId: integer('region_id')
      .references(() => regions.id)
      .notNull(),
    zoneId: integer('zone_id').references(() => zones.id),
    woredaId: integer('woreda_id').references(() => woredas.id),
    pointCategory: text('point_category').notNull().default('LOADING_STATION'),
    // LOADING_STATION | TRUCK_PARKING | LOADING_AREA | UNLOADING_AREA | WAREHOUSE | DEPARTURE_GATE | TRUCK_ROAD | RESTRICTED_ZONE | REFERENCE_LANDMARK
    address: text('address').notNull(),
    directionsText: text('directions_text'),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    geometryJson: jsonb('geometry_json').$type<Array<{ lat: number; lng: number }> | null>(),
    publicContactPhone: text('public_contact_phone'),
    publicContactApproved: boolean('public_contact_approved').notNull().default(false),
    operatingHoursText: text('operating_hours_text'),
    operatingHoursJson: jsonb('operating_hours_json').$type<Record<string, string> | null>(),
    operationalStatus: text('operational_status').notNull().default('UNDER_VERIFICATION'),
    // OPEN | TEMPORARILY_CLOSED | FULL | NOT_OPERATIONAL | UNDER_VERIFICATION
    verificationStatus: text('verification_status').notNull().default('UNVERIFIED'),
    // VERIFIED | UNDER_VERIFICATION | UNVERIFIED | REJECTED
    isPubliclyVisible: boolean('is_publicly_visible').notNull().default(false),
    merchantInstructions: text('merchant_instructions'),
    responsibleOfficerUid: text('responsible_officer_uid'),
    verifiedByUid: text('verified_by_uid'),
    verifiedAt: timestamp('verified_at'),
    lastStatusNote: text('last_status_note'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    lpdRegionIdx: index('lpd_region_idx').on(table.regionId),
    lpdCategoryIdx: index('lpd_category_idx').on(table.pointCategory),
    lpdVisibilityIdx: index('lpd_visibility_idx').on(table.verificationStatus, table.isPubliclyVisible),
  })
);

export const vehicleDestinationAssignments = pgTable(
  'vehicle_destination_assignments',
  {
    id: serial('id').primaryKey(),
    vehicleId: integer('vehicle_id')
      .references(() => vehicles.id)
      .notNull(),
    destinationId: integer('destination_id')
      .references(() => freightDestinations.id)
      .notNull(),
    loadingStationId: integer('loading_station_id')
      .references(() => loadingStations.id)
      .notNull(),
    journeyId: integer('journey_id').references(() => journeys.id),
    truckStatus: text('truck_status').notNull().default('WAITING_FOR_CARGO'),
    // WAITING_FOR_CARGO | LOADING | FULL_CLOSED_FOR_LOADING | READY_FOR_DEPARTURE | DEPARTED | DELIVERED
    availableCapacityKg: numeric('available_capacity_kg', { precision: 12, scale: 2 }),
    scheduledDepartureAt: timestamp('scheduled_departure_at'),
    confirmedDeparture: boolean('confirmed_departure').notNull().default(false),
    publicNotes: text('public_notes'),
    isPubliclyVisible: boolean('is_publicly_visible').notNull().default(true),
    isDemo: boolean('is_demo').notNull().default(false),
    updatedByUid: text('updated_by_uid').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    vdaDestIdx: index('vda_dest_idx').on(table.destinationId),
    vdaStationIdx: index('vda_station_idx').on(table.loadingStationId),
    vdaVehicleIdx: index('vda_vehicle_idx').on(table.vehicleId),
    vdaUniqueActive: uniqueIndex('vda_veh_dest_stn_idx').on(
      table.vehicleId,
      table.destinationId,
      table.loadingStationId
    ),
  })
);

export const loadingActivityEvents = pgTable('loading_activity_events', {
  id: serial('id').primaryKey(),
  stationId: integer('station_id').references(() => loadingStations.id),
  loadingPointId: integer('loading_point_id').references(() => loadingPointDetails.id),
  vehicleId: integer('vehicle_id').references(() => vehicles.id),
  assignmentId: integer('assignment_id').references(() => vehicleDestinationAssignments.id),
  activityType: text('activity_type').notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  note: text('note'),
  actorUid: text('actor_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mapVerificationRecords = pgTable('map_verification_records', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(), // DESTINATION | LOADING_POINT | CORRIDOR_ROAD
  entityId: integer('entity_id').notNull(),
  action: text('action').notNull(), // SUBMITTED | VERIFIED | HELD_UNVERIFIED | PUBLISHED | UNPUBLISHED | REJECTED
  previousState: text('previous_state'),
  newState: text('new_state').notNull(),
  fieldNotes: text('field_notes'),
  officerUid: text('officer_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
