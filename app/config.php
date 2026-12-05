<?php

declare(strict_types=1);

/**
 * Teknik ayarlar. Sunucuya özel değerler app/config.local.php'de (repoya girmez, yayında ezilmez; örnek: config.local.example.php).
 * Gizli değerler (SMTP şifresi, AIS anahtarları vb.) repoya girmez: kök dizindeki .env dosyasından okunur (ANAHTAR=değer satırları).
 */
$envFile = dirname(__DIR__) . '/.env';
if (is_file($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if (preg_match('/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/', $line, $m) && getenv($m[1]) === false) {
            putenv($m[1] . '=' . trim($m[2], "\"'"));
        }
    }
}
$env = fn(string $key, string $default = '') => getenv($key) === false ? $default : (string) getenv($key);

return [
    'site' => [
        'url' => 'https://poseidon.oscchartering.com',
    ],
    // Bu repo yalnızca Chartering Desk'tir: "/" ve diğer adresler /chartering'e gider,
    // yönetici dahil herkes yalnızca Chartering API'sini kullanır; kullanıcı yönetimi Desk'in içindedir.
    'instance' => [
        'mode' => 'chartering',
    ],
    // Chartering Desk'in adı ve görselleri (sekme başlığı, üst çubuk, giriş ekranı). Boş logo → ad yazı olarak görünür.
    'desk' => [
        'title'   => 'Chartering Desk',
        'logo'    => '',                       // ör. '/uploads/logo.png' ya da tam adres
        'favicon' => '',                       // boşsa /assets/img/favicon.svg
    ],
    // Mail gönderimi (lib/mail.php). Ayar yoksa mailler storage/outbox'a yazılır.
    'smtp' => [
        'host'    => $env('SMTP_HOST'),
        'port'    => (int) $env('SMTP_PORT', '587'),
        'user'    => $env('SMTP_USER'),
        'pass'    => $env('SMTP_PASS'),
        'secure'  => $env('SMTP_SECURE', 'tls'),        // tls | ssl | none
        'from'    => $env('MAIL_FROM'),
        'account' => $env('MAIL_ACCOUNT'),
        'outbox'  => $env('MAIL_OUTBOX') === '1',       // geliştirme: göndermek yerine storage/outbox'a yaz
    ],
    // Position Monitor: canlı AIS. Anahtarlar yalnızca sunucudaki .env'de, tarayıcıya gitmez.
    'ais' => [
        'pelyr_key'        => $env('PELYR_API_KEY'),
        'pelyr_per_minute' => (int) $env('PELYR_PER_MINUTE', '2'),      // planın dakika limiti (Free 2, Fleet 5, Horizon 60)
        'aisstream_key'    => $env('AISSTREAM_API_KEY'),
    ],
    // Market: "Update from HandyBulk" kendini tanıtan User-Agent ile gider; iletişim adresi .env'de (CHARTDESK_CONTACT), repoda değil.
    'handybulk' => [
        'contact' => $env('CHARTDESK_CONTACT'),
    ],
    // Firma bilgileri: iki adımlı doğrulama uygulamasındaki hesap adı, dış servislere giden User-Agent ve çıktılar.
    'agency' => [
        'name'       => 'OSC Chartering Ltd.',
        'short_name' => 'OSC Chartering',
        'phone'      => '',
        'phone_24h'  => '',
        'email'      => '',
        'address'    => '',
    ],
    // Hata ayrıntılarını göster. Canlıda kapalı kalır; yerelde APP_DEBUG=1 ya da app/config.local.php → 'debug' => true ile açılır.
    'debug' => getenv('APP_DEBUG') === '1',
];
