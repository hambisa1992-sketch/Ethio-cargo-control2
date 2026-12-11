<?php

declare(strict_types=1);

namespace EthioCargo\Http;

final class Router
{
    /** @var array<string, array<string, callable>> */
    private array $routes = [];

    public function get(string $path, callable $handler): void
    {
        $this->routes['GET'][$path] = $handler;
    }

    public function dispatch(string $method, string $path): void
    {
        $handler = $this->routes[$method][$path] ?? null;

        if ($handler === null) {
            JsonResponse::send([
                'ok' => false,
                'error' => 'not_found',
            ], 404);
        }

        $handler();
    }
}
