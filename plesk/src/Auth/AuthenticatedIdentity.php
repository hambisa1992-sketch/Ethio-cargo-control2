<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

final readonly class AuthenticatedIdentity
{
    public function __construct(
        public string $uid,
        public ?string $email,
        public ?string $displayName,
        public bool $emailVerified,
    ) {
    }
}
