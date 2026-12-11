<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

final readonly class AuthenticatedActor
{
    /** Permissions and jurisdiction assignments are loaded from MySQL, never client input. */
    public function __construct(
        public int $id,
        public string $uid,
        public string $email,
        public string $fullName,
        public ?string $phone,
        public string $roleCode,
        public string $scopeLevel,
        public array $permissions,
        public ?int $assignedRegionId,
        public ?int $assignedZoneId,
        public ?int $assignedWoredaId,
        public ?int $assignedStationId,
        public ?string $institutionName,
        public string $status,
    ) {
    }
}
