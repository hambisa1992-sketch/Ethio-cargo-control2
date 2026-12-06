export type MeasurementUnit = 'KG' | 'QUINTAL' | 'TONNE' | 'PACKAGE' | 'SHIPMENT';

export type FeeCalculationMethod =
  | 'PER_KG'
  | 'PER_QUINTAL'
  | 'PER_TONNE'
  | 'PER_PACKAGE'
  | 'FLAT_SHIPMENT'
  | 'ZERO_FEE';

export type JourneyStatus =
  | 'REGISTERED'
  | 'LOADING'
  | 'READY_FOR_DEPARTURE'
  | 'IN_TRANSIT'
  | 'AT_CHECKPOINT'
  | 'DELAYED'
  | 'ARRIVED'
  | 'DELIVERY_COMPLETED'
  | 'CANCELLED';

export type LocationSourceType =
  | 'LIVE_GPS'
  | 'DRIVER_APP'
  | 'LAST_KNOWN_GPS'
  | 'MANUAL_CHECKPOINT'
  | 'LOCATION_UNAVAILABLE'
  | 'SIMULATED_DEMO';

export type StationOperationalStatus =
  | 'OPEN'
  | 'TEMPORARILY_CLOSED'
  | 'FULL'
  | 'NOT_OPERATIONAL'
  | 'UNDER_VERIFICATION';

export type TruckLoadingStatus =
  | 'WAITING_FOR_CARGO'
  | 'LOADING'
  | 'FULL_CLOSED_FOR_LOADING'
  | 'READY_FOR_DEPARTURE'
  | 'DEPARTED'
  | 'DELIVERED';

export type PublicMapVehicleStatus =
  | 'PARKED'
  | 'LOADING'
  | 'READY'
  | 'DEPARTED'
  | 'ON_ROUTE'
  | 'CHECKPOINT'
  | 'DELIVERED';

export type LoadingPointCategory =
  | 'LOADING_STATION'
  | 'TRUCK_PARKING'
  | 'LOADING_AREA'
  | 'UNLOADING_AREA'
  | 'WAREHOUSE'
  | 'DEPARTURE_GATE'
  | 'TRUCK_ROAD'
  | 'RESTRICTED_ZONE'
  | 'REFERENCE_LANDMARK';

export type VerificationStatus = 'VERIFIED' | 'UNDER_VERIFICATION' | 'UNVERIFIED' | 'REJECTED';

export function derivePublicMapVehicleStatus(
  truckStatus?: string | null,
  journeyStatus?: string | null
): PublicMapVehicleStatus {
  if (journeyStatus === 'AT_CHECKPOINT') return 'CHECKPOINT';
  if (journeyStatus === 'DELIVERY_COMPLETED' || journeyStatus === 'ARRIVED' || truckStatus === 'DELIVERED') {
    return 'DELIVERED';
  }
  if (journeyStatus === 'IN_TRANSIT' || journeyStatus === 'DELAYED') return 'ON_ROUTE';
  if (truckStatus === 'DEPARTED') return 'DEPARTED';
  if (
    truckStatus === 'READY_FOR_DEPARTURE' ||
    truckStatus === 'FULL_CLOSED_FOR_LOADING' ||
    journeyStatus === 'READY_FOR_DEPARTURE'
  ) {
    return 'READY';
  }
  if (truckStatus === 'LOADING' || journeyStatus === 'LOADING') return 'LOADING';
  return 'PARKED';
}

export function isValidTruckLoadingStatus(value: string): value is TruckLoadingStatus {
  return [
    'WAITING_FOR_CARGO',
    'LOADING',
    'FULL_CLOSED_FOR_LOADING',
    'READY_FOR_DEPARTURE',
    'DEPARTED',
    'DELIVERED',
  ].includes(value);
}

export function isValidStationOperationalStatus(value: string): value is StationOperationalStatus {
  return ['OPEN', 'TEMPORARILY_CLOSED', 'FULL', 'NOT_OPERATIONAL', 'UNDER_VERIFICATION'].includes(value);
}

export interface RawPublicVehicleAssignment {
  assignmentId: number;
  vehicleId: number;
  plateNumber: string;
  vehicleType: string;
  manufacturer: string;
  model: string;
  capacityKg: string | number;
  availableCapacityKg: string | number | null;
  destinationId: number;
  destinationName: string;
  destinationSlug: string;
  loadingStationId: number;
  loadingStationCode: string;
  loadingStationName: string;
  loadingPointLocalName: string | null;
  truckStatus: TruckLoadingStatus;
  scheduledDepartureAt: Date | string | null;
  confirmedDeparture: boolean;
  journeyCode: string | null;
  journeyStatus: string | null;
  latestLocationText: string | null;
  latestLatitude: number | null;
  latestLongitude: number | null;
  latestLocationSource: LocationSourceType | null;
  latestLocationAt: Date | string | null;
  stationLatitude: number;
  stationLongitude: number;
  updatedAt: Date | string;
  isDemo: boolean;
  // Strictly forbidden on public endpoints:
  driverLicenseReference?: string;
  driverPhone?: string;
  ownerPhone?: string;
  ownerBusinessId?: string | null;
  merchantShipments?: unknown;
}

export function sanitizePublicVehicleAssignment(raw: RawPublicVehicleAssignment) {
  const locationSource = (raw.latestLocationSource ?? 'LOCATION_UNAVAILABLE') as LocationSourceType;
  const hasReportedCoords = raw.latestLatitude != null && raw.latestLongitude != null;
  return {
    assignmentId: raw.assignmentId,
    vehicleId: raw.vehicleId,
    plateNumber: raw.plateNumber,
    vehicleType: `${raw.manufacturer} ${raw.vehicleType}`.trim(),
    model: raw.model,
    verifiedCapacityKg: Number(raw.capacityKg),
    availableCapacityKg: raw.availableCapacityKg != null ? Number(raw.availableCapacityKg) : null,
    destinationId: raw.destinationId,
    destinationName: raw.destinationName,
    destinationSlug: raw.destinationSlug,
    loadingStationId: raw.loadingStationId,
    loadingStationCode: raw.loadingStationCode,
    loadingStationName: raw.loadingStationName,
    loadingPointLocalName: raw.loadingPointLocalName,
    truckStatus: raw.truckStatus,
    mapStatus: derivePublicMapVehicleStatus(raw.truckStatus, raw.journeyStatus),
    scheduledDepartureAt: raw.confirmedDeparture ? raw.scheduledDepartureAt : null,
    confirmedDeparture: raw.confirmedDeparture,
    journeyCode: raw.journeyCode,
    latestLocationText: raw.latestLocationText ?? `${raw.loadingStationName} (Station Origin)`,
    latitude: hasReportedCoords ? raw.latestLatitude! : raw.stationLatitude,
    longitude: hasReportedCoords ? raw.latestLongitude! : raw.stationLongitude,
    coordinatesFromStationOrigin: !hasReportedCoords,
    latestLocationSource: locationSource,
    latestLocationSourceLabel: formatLocationSourceLabel(locationSource),
    lastUpdatedAt: raw.latestLocationAt ?? raw.updatedAt,
    isDemo: raw.isDemo,
  };
}

export interface FeeScheduleInput {
  id: number;
  code: string;
  title: string;
  feeType: string;
  calculationMethod: string;
  rateEtb: string | number;
  cargoCategoryId: number | null;
  regionId: number | null;
  approvalReference: string;
  authorizedInstitution: string;
  legalBasisNote: string;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
  approvalStatus: string;
  isDemo: boolean;
}

export interface FeeCalculationResult {
  applicableFeeEtb: number;
  feeScheduleId: number | null;
  scheduleCode: string | null;
  calculationMethod: FeeCalculationMethod;
  noFeeApplicable: boolean;
  isDemoTariff: boolean;
  legalDisclaimer: string;
  breakdownText: string;
}

export function validateEthiopianPhone(phone: string): boolean {
  const cleaned = phone.replace(/[\s-]/g, '');
  return /^(\+251|0)(9|7)\d{8}$/.test(cleaned);
}

export function normalizeWeightToKg(weight: number, unit: MeasurementUnit): number {
  if (!Number.isFinite(weight) || weight <= 0) {
    throw new Error('Weight must be a positive number.');
  }
  switch (unit) {
    case 'KG':
      return Number(weight.toFixed(2));
    case 'QUINTAL':
      return Number((weight * 100).toFixed(2));
    case 'TONNE':
      return Number((weight * 1000).toFixed(2));
    case 'PACKAGE':
    case 'SHIPMENT':
      return Number(weight.toFixed(2));
    default:
      return Number(weight.toFixed(2));
  }
}

export function calculateAuthorizedFee(params: {
  weightKg: number;
  packageCount: number;
  cargoCategoryId: number;
  loadingRegionId: number;
  schedules: FeeScheduleInput[];
  evaluationDate?: Date;
}): FeeCalculationResult {
  const now = params.evaluationDate ?? new Date();
  const activeApproved = params.schedules.filter((s) => {
    if (s.approvalStatus !== 'APPROVED') return false;
    const from = new Date(s.effectiveFrom);
    const to = s.effectiveTo ? new Date(s.effectiveTo) : null;
    if (now < from) return false;
    if (to && now > to) return false;
    const categoryMatch = s.cargoCategoryId === null || s.cargoCategoryId === params.cargoCategoryId;
    const regionMatch = s.regionId === null || s.regionId === params.loadingRegionId;
    return categoryMatch && regionMatch;
  });

  // Sort more specific region+category rules first, then non-zero demo/approved
  activeApproved.sort((a, b) => {
    const scoreA = (a.regionId ? 2 : 0) + (a.cargoCategoryId ? 2 : 0) + (Number(a.rateEtb) > 0 ? 1 : 0);
    const scoreB = (b.regionId ? 2 : 0) + (b.cargoCategoryId ? 2 : 0) + (Number(b.rateEtb) > 0 ? 1 : 0);
    return scoreB - scoreA;
  });

  const chosen = activeApproved[0];
  if (!chosen || chosen.calculationMethod === 'ZERO_FEE' || chosen.feeType === 'ZERO_FEE_REGIME') {
    return {
      applicableFeeEtb: 0,
      feeScheduleId: chosen ? chosen.id : null,
      scheduleCode: chosen ? chosen.code : null,
      calculationMethod: 'ZERO_FEE',
      noFeeApplicable: true,
      isDemoTariff: chosen ? chosen.isDemo : false,
      legalDisclaimer:
        'No legally mandated government fee is currently active for this shipment. Zero-fee registration applied.',
      breakdownText: 'ETB 0.00 (Zero-fee registration — no active compulsory fee)',
    };
  }

  const rate = Number(chosen.rateEtb);
  let amount = 0;
  let breakdownText = '';

  switch (chosen.calculationMethod as FeeCalculationMethod) {
    case 'PER_KG':
      amount = params.weightKg * rate;
      breakdownText = `${params.weightKg.toLocaleString()} kg × ETB ${rate.toFixed(2)}/kg`;
      break;
    case 'PER_QUINTAL': {
      const quintals = params.weightKg / 100;
      amount = quintals * rate;
      breakdownText = `${quintals.toFixed(2)} quintals (${params.weightKg.toLocaleString()} kg) × ETB ${rate.toFixed(2)}/100kg`;
      break;
    }
    case 'PER_TONNE': {
      const tonnes = params.weightKg / 1000;
      amount = tonnes * rate;
      breakdownText = `${tonnes.toFixed(3)} tonnes × ETB ${rate.toFixed(2)}/tonne`;
      break;
    }
    case 'PER_PACKAGE':
      amount = params.packageCount * rate;
      breakdownText = `${params.packageCount} packages × ETB ${rate.toFixed(2)}/pkg`;
      break;
    case 'FLAT_SHIPMENT':
      amount = rate;
      breakdownText = `Flat authorized tariff ETB ${rate.toFixed(2)} per shipment`;
      break;
    default:
      amount = 0;
      breakdownText = 'ETB 0.00';
  }

  const rounded = Number(amount.toFixed(2));
  return {
    applicableFeeEtb: rounded,
    feeScheduleId: chosen.id,
    scheduleCode: chosen.code,
    calculationMethod: chosen.calculationMethod as FeeCalculationMethod,
    noFeeApplicable: rounded === 0,
    isDemoTariff: chosen.isDemo,
    legalDisclaimer: chosen.isDemo
      ? 'DEMONSTRATION TARIFF ONLY: Illustrative rate for pilot evaluation. Does not represent an enacted Ethiopian government levy.'
      : `Authorized under ${chosen.approvalReference} (${chosen.authorizedInstitution}).`,
    breakdownText,
  };
}

export function buildDuplicateSignature(params: {
  ownerPhone: string;
  loadingStationId: number;
  destinationRegionId: number;
  vehicleId: number;
  weightKg: number;
  description: string;
}): string {
  const normalizedPhone = params.ownerPhone.replace(/[\s-]/g, '');
  const normalizedDesc = params.description.trim().toLowerCase().slice(0, 60);
  return `${normalizedPhone}|${params.loadingStationId}|${params.destinationRegionId}|${params.vehicleId}|${Math.round(params.weightKg)}|${normalizedDesc}`;
}

const VALID_JOURNEY_TRANSITIONS: Record<JourneyStatus, JourneyStatus[]> = {
  REGISTERED: ['LOADING', 'READY_FOR_DEPARTURE', 'CANCELLED'],
  LOADING: ['READY_FOR_DEPARTURE', 'IN_TRANSIT', 'CANCELLED'],
  READY_FOR_DEPARTURE: ['IN_TRANSIT', 'DELAYED', 'CANCELLED'],
  IN_TRANSIT: ['AT_CHECKPOINT', 'DELAYED', 'ARRIVED'],
  AT_CHECKPOINT: ['IN_TRANSIT', 'DELAYED', 'ARRIVED'],
  DELAYED: ['IN_TRANSIT', 'AT_CHECKPOINT', 'ARRIVED', 'CANCELLED'],
  ARRIVED: ['DELIVERY_COMPLETED'],
  DELIVERY_COMPLETED: [],
  CANCELLED: [],
};

export function isValidJourneyTransition(from: JourneyStatus, to: JourneyStatus): boolean {
  if (from === to) return true;
  return (VALID_JOURNEY_TRANSITIONS[from] || []).includes(to);
}

export interface RawPublicTrackingRecord {
  cargoMovementId: string;
  registrationStatus: string;
  description: string;
  weightKg: string | number;
  measurementUnit: string;
  packageCount: number;
  categoryName: string;
  originLabel: string;
  destinationLabel: string;
  vehiclePlateNumber: string;
  journeyCode: string | null;
  journeyStatus: string | null;
  latestLocationText: string | null;
  latestLocationSource: string | null;
  latestLocationAt: Date | string | null;
  applicableFeeEtb: string | number;
  paymentStatus: string;
  deliveryConfirmedAt: Date | string | null;
  createdAt: Date | string;
  isDemo: boolean;
  // Sensitive fields that MUST be stripped if passed in:
  ownerPhone?: string;
  ownerBusinessId?: string | null;
  driverLicenseReference?: string;
  driverPhone?: string;
  otherMerchantShipments?: unknown;
}

export function sanitizePublicTrackingView(raw: RawPublicTrackingRecord) {
  return {
    cargoMovementId: raw.cargoMovementId,
    registrationStatus: raw.registrationStatus,
    cargoCategory: raw.categoryName,
    cargoDescription: raw.description,
    registeredWeightKg: Number(raw.weightKg),
    measurementUnit: raw.measurementUnit,
    packageCount: raw.packageCount,
    origin: raw.originLabel,
    destination: raw.destinationLabel,
    vehiclePlateNumber: raw.vehiclePlateNumber,
    journeyCode: raw.journeyCode,
    journeyStatus: raw.journeyStatus ?? 'PENDING_ASSIGNMENT',
    latestLocation: raw.latestLocationText ?? 'Location unavailable',
    latestLocationSource: raw.latestLocationSource ?? 'LOCATION_UNAVAILABLE',
    latestLocationSourceLabel: formatLocationSourceLabel(
      (raw.latestLocationSource as LocationSourceType) ?? 'LOCATION_UNAVAILABLE'
    ),
    lastUpdateAt: raw.latestLocationAt,
    officialFeeEtb: Number(raw.applicableFeeEtb),
    paymentStatus: raw.paymentStatus,
    deliveryConfirmed: Boolean(raw.deliveryConfirmedAt),
    deliveryConfirmedAt: raw.deliveryConfirmedAt,
    registeredAt: raw.createdAt,
    isDemo: raw.isDemo,
  };
}

export function formatLocationSourceLabel(source: LocationSourceType): string {
  switch (source) {
    case 'LIVE_GPS':
      return 'Live GPS';
    case 'DRIVER_APP':
      return 'Driver App Location Sharing';
    case 'LAST_KNOWN_GPS':
      return 'Last Known Reported Location';
    case 'MANUAL_CHECKPOINT':
      return 'Manual Checkpoint Update';
    case 'SIMULATED_DEMO':
      return 'Simulated Demo Location (Not Live GPS)';
    case 'LOCATION_UNAVAILABLE':
    default:
      return 'Location Unavailable';
  }
}
