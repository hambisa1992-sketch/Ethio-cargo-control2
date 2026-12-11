<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

/**
 * Server-side authorization parity with src/lib/rbac.ts.
 *
 * These methods are decision helpers, not query filters. Controllers must
 * still constrain SQL reads and writes to the actor's jurisdiction so that
 * unauthorized records are never fetched or mutated in the first place.
 */
final class JurisdictionPolicy
{
    private const FEDERAL = [
        'FEDERAL_SUPER_ADMIN',
        'FEDERAL_OFFICER',
        'AUDITOR',
        'PAYMENT_RECONCILIATION_OFFICER',
    ];
    private const REGIONAL = ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER'];
    private const STATION = ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'];

    public static function canAccessRegion(AuthenticatedActor $actor, int $regionId): bool
    {
        if (in_array($actor->roleCode, self::FEDERAL, true)) {
            return true;
        }

        if (
            in_array($actor->roleCode, self::REGIONAL, true)
            || in_array($actor->roleCode, ['ZONE_TRANSPORT_OFFICER', 'WOREDA_TRANSPORT_OFFICER'], true)
            || in_array($actor->roleCode, self::STATION, true)
        ) {
            return $actor->assignedRegionId !== null && $actor->assignedRegionId === $regionId;
        }

        return false;
    }

    /**
     * Cargo fields use the source schema's camelCase names.
     * Context: ownerUserUid, actorDriverIds[], actorVehicleIds[].
     */
    public static function canAccessCargo(
        AuthenticatedActor $actor,
        array $cargo,
        array $context = [],
    ): bool {
        $role = $actor->roleCode;
        if (in_array($role, self::FEDERAL, true)) return true;

        if (in_array($role, self::REGIONAL, true)) {
            return $actor->assignedRegionId !== null
                && self::intField($cargo, 'loadingRegionId') === $actor->assignedRegionId;
        }
        if ($role === 'ZONE_TRANSPORT_OFFICER') {
            return $actor->assignedZoneId !== null && (
                self::intField($cargo, 'loadingZoneId') === $actor->assignedZoneId
                || self::nullableIntField($cargo, 'destinationZoneId') === $actor->assignedZoneId
            );
        }
        if ($role === 'WOREDA_TRANSPORT_OFFICER') {
            return $actor->assignedWoredaId !== null && (
                self::intField($cargo, 'loadingWoredaId') === $actor->assignedWoredaId
                || self::nullableIntField($cargo, 'destinationWoredaId') === $actor->assignedWoredaId
            );
        }
        if (in_array($role, self::STATION, true)) {
            return $actor->assignedStationId !== null
                && self::intField($cargo, 'loadingStationId') === $actor->assignedStationId;
        }
        if ($role === 'CARGO_OWNER') {
            return isset($context['ownerUserUid'])
                && is_string($context['ownerUserUid'])
                && hash_equals($actor->uid, $context['ownerUserUid']);
        }
        if ($role === 'DRIVER') {
            return self::containsId($context['actorDriverIds'] ?? [], self::intField($cargo, 'driverId'));
        }
        if ($role === 'TRANSPORT_OPERATOR') {
            return self::containsId($context['actorVehicleIds'] ?? [], self::intField($cargo, 'vehicleId'));
        }

        return false;
    }

    public static function canMutateCargoJurisdiction(
        AuthenticatedActor $actor,
        array $cargo,
        bool $allowDestination = false,
    ): bool {
        $role = $actor->roleCode;
        if ($role === 'FEDERAL_SUPER_ADMIN') return true;
        if (in_array($role, ['FEDERAL_OFFICER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER'], true)) {
            return false;
        }

        if (in_array($role, self::REGIONAL, true)) {
            if ($actor->assignedRegionId === null) return false;
            return self::intField($cargo, 'loadingRegionId') === $actor->assignedRegionId
                || ($allowDestination && self::intField($cargo, 'destinationRegionId') === $actor->assignedRegionId);
        }
        if ($role === 'ZONE_TRANSPORT_OFFICER') {
            if ($actor->assignedZoneId === null) return false;
            return self::intField($cargo, 'loadingZoneId') === $actor->assignedZoneId
                || ($allowDestination && self::nullableIntField($cargo, 'destinationZoneId') === $actor->assignedZoneId);
        }
        if ($role === 'WOREDA_TRANSPORT_OFFICER') {
            if ($actor->assignedWoredaId === null) return false;
            return self::intField($cargo, 'loadingWoredaId') === $actor->assignedWoredaId
                || ($allowDestination && self::nullableIntField($cargo, 'destinationWoredaId') === $actor->assignedWoredaId);
        }
        if (in_array($role, self::STATION, true)) {
            return $actor->assignedStationId !== null
                && self::intField($cargo, 'loadingStationId') === $actor->assignedStationId;
        }

        return false;
    }

    /**
     * Journey context may contain:
     * stationZoneById[id], stationWoredaById[id], journeyCargos[],
     * ownerCargoIds[], actorDriverIds[], actorVehicleIds[].
     */
    public static function canAccessJourney(
        AuthenticatedActor $actor,
        array $journey,
        array $context = [],
    ): bool {
        $role = $actor->roleCode;
        if (in_array($role, self::FEDERAL, true)) return true;

        $originRegion = self::intField($journey, 'originRegionId');
        $destinationRegion = self::intField($journey, 'destinationRegionId');
        $originStation = self::nullableIntField($journey, 'originStationId');

        if (in_array($role, self::REGIONAL, true)) {
            return $actor->assignedRegionId !== null
                && ($originRegion === $actor->assignedRegionId || $destinationRegion === $actor->assignedRegionId);
        }
        if ($role === 'ZONE_TRANSPORT_OFFICER') {
            if ($actor->assignedZoneId === null) return false;
            $stationMap = $context['stationZoneById'] ?? [];
            if ($originStation !== null && ($stationMap[$originStation] ?? null) === $actor->assignedZoneId) return true;
            foreach (($context['journeyCargos'] ?? []) as $cargo) {
                if (self::intField($cargo, 'loadingZoneId') === $actor->assignedZoneId
                    || self::nullableIntField($cargo, 'destinationZoneId') === $actor->assignedZoneId) return true;
            }
            return false;
        }
        if ($role === 'WOREDA_TRANSPORT_OFFICER') {
            if ($actor->assignedWoredaId === null) return false;
            $stationMap = $context['stationWoredaById'] ?? [];
            if (($originStation !== null && ($stationMap[$originStation] ?? null) === $actor->assignedWoredaId)
                || self::nullableIntField($journey, 'destinationWoredaId') === $actor->assignedWoredaId) return true;
            foreach (($context['journeyCargos'] ?? []) as $cargo) {
                if (self::intField($cargo, 'loadingWoredaId') === $actor->assignedWoredaId
                    || self::nullableIntField($cargo, 'destinationWoredaId') === $actor->assignedWoredaId) return true;
            }
            return false;
        }
        if (in_array($role, self::STATION, true)) {
            return $actor->assignedStationId !== null && $originStation === $actor->assignedStationId;
        }
        if ($role === 'CARGO_OWNER') {
            $ownerIds = $context['ownerCargoIds'] ?? [];
            foreach (($context['journeyCargos'] ?? []) as $cargo) {
                if (self::containsId($ownerIds, self::intField($cargo, 'id'))) return true;
            }
            return false;
        }
        if ($role === 'DRIVER') {
            return self::containsId($context['actorDriverIds'] ?? [], self::intField($journey, 'driverId'));
        }
        if ($role === 'TRANSPORT_OPERATOR') {
            return self::containsId($context['actorVehicleIds'] ?? [], self::intField($journey, 'vehicleId'));
        }

        return false;
    }

    public static function canMutateJourney(
        AuthenticatedActor $actor,
        array $journey,
        string $action,
        array $context = [],
    ): bool {
        if (!in_array($action, ['STATUS', 'LOCATION', 'CANCEL'], true)) return false;

        $role = $actor->roleCode;
        if ($role === 'FEDERAL_SUPER_ADMIN') return true;
        if (in_array($role, [
            'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER', 'CARGO_OWNER',
            'TRANSPORT_OPERATOR', 'FEDERAL_OFFICER',
        ], true)) return false;

        if ($role === 'DRIVER') {
            return $action !== 'CANCEL'
                && self::containsId($context['actorDriverIds'] ?? [], self::intField($journey, 'driverId'));
        }
        if (in_array($role, self::REGIONAL, true)) {
            return $actor->assignedRegionId !== null && (
                self::intField($journey, 'originRegionId') === $actor->assignedRegionId
                || self::intField($journey, 'destinationRegionId') === $actor->assignedRegionId
            );
        }
        if (in_array($role, ['ZONE_TRANSPORT_OFFICER', 'WOREDA_TRANSPORT_OFFICER'], true)) {
            return $action !== 'CANCEL' && self::canAccessJourney($actor, $journey, $context);
        }
        if (in_array($role, self::STATION, true)) {
            return $actor->assignedStationId !== null
                && self::nullableIntField($journey, 'originStationId') === $actor->assignedStationId;
        }

        return false;
    }

    public static function canAccessPayment(
        AuthenticatedActor $actor,
        array $cargo,
        ?string $ownerUserUid = null,
    ): bool {
        $role = $actor->roleCode;
        if (in_array($role, self::FEDERAL, true)) return true;
        if (in_array($role, self::REGIONAL, true)) {
            return $actor->assignedRegionId !== null
                && self::intField($cargo, 'loadingRegionId') === $actor->assignedRegionId;
        }
        if ($role === 'ZONE_TRANSPORT_OFFICER') {
            return $actor->assignedZoneId !== null
                && self::intField($cargo, 'loadingZoneId') === $actor->assignedZoneId;
        }
        if ($role === 'WOREDA_TRANSPORT_OFFICER') {
            return $actor->assignedWoredaId !== null
                && self::intField($cargo, 'loadingWoredaId') === $actor->assignedWoredaId;
        }
        if (in_array($role, self::STATION, true)) {
            return $actor->assignedStationId !== null
                && self::intField($cargo, 'loadingStationId') === $actor->assignedStationId;
        }
        if ($role === 'CARGO_OWNER') {
            return $ownerUserUid !== null && hash_equals($actor->uid, $ownerUserUid);
        }

        return false;
    }

    public static function canVerifyPayment(AuthenticatedActor $actor, int $cargoLoadingRegionId): bool
    {
        if (in_array($actor->roleCode, ['FEDERAL_SUPER_ADMIN', 'PAYMENT_RECONCILIATION_OFFICER'], true)) {
            return true;
        }
        return $actor->roleCode === 'REGIONAL_ADMIN'
            && $actor->assignedRegionId !== null
            && $actor->assignedRegionId === $cargoLoadingRegionId;
    }

    public static function canModifyTariffs(AuthenticatedActor $actor): bool
    {
        return in_array($actor->roleCode, ['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN'], true);
    }

    private static function intField(array $record, string $key): int
    {
        if (!isset($record[$key]) || !is_numeric($record[$key])) return 0;
        return (int) $record[$key];
    }

    private static function nullableIntField(array $record, string $key): ?int
    {
        if (!array_key_exists($key, $record) || $record[$key] === null || !is_numeric($record[$key])) return null;
        return (int) $record[$key];
    }

    private static function containsId(array $ids, int $id): bool
    {
        foreach ($ids as $candidate) {
            if (is_numeric($candidate) && (int) $candidate === $id) return true;
        }
        return false;
    }

    private function __construct()
    {
    }
}
