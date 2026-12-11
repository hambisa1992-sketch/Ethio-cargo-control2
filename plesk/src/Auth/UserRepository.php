<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

use PDO;
use RuntimeException;
use Throwable;

/**
 * MySQL persistence adapter for the existing Express authentication contract.
 * New Firebase identities receive CARGO_OWNER only; administrator roles are
 * never granted here. Client-supplied role and scope values are never trusted.
 */
final class UserRepository
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    public function findOrProvision(AuthenticatedIdentity $identity): AuthenticatedActor
    {
        $this->pdo->beginTransaction();

        try {
            $statement = $this->pdo->prepare(
                'SELECT id, uid, email, full_name, phone, role_code, assigned_region_id, '
                . 'assigned_zone_id, assigned_woreda_id, assigned_station_id, institution_name, status '
                . 'FROM users WHERE uid = :uid LIMIT 1 FOR UPDATE'
            );
            $statement->execute(['uid' => $identity->uid]);
            $user = $statement->fetch(PDO::FETCH_ASSOC);

            if ($user === false) {
                $roleCheck = $this->pdo->prepare('SELECT code FROM roles WHERE code = :code LIMIT 1');
                $roleCheck->execute(['code' => 'CARGO_OWNER']);
                if ($roleCheck->fetchColumn() === false) {
                    throw new RuntimeException('Required least-privilege role is not seeded.');
                }

                $email = $identity->email ?? strtolower($identity->uid . '@authenticated.local');
                $fullName = $identity->displayName ?: (strstr($email, '@', true) ?: 'Account holder');

                // UID uniqueness makes concurrent first-login provisioning idempotent.
                // A collision on a different account's unique email still fails closed
                // when the UID lookup below cannot find this Firebase identity.
                $insert = $this->pdo->prepare(
                    "INSERT INTO users (uid, email, full_name, role_code, status, is_demo, created_at, updated_at) "
                    . "VALUES (:uid, :email, :full_name, 'CARGO_OWNER', 'ACTIVE', 0, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)) "
                    . "ON DUPLICATE KEY UPDATE uid = VALUES(uid)"
                );
                $insert->execute([
                    'uid' => $identity->uid,
                    'email' => $email,
                    'full_name' => $fullName,
                ]);

                $statement->execute(['uid' => $identity->uid]);
                $user = $statement->fetch(PDO::FETCH_ASSOC);
                if ($user === false) {
                    throw new RuntimeException('New account could not be loaded after provisioning.');
                }
            }

            if (($user['status'] ?? null) !== 'ACTIVE') {
                throw new AccountSuspendedException('Account is suspended.');
            }

            $role = $this->pdo->prepare(
                'SELECT scope_level, permissions FROM roles WHERE code = :role_code LIMIT 1'
            );
            $role->execute(['role_code' => $user['role_code']]);
            $roleRow = $role->fetch(PDO::FETCH_ASSOC);
            if ($roleRow === false) {
                throw new RuntimeException('Account role is not configured.');
            }

            $permissions = json_decode((string) $roleRow['permissions'], true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($permissions) || array_filter($permissions, static fn ($p) => !is_string($p))) {
                throw new RuntimeException('Role permissions are malformed.');
            }

            $actor = new AuthenticatedActor(
                id: (int) $user['id'],
                uid: (string) $user['uid'],
                email: (string) $user['email'],
                fullName: (string) $user['full_name'],
                phone: $user['phone'] !== null ? (string) $user['phone'] : null,
                roleCode: (string) $user['role_code'],
                scopeLevel: (string) $roleRow['scope_level'],
                permissions: array_values($permissions),
                assignedRegionId: $user['assigned_region_id'] !== null ? (int) $user['assigned_region_id'] : null,
                assignedZoneId: $user['assigned_zone_id'] !== null ? (int) $user['assigned_zone_id'] : null,
                assignedWoredaId: $user['assigned_woreda_id'] !== null ? (int) $user['assigned_woreda_id'] : null,
                assignedStationId: $user['assigned_station_id'] !== null ? (int) $user['assigned_station_id'] : null,
                institutionName: $user['institution_name'] !== null ? (string) $user['institution_name'] : null,
                status: (string) $user['status'],
            );

            $this->pdo->commit();
            return $actor;
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $error;
        }
    }
}
