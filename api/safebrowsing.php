<?php
/**
 * safebrowsing.php — asks Google Safe Browsing whether a link posted in the
 * chat is a known phishing, malware or unwanted-software site, for the
 * "Open this link?" warning (js/link-guard.js).
 *
 * The key stays here instead of in the browser, and Google sees this
 * server's address, never the person's who's about to open the link.
 *
 *   GET                 → { "ready": true|false } (is it set up?)
 *   GET ?url=<link>     → { "checked": true, "threats": ["SOCIAL_ENGINEERING", …] }
 *                         (an empty list: nothing known against it)
 *
 * Only http(s) links of at most 2,048 characters, from this site's pages,
 * within the rate limit. Answers are cached for as long as Google says (at
 * most a day), so a link posted to a busy room is looked up once. Errors come
 * back as { "error": "message" }: 400 not a link, 403 a request from another
 * website, 405 another method, 429 too many, 501 not set up, 502/504 Google
 * said no or didn't answer.
 *
 * Uses the Safe Browsing API v5 (urls.search), which Google offers for
 * non-commercial use; a commercial site uses Google's Web Risk API instead.
 *
 * Key: set SAFE_BROWSING_API_KEY in the environment, or copy
 * safebrowsing-config.php.example to safebrowsing-config.php (next to this
 * file), or set the SAFE_BROWSING_API_KEY repository secret and the deploy
 * writes that file. It's never committed or deployed.
 */

declare(strict_types=1);

const SB_SEARCH_URL = 'https://safebrowsing.googleapis.com/v5/urls:search';
const SB_MAX_URL    = 2048;
const SB_RATE_LIMIT = [300, 3600]; // default: 300 lookups an hour per visitor IP
const SB_CACHE_MIN  = 60;          // seconds
const SB_CACHE_MAX  = 86400;       // Google allows a clean answer to be kept a day at most
const SB_THREATS    = ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'];

require __DIR__ . '/common.php';
proxy_setup('safebrowsing', 'Safe Browsing', 'sb');

function sb_key(): string
{
    $key = config_secret('SAFE_BROWSING_API_KEY', 'api_key');
    return preg_match('/^[A-Za-z0-9_-]{30,64}$/', $key) ? $key : '';
}

/** The link to look up, checked: an absolute http(s) URL without spaces. */
function sb_link(): string
{
    $url = trim((string)($_GET['url'] ?? ''));
    $parts = parse_url($url);
    if ($url === '' || strlen($url) > SB_MAX_URL || preg_match('/[\s\x00-\x1f\x7f]/', $url)
        || !is_array($parts) || !in_array(strtolower((string)($parts['scheme'] ?? '')), ['http', 'https'], true)
        || (string)($parts['host'] ?? '') === '') {
        throw new ProxyError('That isn\'t a web link.', 400);
    }
    return $url;
}

/** "3.5s" (a protobuf Duration) as whole seconds, kept within the cache's bounds. */
function sb_seconds(mixed $duration, int $max): int
{
    $s = is_string($duration) && preg_match('/^(\d+(?:\.\d+)?)s$/', $duration, $m) ? (int)ceil((float)$m[1]) : 0;
    return max(SB_CACHE_MIN, min($max, $s));
}

/**
 * Google's answer as the page needs it: the kinds of threat it knows of, and
 * how long that may be kept.
 * @return array{threats: string[], ttl: int}
 */
function sb_verdict(array $json): array
{
    $threats = [];
    foreach ((array)($json['threats'] ?? []) as $t) {
        foreach (is_array($t) ? (array)($t['threatTypes'] ?? []) : [] as $type) {
            if (in_array($type, SB_THREATS, true)) $threats[$type] = true;
        }
    }
    $threats = array_keys($threats);
    // A clean answer may be kept longer than Google's cacheDuration, up to a day
    return ['threats' => $threats, 'ttl' => sb_seconds($json['cacheDuration'] ?? null, $threats ? SB_CACHE_MAX : 1800)];
}

/** Ask Google about one link (or answer from the cache). */
function sb_lookup(string $key, string $url): array
{
    $file = cache_dir() . '/sb-' . sha1($url) . '.json';
    $cached = is_file($file) ? json_decode((string)file_get_contents($file), true) : null;
    if (is_array($cached) && ($cached['until'] ?? 0) > time() && is_array($cached['threats'] ?? null)) {
        return $cached['threats'];
    }
    // alt=json: v5 answers in binary protobuf otherwise, whatever Accept says
    $res = http_request('GET', SB_SEARCH_URL . '?' . http_build_query(['urls' => $url, 'key' => $key, 'alt' => 'json']));
    $json = json_decode($res['body'], true);
    if ($res['status'] !== 200 || !is_array($json)) {
        $why = is_array($json) ? trim((string)($json['error']['message'] ?? '')) : '';
        $why = str_replace($key, '…', mb_substr(preg_replace('/\s+/', ' ', $why), 0, 160));
        error_log('[firetable safebrowsing proxy] Google answered ' . $res['status'] . ': ' . ($why ?: mb_substr($res['body'], 0, 300)));
        throw new ProxyError('Google answered: ' . ($why !== '' ? $why : 'error ' . $res['status']), 502);
    }
    $verdict = sb_verdict($json);
    $old = umask(0077);
    @file_put_contents($file, json_encode(['until' => time() + $verdict['ttl'], 'threats' => $verdict['threats']]), LOCK_EX);
    umask($old);
    // Now and then, clear out lookups that have expired
    if (mt_rand(1, 200) === 1) {
        foreach (glob(cache_dir() . '/sb-*.json') ?: [] as $f) {
            if (filemtime($f) < time() - SB_CACHE_MAX) @unlink($f);
        }
    }
    return $verdict['threats'];
}

if (PHP_SAPI === 'cli' && getenv('FIRETABLE_SB_TEST') === '1') return; // tools/safebrowsing-test.php loads the functions alone

proxy_run(function (): void {
    check_caller();
    $method = (string)($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method !== 'GET') {
        header('Allow: GET');
        throw new ProxyError('Ask with GET.', 405);
    }
    $key = sb_key();
    if (!isset($_GET['url'])) respond(200, ['ready' => $key !== '']);
    if ($key === '') throw new ProxyError('Link checks aren\'t set up on this server (no Safe Browsing key).', 501);
    $url = sb_link();
    rate_limit(1, SB_RATE_LIMIT);
    respond(200, ['checked' => true, 'threats' => sb_lookup($key, $url)], 300);
});
