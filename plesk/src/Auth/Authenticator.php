<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

use PDO;

/**
 * Composes Firebase identity verification with database-backed authorization.
 * HTTP controllers should call this service only after extracting a Bearer token.
 */
final class Authenticator
{
    public function __construct(
        private readonly FirebaseTokenVerifier $tokenVerifier,
        private readonly PDO $pdo,
    ) {
    }

    public function authenticate(string $bearerToken): AuthenticatedActor
    {
        $identity = $this->tokenVerifier->verify($bearerToken);
        return (new UserRepository($this->pdo))->findOrProvision($identity);
    }
}
