<?php

declare(strict_types=1);

namespace EthioCargo\Http;

use EthioCargo\Auth\AccountSuspendedException;
use EthioCargo\Auth\AuthenticatedActor;
use EthioCargo\Auth\BearerToken;
use EthioCargo\Auth\FirebaseTokenVerifier;
use EthioCargo\Auth\UserRepository;
use EthioCargo\Database;
use Throwable;

final class AuthGuard
{
    public static function requireActor(): AuthenticatedActor
    {
        $projectId = (string) (getenv('FIREBASE_PROJECT_ID') ?: '');
        $credentialsPath = (string) (getenv('FIREBASE_CREDENTIALS_PATH') ?: '');

        if ($projectId === '' || $credentialsPath === '') {
            JsonResponse::send(['ok' => false, 'error' => 'authentication_not_configured'], 503);
        }

        try {
            $token = BearerToken::fromServer($_SERVER);
        } catch (Throwable) {
            JsonResponse::send(['ok' => false, 'error' => 'authentication_required'], 401);
        }

        // Separate provider verification from database access so failures are
        // mapped accurately and neither class of internal error leaks to clients.
        try {
            $identity = (new FirebaseTokenVerifier($projectId, $credentialsPath))->verify($token);
        } catch (Throwable) {
            JsonResponse::send(['ok' => false, 'error' => 'invalid_or_expired_session'], 401);
        }

        try {
            return (new UserRepository(Database::connection()))->findOrProvision($identity);
        } catch (AccountSuspendedException) {
            JsonResponse::send(['ok' => false, 'error' => 'account_suspended'], 403);
        } catch (Throwable $error) {
            error_log('Authenticated account lookup failed: ' . get_class($error));
            JsonResponse::send(['ok' => false, 'error' => 'authentication_service_unavailable'], 500);
        }
    }

    private function __construct()
    {
    }
}
