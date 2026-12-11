<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

final class RoleAuthorizer
{
    /**
     * Checks permissions already loaded from the roles table.
     * Call only after the user record is loaded and confirmed ACTIVE.
     */
    public static function hasAllPermissions(array $permissions, array $required): bool
    {
        foreach ($required as $permission) {
            if (!is_string($permission) || !in_array($permission, $permissions, true)) {
                return false;
            }
        }

        return true;
    }

    public static function hasAllowedRole(string $roleCode, array $allowedRoles): bool
    {
        return in_array($roleCode, $allowedRoles, true);
    }

    private function __construct()
    {
    }
}
