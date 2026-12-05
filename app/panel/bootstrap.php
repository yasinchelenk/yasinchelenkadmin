<?php

declare(strict_types=1);

require __DIR__ . '/core/db.php';
require __DIR__ . '/core/router.php';
require __DIR__ . '/core/auth.php';
require __DIR__ . '/core/entity.php';
require __DIR__ . '/core/history.php';
require __DIR__ . '/core/live.php';
require __DIR__ . '/core/settings.php';

foreach ([...(glob(__DIR__ . '/lib/*.php') ?: []), ...(glob(__DIR__ . '/modules/*.php') ?: [])] as $module) {
    require $module;
}

/** /chartering (tek sayfa uygulama) ve /api/* */
function handle_panel(string $path, string $method): never
{
    date_default_timezone_set('Europe/Istanbul');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');

    auth_routes();
    history_routes();
    live_routes();
    settings_routes();
    foreach (get_defined_functions()['user'] as $fn) {
        if (str_starts_with($fn, 'module_routes_')) {
            $fn();
        }
    }

    if (str_starts_with($path, '/api/')) {
        dispatch_api($method, $path);
    }

    if ($path === '/chartering') {
        db(); // ilk açılışta şemayı kurar
        render('chartering/shell', []);
        exit;
    }

    redirect('/chartering');
}

/**
 * Tüm modüller import map ile tek bir sürümlü adrese bağlanır:
 * - "../core/dom.js" ile "dom.js?v=…" aynı modül olur (iki kez çalışmaz),
 * - dosya değişince ?v= değişir, tarayıcı ve Cloudflare eski kopyayı kullanmaz.
 * @return array<string, string>
 */
function panel_import_map(): array
{
    $assets = dirname(__DIR__, 2) . '/public/assets/';
    $modules = [];
    foreach (['panel/*.js', 'panel/core/*.js', 'panel/tabs/*.js', 'panel/chartering/*.js', 'panel/chartering/engine/*.js', 'panel/chartering/engine/sof/*.js'] as $pattern) {
        foreach (glob($assets . $pattern) ?: [] as $file) {
            $rel = substr($file, strlen($assets));
            $modules['/assets/' . $rel] = asset($rel);
        }
    }

    return $modules;
}
