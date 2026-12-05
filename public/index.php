<?php

declare(strict_types=1);

// PHP yerleşik sunucusunda statik dosyaları doğrudan servis et.
if (PHP_SAPI === 'cli-server') {
    $file = __DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if (is_file($file)) {
        return false;
    }
}

require dirname(__DIR__) . '/app/helpers.php';
require dirname(__DIR__) . '/app/seo.php';

date_default_timezone_set('Europe/Istanbul');
ini_set('display_errors', config('debug') ? '1' : '0');
error_reporting(E_ALL);

session_start([
    'cookie_httponly' => true,
    'cookie_samesite' => 'Lax',
    'cookie_secure'   => is_https(),
]);

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Frame-Options: SAMEORIGIN');

$path   = rtrim(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/', '/') ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Chartering Desk ve API
if (str_starts_with($path, '/api/') || $path === '/chartering' || $path === '/panel' || str_starts_with($path, '/panel/')) {
    require dirname(__DIR__) . '/app/panel/bootstrap.php';
    handle_panel($path, $method);
}

if ($path === '/robots.txt') {
    robots_txt();
}

// Başka sayfa yok: her adres Desk'e gider
redirect('/chartering');
