<?php

declare(strict_types=1);

use EthioCargo\Auth\AuthenticatedActor;
use EthioCargo\Auth\JurisdictionPolicy;

require dirname(__DIR__) . '/vendor/autoload.php';

function actor(string $role, ?int $region = null, ?int $zone = null, ?int $woreda = null, ?int $station = null, string $uid = 'firebase-user-1'): AuthenticatedActor
{
    return new AuthenticatedActor(
        id: 1,
        uid: $uid,
        email: 'test@example.invalid',
        fullName: 'Policy Test',
        phone: null,
        roleCode: $role,
        scopeLevel: 'TEST',
        permissions: [],
        assignedRegionId: $region,
        assignedZoneId: $zone,
        assignedWoredaId: $woreda,
        assignedStationId: $station,
        institutionName: null,
        status: 'ACTIVE',
    );
}

function expect(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
}

$cargo = [
    'id' => 51,
    'loadingRegionId' => 4,
    'loadingZoneId' => 40,
    'loadingWoredaId' => 401,
    'loadingStationId' => 4001,
    'destinationRegionId' => 6,
    'destinationZoneId' => 60,
    'destinationWoredaId' => 601,
    'vehicleId' => 71,
    'driverId' => 81,
];

expect(JurisdictionPolicy::canAccessCargo(actor('REGIONAL_ADMIN', region: 4), $cargo), 'regional actor sees cargo loaded in assigned region');
expect(!JurisdictionPolicy::canAccessCargo(actor('REGIONAL_ADMIN', region: 6), $cargo), 'regional actor cannot access cargo merely because destination is in region');
expect(JurisdictionPolicy::canAccessCargo(actor('ZONE_TRANSPORT_OFFICER', zone: 60), $cargo), 'zone actor can access cargo destined to assigned zone');
expect(!JurisdictionPolicy::canAccessCargo(actor('ZONE_TRANSPORT_OFFICER'), $cargo), 'unassigned zone actor is denied');
expect(JurisdictionPolicy::canAccessCargo(actor('CARGO_OWNER'), $cargo, ['ownerUserUid' => 'firebase-user-1']), 'cargo owner can access own cargo');
expect(!JurisdictionPolicy::canAccessCargo(actor('CARGO_OWNER'), $cargo, ['ownerUserUid' => 'someone-else']), 'cargo owner cannot access another owner cargo');
expect(JurisdictionPolicy::canAccessCargo(actor('DRIVER'), $cargo, ['actorDriverIds' => [81]]), 'linked driver can access assigned cargo');
expect(!JurisdictionPolicy::canAccessCargo(actor('DRIVER'), $cargo, ['actorDriverIds' => [82]]), 'unlinked driver is denied');

expect(JurisdictionPolicy::canMutateCargoJurisdiction(actor('FEDERAL_SUPER_ADMIN'), $cargo), 'federal super admin can mutate cargo jurisdiction');
expect(!JurisdictionPolicy::canMutateCargoJurisdiction(actor('FEDERAL_OFFICER', region: 4), $cargo), 'federal officer cannot mutate cargo jurisdiction');
expect(!JurisdictionPolicy::canMutateCargoJurisdiction(actor('REGIONAL_ADMIN', region: 6), $cargo), 'regional admin cannot mutate loading-region cargo outside assigned region');
expect(JurisdictionPolicy::canMutateCargoJurisdiction(actor('REGIONAL_ADMIN', region: 6), $cargo, true), 'destination jurisdiction can be allowed explicitly');

$journey = [
    'id' => 91,
    'vehicleId' => 71,
    'driverId' => 81,
    'originRegionId' => 4,
    'originStationId' => 4001,
    'destinationRegionId' => 6,
    'destinationWoredaId' => 601,
];
expect(JurisdictionPolicy::canAccessJourney(actor('REGIONAL_ADMIN', region: 6), $journey), 'regional actor can access journey entering assigned region');
expect(JurisdictionPolicy::canAccessJourney(actor('ZONE_TRANSPORT_OFFICER', zone: 40), $journey, ['stationZoneById' => [4001 => 40]]), 'zone actor can access journey originating at assigned zone');
expect(!JurisdictionPolicy::canMutateJourney(actor('ZONE_TRANSPORT_OFFICER', zone: 40), $journey, 'CANCEL', ['stationZoneById' => [4001 => 40]]), 'zone actor cannot cancel journey');
expect(JurisdictionPolicy::canMutateJourney(actor('DRIVER'), $journey, 'LOCATION', ['actorDriverIds' => [81]]), 'linked driver can update journey location');
expect(!JurisdictionPolicy::canMutateJourney(actor('DRIVER'), $journey, 'CANCEL', ['actorDriverIds' => [81]]), 'driver cannot cancel journey');

expect(JurisdictionPolicy::canAccessPayment(actor('CARGO_OWNER'), $cargo, 'firebase-user-1'), 'cargo owner can access own payment');
expect(!JurisdictionPolicy::canAccessPayment(actor('CARGO_OWNER'), $cargo, 'other-user'), 'cargo owner cannot access another payment');
expect(JurisdictionPolicy::canVerifyPayment(actor('PAYMENT_RECONCILIATION_OFFICER'), 999), 'payment reconciliation officer can verify payment');
expect(!JurisdictionPolicy::canVerifyPayment(actor('REGIONAL_TRANSPORT_OFFICER', region: 4), 4), 'regional transport officer cannot verify payment');
expect(JurisdictionPolicy::canVerifyPayment(actor('REGIONAL_ADMIN', region: 4), 4), 'regional admin can verify payment in assigned region');
expect(JurisdictionPolicy::canModifyTariffs(actor('FEDERAL_SUPER_ADMIN')), 'federal super admin can modify tariffs');
expect(!JurisdictionPolicy::canModifyTariffs(actor('AUDITOR')), 'auditor cannot modify tariffs');

fwrite(STDOUT, "PASS: jurisdiction policy assertions completed.\n");
