<?php

declare(strict_types=1);

function config(string $key, mixed $default = null): mixed
{
    // config.local.php (repoya girmez) sunucuya / makineye özel değerleri ezer
    static $config = config_merge(
        require __DIR__ . '/config.php',
        is_file(__DIR__ . '/config.local.php') ? require __DIR__ . '/config.local.php' : [],
    );

    $value = $config;
    foreach (explode('.', $key) as $part) {
        if (!is_array($value) || !array_key_exists($part, $value)) {
            return $default;
        }
        $value = $value[$part];
    }

    return $value;
}

/**
 * config.local.php'yi varsayılanların üstüne yazar: iç içe anahtarlar tek tek ezilir ('agency' => ['phone' => …] yalnızca
 * telefonu değiştirir), listeler ('langs', 'shortcuts') bütün olarak değişir — array_replace_recursive gibi sıra sıra karışmaz.
 */
function config_merge(array $base, array $over): array
{
    foreach ($over as $key => $value) {
        $nested = is_array($value) && !array_is_list($value) && is_array($base[$key] ?? null) && !array_is_list($base[$key]);
        $base[$key] = $nested ? config_merge($base[$key], $value) : $value;
    }

    return $base;
}

/** Yalnızca Chartering Desk kurulumu mu? (config → instance.mode; bu repoda varsayılan "chartering") */
function chartering_instance(): bool
{
    return config('instance.mode') === 'chartering';
}

/** Sitenin alan adı (site.url'den): "poseidon.oscchartering.com" */
function site_host(): string
{
    return (string) parse_url((string) config('site.url'), PHP_URL_HOST);
}

/** Chartering Desk'in tam adresi: "https://poseidon.oscchartering.com/chartering" (dış servislere giden User-Agent'ta) */
function desk_url(): string
{
    return rtrim((string) config('site.url'), '/') . '/chartering';
}

/** HTML çıktısı için kaçış. */
function e(?string $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function asset(string $path): string
{
    $file = dirname(__DIR__) . '/public/assets/' . ltrim($path, '/');
    $version = is_file($file) ? filemtime($file) : time();

    return '/assets/' . ltrim($path, '/') . '?v=' . $version;
}

/** @param array<string, mixed> $data */
function render(string $template, array $data = []): void
{
    extract($data, EXTR_SKIP);
    require dirname(__DIR__) . "/templates/{$template}.php";
}

function redirect(string $to): never
{
    header('Location: ' . $to, true, 303);
    exit;
}

function csrf_token(): string
{
    return $_SESSION['_csrf'] ??= bin2hex(random_bytes(32));
}

// ---- Cloudflare arkasında çalışma

/** Cloudflare'in yayımladığı IP aralıkları (https://www.cloudflare.com/ips, 2026-10-26) */
const CLOUDFLARE_RANGES = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
    '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
    '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];

function ip_in_range(string $ip, string $cidr): bool
{
    [$subnet, $bits] = explode('/', $cidr);
    $ipBin = @inet_pton($ip);
    $subnetBin = @inet_pton($subnet);
    if ($ipBin === false || $subnetBin === false || strlen($ipBin) !== strlen($subnetBin)) {
        return false;
    }
    $bytes = intdiv((int) $bits, 8);
    $rest = (int) $bits % 8;
    if (substr($ipBin, 0, $bytes) !== substr($subnetBin, 0, $bytes)) {
        return false;
    }
    if ($rest === 0) {
        return true;
    }
    $mask = (0xff << (8 - $rest)) & 0xff;

    return (ord($ipBin[$bytes]) & $mask) === (ord($subnetBin[$bytes]) & $mask);
}

/** İstek gerçekten Cloudflare sunucusundan mı geldi? (başlıklar ancak o zaman güvenilir) */
function via_cloudflare(): bool
{
    $remote = (string) ($_SERVER['REMOTE_ADDR'] ?? '');

    return $remote !== '' && array_any(CLOUDFLARE_RANGES, fn($cidr) => ip_in_range($remote, $cidr));
}

/** Ziyaretçinin gerçek IP'si: Cloudflare'den geliyorsa CF-Connecting-IP, değilse REMOTE_ADDR */
function client_ip(): string
{
    $cf = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? null;
    if ($cf && via_cloudflare() && filter_var($cf, FILTER_VALIDATE_IP)) {
        return $cf;
    }

    return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

function is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }

    return via_cloudflare() && str_contains((string) ($_SERVER['HTTP_CF_VISITOR'] ?? ''), '"https"');
}
