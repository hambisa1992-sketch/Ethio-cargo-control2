export interface ActorProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleCode: string;
  scopeLevel: string;
  permissions: string[];
  assignedRegionId: number | null;
  assignedZoneId: number | null;
  assignedWoredaId: number | null;
  assignedStationId: number | null;
  institutionName: string | null;
  status: string;
}

export interface RegionItem {
  id: number;
  code: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  capitalCity: string;
  latitude: number;
  longitude: number;
}

export interface ZoneItem {
  id: number;
  regionId: number;
  code: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
}

export interface WoredaItem {
  id: number;
  zoneId: number;
  code: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
}

export interface LoadingStationItem {
  id: number;
  code: string;
  name: string;
  regionId: number;
  zoneId: number;
  woredaId: number;
  address: string;
  latitude: number;
  longitude: number;
  status: string;
}

export interface CargoCategoryItem {
  id: number;
  code: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  description: string | null;
}

export interface CheckpointItem {
  id: number;
  code: string;
  name: string;
  corridorName: string;
  regionId: number;
  latitude: number;
  longitude: number;
}

export interface FreightDestinationItem {
  id: number;
  code: string;
  slug: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  regionId: number;
  regionName?: string;
  zoneId: number | null;
  woredaId: number | null;
  corridorName: string;
  latitude: number;
  longitude: number;
  verificationStatus: 'VERIFIED' | 'AWAITING_VERIFICATION';
  isPubliclyVisible: boolean;
  operationalNotes: string | null;
  verifiedAt: string | null;
  isDemo: boolean;
  verifiedStationCount?: number;
  activeTruckCount?: number;
}

export interface LoadingPointDetailItem {
  id: number;
  code: string;
  stationId: number | null;
  name: string;
  localName: string | null;
  neighborhoodOrTera: string | null;
  city: string;
  subCity: string | null;
  woredaName: string | null;
  kebele: string | null;
  regionId: number;
  zoneId: number | null;
  woredaId: number | null;
  pointCategory: string;
  address: string;
  directionsText: string | null;
  latitude: number;
  longitude: number;
  geometryJson: Array<{ lat: number; lng: number }> | null;
  publicContactPhone: string | null;
  publicContactApproved?: boolean;
  operatingHoursText: string | null;
  operationalStatus: string;
  verificationStatus: string;
  isPubliclyVisible: boolean;
  merchantInstructions: string | null;
  lastStatusNote: string | null;
  verifiedAt: string | null;
  isDemo: boolean;
}

export interface PublicVehicleAssignmentItem {
  assignmentId: number;
  vehicleId: number;
  plateNumber: string;
  vehicleType: string;
  model: string;
  verifiedCapacityKg: number;
  availableCapacityKg: number | null;
  destinationId: number;
  destinationName: string;
  destinationSlug: string;
  loadingStationId: number;
  loadingStationCode: string;
  loadingStationName: string;
  loadingPointLocalName: string | null;
  truckStatus: string;
  mapStatus: 'PARKED' | 'LOADING' | 'READY' | 'DEPARTED' | 'ON_ROUTE' | 'CHECKPOINT' | 'DELIVERED';
  scheduledDepartureAt: string | null;
  confirmedDeparture: boolean;
  journeyCode: string | null;
  latestLocationText: string;
  latitude: number;
  longitude: number;
  coordinatesFromStationOrigin: boolean;
  latestLocationSource: string;
  latestLocationSourceLabel: string;
  lastUpdatedAt: string;
  isDemo: boolean;
}

export interface ReferenceCatalog {
  regions: RegionItem[];
  zones: ZoneItem[];
  woredas: WoredaItem[];
  loadingStations: LoadingStationItem[];
  cargoCategories: CargoCategoryItem[];
  checkpoints: CheckpointItem[];
  destinations?: FreightDestinationItem[];
  loadingPointDetails?: LoadingPointDetailItem[];
  settings: Record<string, Record<string, unknown>>;
}

export interface CargoMovementRow {
  id: number;
  cargoMovementId: string;
  description: string;
  quantity?: string;
  weightKg: string;
  measurementUnit: string;
  packageCount: number;
  registrationStatus: string;
  applicableFeeEtb: string;
  paymentStatus: string;
  qrToken: string;
  isDemo: boolean;
  createdAt: string;
  ownerName: string;
  ownerPhone: string;
  categoryName: string;
  loadingRegionId: number;
  loadingStationId?: number;
  loadingRegionName: string;
  destinationRegionName: string;
  loadingStationName: string;
  vehiclePlateNumber: string;
  vehicleType: string;
  driverName: string;
  journeyId: number | null;
  journeyCode: string | null;
  journeyStatus: string | null;
}

export interface JourneyRow {
  id: number;
  journeyCode: string;
  vehicleId: number;
  driverId: number;
  originRegionId: number;
  originStationId: number | null;
  destinationRegionId: number;
  destinationWoredaId?: number | null;
  status: string;
  latestLocationText: string | null;
  latestLatitude: number | null;
  latestLongitude: number | null;
  latestLocationSource: string;
  latestLocationAt: string | null;
  isDemo: boolean;
  vehiclePlateNumber: string;
  vehicleType: string;
  vehicleCapacityKg: number;
  driverName: string;
  originRegionName: string;
  originStationName: string;
  originStationAddress?: string | null;
  destinationRegionName: string;
  originLatitude?: number | null;
  originLongitude?: number | null;
  destinationLatitude?: number | null;
  destinationLongitude?: number | null;
  totalLoadedWeightKg: number;
  shipmentCount: number;
  shipments: Array<{
    id: number;
    cargoMovementId: string;
    ownerName: string;
    description: string;
    weightKg: number;
    applicableFeeEtb: number;
    paymentStatus: string;
    registrationStatus: string;
  }>;
  locationEvents: Array<{
    id: number;
    sourceType: string;
    providerName: string;
    latitude: number;
    longitude: number;
    locationLabel: string;
    connectivityMode: string;
    recordedAt: string;
  }>;
  statusHistory?: Array<{
    id: number;
    previousStatus: string | null;
    newStatus: string;
    note: string | null;
    actorUid: string;
    createdAt: string;
  }>;
}

export interface VehicleRow {
  id: number;
  plateNumber: string;
  vehicleType: string;
  manufacturer: string;
  model: string;
  capacityKg: string;
  registeredOwnerName: string;
  monitoringStatus: string;
  registrationStatus: string;
  gpsDeviceId: string | null;
  operatorName?: string | null;
  isDemo: boolean;
  assignedJourneyCount?: number;
  latestJourney?: {
    id: number;
    journeyCode: string;
    status: string;
    originRegionName: string;
    destinationRegionName: string;
    originStationName: string;
    latestLocationText: string | null;
    latestLatitude: number | null;
    latestLongitude: number | null;
    latestLocationSource: string;
    latestLocationAt: string | null;
    shipmentCount: number;
  } | null;
}

export interface DriverRow {
  id: number;
  fullName: string;
  phone: string;
  licenseReference: string;
  assignedVehicleId: number | null;
  verificationStatus: string;
  isDemo: boolean;
}

export interface GlobalSearchResult {
  query: string;
  cargos: Array<{
    id: number;
    cargoMovementId: string;
    ownerName: string;
    description: string;
    registrationStatus: string;
    paymentStatus: string;
    loadingRegionName: string;
    destinationRegionName: string;
    vehiclePlateNumber: string;
  }>;
  journeys: Array<{
    id: number;
    journeyCode: string;
    status: string;
    vehiclePlateNumber: string;
    originRegionName: string;
    destinationRegionName: string;
    latestLocationText: string | null;
    latestLocationSource: string;
  }>;
  vehicles: Array<{
    id: number;
    plateNumber: string;
    vehicleType: string;
    manufacturer: string;
    registeredOwnerName: string;
    monitoringStatus: string;
  }>;
  loadingStations: Array<{
    id: number;
    code: string;
    name: string;
    address: string;
    regionId: number;
    latitude: number;
    longitude: number;
  }>;
  checkpoints: Array<{
    id: number;
    code: string;
    name: string;
    corridorName: string;
    regionId: number;
    latitude: number;
    longitude: number;
  }>;
}
