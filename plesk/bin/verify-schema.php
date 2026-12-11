<?php

declare(strict_types=1);

use EthioCargo\Database;

require dirname(__DIR__) . '/vendor/autoload.php';

$expectedTables = [
    'approval_requests', 'audit_logs', 'cargo_categories', 'cargo_movements',
    'cargo_owners', 'checkpoints', 'delivery_confirmations', 'drivers',
    'fee_schedules', 'freight_destinations', 'government_receipts', 'journeys',
    'journey_status_history', 'loading_activity_events', 'loading_point_details',
    'loading_stations', 'map_verification_records', 'notifications', 'payments',
    'regions', 'roles', 'system_settings', 'transport_operators',
    'vehicle_destination_assignments', 'vehicle_location_events', 'vehicles',
    'woredas', 'zones', 'users',
];

$expectedRoles = [
    'FEDERAL_SUPER_ADMIN', 'FEDERAL_OFFICER', 'REGIONAL_ADMIN',
    'REGIONAL_TRANSPORT_OFFICER', 'ZONE_TRANSPORT_OFFICER',
    'WOREDA_TRANSPORT_OFFICER', 'LOADING_STATION_ADMIN',
    'CARGO_REGISTRATION_OFFICER', 'PAYMENT_RECONCILIATION_OFFICER',
    'AUDITOR', 'TRANSPORT_OPERATOR', 'DRIVER', 'CARGO_OWNER',
];

try {
    $pdo = Database::connection();
    $actualTables = $pdo->query(
        "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
    )->fetchAll(PDO::FETCH_COLUMN);

    $missingTables = array_values(array_diff($expectedTables, $actualTables));
    $actualRoles = $pdo->query('SELECT code FROM roles ORDER BY code')->fetchAll(PDO::FETCH_COLUMN);
    $missingRoles = array_values(array_diff($expectedRoles, $actualRoles));
    $unexpectedRoles = array_values(array_diff($actualRoles, $expectedRoles));

    $result = [
        'database_connection' => 'ok',
        'expected_table_count' => count($expectedTables),
        'actual_table_count' => count($actualTables),
        'missing_tables' => $missingTables,
        'expected_role_count' => count($expectedRoles),
        'actual_role_count' => count($actualRoles),
        'missing_roles' => $missingRoles,
        'unexpected_roles' => $unexpectedRoles,
    ];

    $ok = $missingTables === [] && $missingRoles === [] && $unexpectedRoles === [];
    $result['schema_check'] = $ok ? 'passed' : 'failed';

    fwrite(STDOUT, json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . PHP_EOL);
    exit($ok ? 0 : 1);
} catch (Throwable $error) {
    fwrite(STDERR, "Schema verification failed. Check PHP extensions and database configuration; details are intentionally not exposed.\n");
    exit(2);
}
