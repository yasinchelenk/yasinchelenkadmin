<?php

/*
 * Sunucuya özel ayarlar. Bu dosyayı app/config.local.php adıyla kopyalayın; o dosya repoya girmez
 * ve yayın (deploy) sırasında ezilmez. Yalnızca değiştirmek istediğiniz anahtarları yazın.
 * İç içe anahtarlar tek tek ezilir ('agency' => ['phone' => …] yalnızca telefonu değiştirir).
 * Şifreler ve API anahtarları burada değil kök dizindeki .env dosyasında tutulur.
 */
return [
    'debug' => false,
    // 'site'   => ['url' => 'https://poseidon.oscchartering.com'],
    // 'desk'   => [
    //     'title'   => 'Poseidon',                    // sekme başlığı, üst çubuk ve giriş ekranı
    //     'logo'    => '',                            // ör. '/uploads/logo.png' (public/uploads'a yüklenir; svg orada engelli)
    //     'favicon' => '',                            // boşsa /assets/img/favicon.svg
    // ],
    // 'agency' => [
    //     'name'       => 'OSC Chartering Ltd.',
    //     'short_name' => 'OSC Chartering',
    //     'phone'      => '+90 (…)',
    //     'email'      => 'info@oscchartering.com',
    //     'address'    => '…',
    // ],
];
