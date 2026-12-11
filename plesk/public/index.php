<?php

declare(strict_types=1);

use EthioCargo\Http\AuthGuard;
use EthioCargo\Http\JsonResponse;
use EthioCargo\Http\Router;

require dirname(__DIR__) . '/vendor/autoload.php';

$router = new Router();

$router->get('/api/me', static function (): void {
    $actor = AuthGuard::requireActor();
    JsonResponse::send(['user' => $actor]);
});


$geographyHandler = static function (string $resource): void {
    $actor = AuthGuard::requireActor();
    $parseId = static function (string $key): ?int {
        $value = $_GET[$key] ?? null;
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value) || !ctype_digit($value) || (int) $value < 1) {
            JsonResponse::send(['ok' => false, 'error' => 'invalid_query_parameter', 'parameter' => $key], 400);
        }
        return (int) $value;
    };

    try {
        $repository = new EthioCargo\Domain\\GeographyRepository(EthioCargo\\Database::connection());
        $rows = match ($resource) {
            'regions' => $repository->regions($actor),
            'zones' => $repository->zones($actor, $parseId('regionId')),
            'woredas' => $repository->woredas($actor, $parseId('zoneId')),
            'loading-stations' => $repository->stations($actor, $parseId('regionId'), $parseId('woredaId')),
            'checkpoints' => $repository->checkpoints($actor),
            default => [],
        };
        $responseKey = $resource === 'loading-stations' ? 'loadingStations' : $resource;
        JsonResponse::send([$responseKey => $rows]);
    } catch (Throwable $error) {
        error_log('Geography endpoint failed (' . $resource . '): ' . get_class($error));
        JsonResponse::send(['ok' => false, 'error' => 'geography_service_unavailable'], 500);
    }
};

$router->get('/api/regions', static function () use ($geographyHandler): void {
    $geographyHandler('regions');
});
$router->get('/api/zones', static function () use ($geographyHandler): void {
    $geographyHandler('zones');
});
$router->get('/api/woredas', static function () use ($geographyHandler): void {
    $geographyHandler('woredas');
});
$router->get('/api/loading-stations', static function () use ($geographyHandler): void {
    $geographyHandler('loading-stations');
});
$router->get('/api/checkpoints', static function () use ($geographyHandler): void {
    $geographyHandler('checkpoints');
});


$router->get('/api/cargo', static function (): void {
    $actor = AuthGuard::requireActor();
    $search = trim((string) ($_GET['q'] ?? ''));
    $status = strtoupper(trim((string) ($_GET['status'] ?? '')));
    $regionRaw = $_GET['regionId'] ?? null;

    if (strlen($search) > 120 || strlen($status) > 32) {
        JsonResponse::send(['ok' => false, 'error' => 'invalid_query_parameter'], 400);
    }

    $regionId = null;
    if ($regionRaw !== null && $regionRaw !== '') {
        if (!is_string($regionRaw) || !ctype_digit($regionRaw) || (int) $regionRaw < 1) {
            JsonResponse::send(['ok' => false, 'error' => 'invalid_query_parameter', 'parameter' => 'regionId'], 400);
        }
        $regionId = (int) $regionRaw;
    }

    try {
        $repository = new EthioCargo\\Domain\\CargoRepository(EthioCargo\\Database::connection());
        $cargos = $repository->listVisible($actor, $search, $status, $regionId);
        JsonResponse::send(['cargos' => $cargos]);
    } catch (\\DomainException $error) {
        JsonResponse::send(['ok' => false, 'error' => 'region_access_denied'], 403);
    } catch (Throwable $error) {
        error_log('Cargo list endpoint failed: ' . get_class($error));
        JsonResponse::send(['ok' => false, 'error' => 'cargo_service_unavailable'], 500);
    }
});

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
