<?php

declare(strict_types=1);

/** robots.txt: Chartering Desk arama motorlarına kapalıdır. */
function robots_txt(): never
{
    header('Content-Type: text/plain; charset=utf-8');
    exit("User-agent: *\nDisallow: /\n");
}
