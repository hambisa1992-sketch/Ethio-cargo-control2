import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import { auditLogs, notifications } from '../db/schema.ts';
import type { AuthenticatedActor } from '../middleware/auth.ts';

export const FEDERAL_ROLES = new Set([
  'FEDERAL_SUPER_ADMIN',
  'FEDERAL_OFFICER',
  'AUDITOR',
  'PAYMENT_RECONCILIATION_OFFICER',
]);

export const REGIONAL_ROLES = new Set(['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER']);
export const STATION_ROLES = new Set(['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER']);

export function normalizePhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const cleaned = phone.replace(/[\s-]/g, '');
  if (cleaned.startsWith('0') && cleaned.length === 10) {
    return `+251${cleaned.slice(1)}`;
  }
  return cleaned;
}

export function isTimingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function recordAuditEvent(params: {
  actor: Pick<AuthenticatedActor, 'uid' | 'email' | 'roleCode'> | { uid: string; email?: string | null; roleCode: string };
  action: string;
  entityType: string;
  entityId: string;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string;
  correlationId?: string;
}) {
  await db.insert(auditLogs).values({
    correlationId: params.correlationId ?? crypto.randomUUID(),
    actorUid: params.actor.uid,
    actorEmail: params.actor.email ?? null,
    actorRole: params.actor.roleCode,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    previousValue: params.previousValue ?? null,
    newValue: params.newValue ?? null,
    reason: params.reason ?? null,
  });
}

export async function createNotification(params: {
  recipientUid?: string | null;
  targetRole?: string | null;
  regionId?: number | null;
  title: string;
  message: string;
  category: string;
  entityCode?: string | null;
}) {
  await db.insert(notifications).values({
    recipientUid: params.recipientUid ?? null,
    targetRole: params.targetRole ?? null,
    regionId: params.regionId ?? null,
    title: params.title,
    message: params.message,
    category: params.category,
    entityCode: params.entityCode ?? null,
  });
}

export function canAccessRegion(actor: AuthenticatedActor, regionId: number): boolean {
  if (FEDERAL_ROLES.has(actor.roleCode)) {
    return true;
  }
  if (
    REGIONAL_ROLES.has(actor.roleCode) ||
    actor.roleCode === 'ZONE_TRANSPORT_OFFICER' ||
    actor.roleCode === 'WOREDA_TRANSPORT_OFFICER' ||
    STATION_ROLES.has(actor.roleCode)
  ) {
    if (!actor.assignedRegionId) return false;
    return actor.assignedRegionId === regionId;
  }
  return false;
}

export interface CargoAccessContext {
  ownerUserUid?: string | null;
  actorDriverIds?: Set<number>;
  actorVehicleIds?: Set<number>;
}

export interface CargoScopeRecord {
  id: number;
  cargoOwnerId: number;
  loadingRegionId: number;
  loadingZoneId: number;
  loadingWoredaId: number;
  loadingStationId: number;
  destinationRegionId: number;
  destinationZoneId?: number | null;
  destinationWoredaId?: number | null;
  vehicleId: number;
  driverId: number;
  registeredByUid: string;
}

export function canAccessCargo(
  actor: AuthenticatedActor,
  cargo: CargoScopeRecord,
  ctx: CargoAccessContext = {}
): boolean {
  if (FEDERAL_ROLES.has(actor.roleCode)) {
    return true;
  }
  if (REGIONAL_ROLES.has(actor.roleCode)) {
    return Boolean(actor.assignedRegionId && cargo.loadingRegionId === actor.assignedRegionId);
  }
  if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER') {
    if (!actor.assignedZoneId) return false;
    return cargo.loadingZoneId === actor.assignedZoneId || cargo.destinationZoneId === actor.assignedZoneId;
  }
  if (actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
    if (!actor.assignedWoredaId) return false;
    return cargo.loadingWoredaId === actor.assignedWoredaId || cargo.destinationWoredaId === actor.assignedWoredaId;
  }
  if (STATION_ROLES.has(actor.roleCode)) {
    if (!actor.assignedStationId) return false;
    return cargo.loadingStationId === actor.assignedStationId;
  }
  if (actor.roleCode === 'CARGO_OWNER') {
    return Boolean(ctx.ownerUserUid && ctx.ownerUserUid === actor.uid);
  }
  if (actor.roleCode === 'DRIVER') {
    return Boolean(ctx.actorDriverIds?.has(cargo.driverId));
  }
  if (actor.roleCode === 'TRANSPORT_OPERATOR') {
    return Boolean(ctx.actorVehicleIds?.has(cargo.vehicleId));
  }
  return false;
}

export function canMutateCargoJurisdiction(actor: AuthenticatedActor, cargo: CargoScopeRecord, allowDestination = false): boolean {
  if (actor.roleCode === 'FEDERAL_SUPER_ADMIN') return true;
  if (actor.roleCode === 'FEDERAL_OFFICER') return false;
  if (actor.roleCode === 'AUDITOR' || actor.roleCode === 'PAYMENT_RECONCILIATION_OFFICER') return false;
  if (REGIONAL_ROLES.has(actor.roleCode)) {
    if (!actor.assignedRegionId) return false;
    return (
      cargo.loadingRegionId === actor.assignedRegionId ||
      (allowDestination && cargo.destinationRegionId === actor.assignedRegionId)
    );
  }
  if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER') {
    if (!actor.assignedZoneId) return false;
    return (
      cargo.loadingZoneId === actor.assignedZoneId ||
      (allowDestination && cargo.destinationZoneId === actor.assignedZoneId)
    );
  }
  if (actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
    if (!actor.assignedWoredaId) return false;
    return (
      cargo.loadingWoredaId === actor.assignedWoredaId ||
      (allowDestination && cargo.destinationWoredaId === actor.assignedWoredaId)
    );
  }
  if (STATION_ROLES.has(actor.roleCode)) {
    if (!actor.assignedStationId) return false;
    return cargo.loadingStationId === actor.assignedStationId;
  }
  return false;
}

export interface JourneyScopeRecord {
  id: number;
  vehicleId: number;
  driverId: number;
  originRegionId: number;
  originStationId: number | null;
  destinationRegionId: number;
  destinationWoredaId?: number | null;
}

export interface JourneyAccessContext {
  stationZoneById?: Map<number, number>;
  stationWoredaById?: Map<number, number>;
  journeyCargos?: CargoScopeRecord[];
  ownerCargoIds?: Set<number>;
  actorDriverIds?: Set<number>;
  actorVehicleIds?: Set<number>;
}

export function canAccessJourney(
  actor: AuthenticatedActor,
  journey: JourneyScopeRecord,
  ctx: JourneyAccessContext = {}
): boolean {
  if (FEDERAL_ROLES.has(actor.roleCode)) {
    return true;
  }
  if (REGIONAL_ROLES.has(actor.roleCode)) {
    if (!actor.assignedRegionId) return false;
    return journey.originRegionId === actor.assignedRegionId || journey.destinationRegionId === actor.assignedRegionId;
  }
  if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER') {
    if (!actor.assignedZoneId) return false;
    const originZone = journey.originStationId ? ctx.stationZoneById?.get(journey.originStationId) : undefined;
    if (originZone === actor.assignedZoneId) return true;
    return (ctx.journeyCargos ?? []).some(
      (c) => c.loadingZoneId === actor.assignedZoneId || c.destinationZoneId === actor.assignedZoneId
    );
  }
  if (actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
    if (!actor.assignedWoredaId) return false;
    const originWoreda = journey.originStationId ? ctx.stationWoredaById?.get(journey.originStationId) : undefined;
    if (originWoreda === actor.assignedWoredaId || journey.destinationWoredaId === actor.assignedWoredaId) return true;
    return (ctx.journeyCargos ?? []).some(
      (c) => c.loadingWoredaId === actor.assignedWoredaId || c.destinationWoredaId === actor.assignedWoredaId
    );
  }
  if (STATION_ROLES.has(actor.roleCode)) {
    if (!actor.assignedStationId) return false;
    return journey.originStationId === actor.assignedStationId;
  }
  if (actor.roleCode === 'CARGO_OWNER') {
    return (ctx.journeyCargos ?? []).some((c) => ctx.ownerCargoIds?.has(c.id));
  }
  if (actor.roleCode === 'DRIVER') {
    return Boolean(ctx.actorDriverIds?.has(journey.driverId));
  }
  if (actor.roleCode === 'TRANSPORT_OPERATOR') {
    return Boolean(ctx.actorVehicleIds?.has(journey.vehicleId));
  }
  return false;
}

export function canMutateJourney(
  actor: AuthenticatedActor,
  journey: JourneyScopeRecord,
  action: 'STATUS' | 'LOCATION' | 'CANCEL',
  ctx: JourneyAccessContext = {}
): boolean {
  if (actor.roleCode === 'FEDERAL_SUPER_ADMIN') return true;
  if (actor.roleCode === 'AUDITOR' || actor.roleCode === 'PAYMENT_RECONCILIATION_OFFICER' || actor.roleCode === 'CARGO_OWNER' || actor.roleCode === 'TRANSPORT_OPERATOR' || actor.roleCode === 'FEDERAL_OFFICER') {
    return false;
  }
  if (actor.roleCode === 'DRIVER') {
    if (action === 'CANCEL') return false;
    return Boolean(ctx.actorDriverIds?.has(journey.driverId));
  }
  if (REGIONAL_ROLES.has(actor.roleCode)) {
    if (!actor.assignedRegionId) return false;
    return journey.originRegionId === actor.assignedRegionId || journey.destinationRegionId === actor.assignedRegionId;
  }
  if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER' || actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
    if (action === 'CANCEL') return false;
    return canAccessJourney(actor, journey, ctx);
  }
  if (STATION_ROLES.has(actor.roleCode)) {
    if (!actor.assignedStationId) return false;
    return journey.originStationId === actor.assignedStationId;
  }
  return false;
}

export function canAccessPayment(
  actor: AuthenticatedActor,
  cargo: CargoScopeRecord,
  ownerUserUid?: string | null
): boolean {
  if (FEDERAL_ROLES.has(actor.roleCode)) return true;
  if (REGIONAL_ROLES.has(actor.roleCode)) {
    return Boolean(actor.assignedRegionId && cargo.loadingRegionId === actor.assignedRegionId);
  }
  if (actor.roleCode === 'ZONE_TRANSPORT_OFFICER') {
    return Boolean(actor.assignedZoneId && cargo.loadingZoneId === actor.assignedZoneId);
  }
  if (actor.roleCode === 'WOREDA_TRANSPORT_OFFICER') {
    return Boolean(actor.assignedWoredaId && cargo.loadingWoredaId === actor.assignedWoredaId);
  }
  if (STATION_ROLES.has(actor.roleCode)) {
    return Boolean(actor.assignedStationId && cargo.loadingStationId === actor.assignedStationId);
  }
  if (actor.roleCode === 'CARGO_OWNER') {
    return Boolean(ownerUserUid && ownerUserUid === actor.uid);
  }
  return false;
}

export function canVerifyPayment(actor: AuthenticatedActor, cargoLoadingRegionId: number): boolean {
  if (actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'PAYMENT_RECONCILIATION_OFFICER') {
    return true;
  }
  if (actor.roleCode === 'REGIONAL_ADMIN') {
    return Boolean(actor.assignedRegionId && actor.assignedRegionId === cargoLoadingRegionId);
  }
  return false;
}

export function canModifyTariffs(actor: AuthenticatedActor): boolean {
  return actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN';
}
