<?php

declare(strict_types=1);

namespace EthioCargo\Auth;

use Kreait\Firebase\Contract\Auth;
use Kreait\Firebase\Factory;
use RuntimeException;
use Throwable;

final class FirebaseTokenVerifier
{
    private ?Auth $auth = null;

    public function __construct(
        private readonly string $projectId,
        private readonly string $serviceAccountPath,
    ) {
    }

    public function verify(string $idToken): AuthenticatedIdentity
    {
        if ($idToken === '' || strlen($idToken) > 16384) {
            throw new RuntimeException('Invalid bearer token.');
        }

        $auth = $this->auth();

        try {
            // Firebase Admin verifies signature, issuer, audience and expiry.
            // Revocation checking is explicitly enabled to match the current Express API.
            $verified = $auth->verifyIdToken($idToken, true);
            $claims = $verified->claims();

            $uid = $claims->get('sub');
            if (!is_string($uid) || $uid === '') {
                throw new RuntimeException('Verified token has no subject.');
            }

            $email = $claims->get('email');
            $name = $claims->get('name');
            $emailVerified = $claims->get('email_verified', false);

            return new AuthenticatedIdentity(
                uid: $uid,
                email: is_string($email) ? strtolower($email) : null,
                displayName: is_string($name) ? $name : null,
                emailVerified: $emailVerified === true,
            );
        } catch (Throwable $error) {
            // Do not return token claims, service-account details or provider errors to clients.
            throw new RuntimeException('Firebase identity verification failed.', 0, $error);
        }
    }

    private function auth(): Auth
    {
        if ($this->auth instanceof Auth) {
            return $this->auth;
        }

        if ($this->projectId === '' || !is_file($this->serviceAccountPath) || !is_readable($this->serviceAccountPath)) {
            throw new RuntimeException('Firebase server configuration is unavailable.');
        }

        $factory = (new Factory())
            ->withProjectId($this->projectId)
            ->withServiceAccount($this->serviceAccountPath);

        $this->auth = $factory->createAuth();

        return $this->auth;
    }
}
