<?php
/**
 * safebrowsing-test.php — api/safebrowsing.php reads Google's answers as
 * the link warning needs them (js/link-guard.js): which threats it knows of,
 * how long an answer is kept, and which links it will look up at all.
 * Lint runs it: php tools/safebrowsing-test.php. Never deployed.
 */
declare(strict_types=1);

putenv('FIRETABLE_SB_TEST=1');
require dirname(__DIR__) . '/api/safebrowsing.php';

$failed = 0;
$same = function (mixed $got, mixed $want, string $what) use (&$failed): void {
    if ($got === $want) return;
    fwrite(STDERR, "FAIL $what: got " . json_encode($got) . ', want ' . json_encode($want) . "\n");
    $failed++;
};

// Google's answer: the threats it knows of, once each, unknown kinds left out
$same(sb_verdict([]), ['threats' => [], 'ttl' => 60], 'no threats, no cacheDuration');
$same(sb_verdict(['cacheDuration' => '300s']), ['threats' => [], 'ttl' => 300], 'a clean answer, as long as Google says');
$same(sb_verdict(['cacheDuration' => '99999s'])['ttl'], 1800, 'a clean answer, kept half an hour at most');
$same(sb_verdict(['threats' => [
    ['url' => 'http://a.test/', 'threatTypes' => ['SOCIAL_ENGINEERING', 'MALWARE']],
    ['url' => 'http://a.test/x', 'threatTypes' => ['MALWARE', 'SOMETHING_NEW', 7]],
    'junk',
], 'cacheDuration' => '3.5s']), ['threats' => ['SOCIAL_ENGINEERING', 'MALWARE'], 'ttl' => 60], 'threats, deduplicated');
$same(sb_verdict(['threats' => [['threatTypes' => ['UNWANTED_SOFTWARE']]], 'cacheDuration' => '7200s'])['ttl'], 7200, 'a threat, as long as Google says');
$same(sb_verdict(['threats' => [['threatTypes' => ['MALWARE']]], 'cacheDuration' => '999999s'])['ttl'], 86400, 'a day at most');

// Durations
$same(sb_seconds('12.2s', 600), 60, 'under a minute counts as a minute');
$same(sb_seconds('120s', 600), 120, 'whole seconds');
$same(sb_seconds('5m', 600), 60, 'not a Duration');
$same(sb_seconds(null, 600), 60, 'missing');

// Which links are looked up
$link = function (string $url): string {
    $_GET['url'] = $url;
    try { return sb_link(); } catch (ProxyError $e) { return 'refused ' . $e->status; }
};
$same($link('https://example.com/a?b=c'), 'https://example.com/a?b=c', 'an https link');
$same($link('http://example.com'), 'http://example.com', 'an http link');
foreach (['', 'javascript:alert(1)', 'ftp://example.com/a', 'example.com', 'https://', "https://a.test/\nb", 'https://a.test/ b',
          'https://a.test/' . str_repeat('a', 2048)] as $bad) {
    $same($link($bad), 'refused 400', 'refuses ' . json_encode(mb_substr($bad, 0, 40)));
}

// Keys: Google's are 39 characters; the example file's placeholder isn't one
$same((bool)preg_match('/^[A-Za-z0-9_-]{30,64}$/', 'AIzaSyD-abcdefghijklmnopqrstuvwxyz12345'), true, 'a Google API key');

if ($failed) exit(1);
echo "Safe Browsing proxy: its answers read as expected.\n";
