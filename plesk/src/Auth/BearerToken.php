<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

use RuntimeException;

final class BearerToken
{
    public static function fromServer(array $server): string
    {
        $header = $server['HTTP_AUTHORIZATION']
            ?? $server['REDIRECT_HTTP_AUTHORIZATION']
            ?? '';

        if (!is_string($header) || !preg_match('/^Bearer\s+(.+)$/i', trim($header), $matches)) {
            throw new RuntimeException('Authentication required.');
        }

        $token = trim($matches[1]);
        if ($token === '' || strlen($token) > 16384) {
            throw new RuntimeException('Invalid bearer token.');
        }

        return $token;
    }
}
