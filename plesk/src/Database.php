<?php

declare(strict_types=1);

namespace EthioCargo;

use PDO;
use RuntimeException;

final class Database
{
    private static ?PDO $connection = null;

    public static function connection(): PDO
    {
        if (self::$connection instanceof PDO) {
            return self::$connection;
        }

        $host = self::requiredEnv('DB_HOST');
        $name = self::requiredEnv('DB_NAME');
        $user = self::requiredEnv('DB_USER');
        $password = self::requiredEnv('DB_PASSWORD');
        $port = getenv('DB_PORT') ?: '3306';

        if (!ctype_digit((string) $port)) {
            throw new RuntimeException('Database configuration is invalid.');
        }

        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $host,
            $port,
            $name
        );

        self::$connection = new PDO($dsn, $user, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
            PDO::ATTR_TIMEOUT => 5,
        ]);

        return self::$connection;
    }

    private static function requiredEnv(string $key): string
    {
        $value = getenv($key);
        if ($value === false || $value === '') {
            throw new RuntimeException('Required database configuration is missing.');
        }

        return $value;
    }
}
