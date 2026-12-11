<?php

declare(strict_types=1);

use EthioCargo\Http\AuthGuard;
use EthioCargo\Http\JsonResponse;
use EthioCargo\Http\Router;

require dirname(__DIR__) . '/vendor/autoload.php';

$router = new Router();

$router->get('/api/me', static function (): void {\n    $actor = AuthGuard::requireActor();\n    JsonResponse::send(['user' => $actor]);\n});

$router->get('/api/health', static function (): void {
    JsonResponse::send([
        'ok' => true,
        'service' => 'ethio-cargo-control-api',
        'environment' => 'plesk-migration',
        'database' => 'not_checked',
    ]);
});

$router->get('/api/health/ready', static function (): void {
    try {
        EthioCargo\Database::connection()->query('SELECT 1');
        JsonResponse::send([
            'ok' => true,
            'service' => 'ethio-cargo-control-api',
            'database' => 'connected',
        ]);
    } catch (Throwable $error) {
        // Deliberately do not expose connection strings, SQL, paths, or exception details.
        JsonResponse::send([
            'ok' => false,
            'service' => 'ethio-cargo-control-api',
            'database' => 'unavailable',
        ], 503);
    }
});

$router->dispatch(
    $_SERVER['REQUEST_METHOD'] ?? 'GET',
    parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/'
);
