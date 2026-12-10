<?php
/**
 * safebrowsing.php — asks Google Safe Browsing whether a link posted in the
 * chat is a known phishing, malware or unwanted-software site, for the
 * "Open this link?" warning (js/link-guard.js).
 *
 * The key stays here instead of in the browser, and Google sees this
 * server's address, never the person's who's about to open the link. Nor
 * does it see the link: this uses the Safe Browsing API v5's hashes.search,
 * as Google recommends. The link is put in Safe Browsing's canonical form,
 * its host-suffix and path-prefix expressions are hashed with SHA-256, and
 * only the first 4 bytes of each hash go to Google. Google answers with the
 * full hashes of listed sites that start with those bytes (in binary
 * protobuf, the only form v5 answers in), and the match is made here.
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
 * Google offers the Safe Browsing API for non-commercial use; a commercial
 * site uses Google's Web Risk API instead.
 *
 * Key: set SAFE_BROWSING_API_KEY in the environment, or copy
 * safebrowsing-config.php.example to safebrowsing-config.php (next to this
 * file), or set the SAFE_BROWSING_API_KEY repository secret and the deploy
 * writes that file. It's never committed or deployed.
 */

declare(strict_types=1);

const SB_SEARCH_URL = 'https://safebrowsing.googleapis.com/v5/hashes:search';
const SB_MAX_URL    = 2048;
const SB_RATE_LIMIT = [300, 3600]; // default: 300 lookups an hour per visitor IP
const SB_CACHE_MIN  = 60;          // seconds
const SB_CACHE_MAX  = 86400;       // Google allows a clean answer to be kept a day at most
// ThreatType, by its number in Google's safebrowsing.proto (v5)
const SB_THREATS    = [1 => 'MALWARE', 2 => 'SOCIAL_ENGINEERING', 3 => 'UNWANTED_SOFTWARE', 4 => 'POTENTIALLY_HARMFUL_APPLICATION'];
// ThreatAttribute: UNSPECIFIED (disregard it, says Google), CANARY (not for enforcing) and
// FRAME_ONLY (only for frames, not a link opened in a tab)
const SB_IGNORE     = [0, 1, 2];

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

// ─── Safe Browsing's canonical form and expressions ──────────────────────────
// As Google's Safe Browsing documentation specifies them ("URLs and hashing").

/** Percent-unescape until nothing changes ("%2525" → "%"). */
function sb_unescape(string $s): string
{
    for ($i = 0; $i < 64; $i++) {
        $next = rawurldecode($s);
        if ($next === $s) break;
        $s = $next;
    }
    return $s;
}

/** Percent-escape what Safe Browsing escapes: bytes up to space, from DEL up, "#" and "%". */
function sb_escape(string $s): string
{
    return (string)preg_replace_callback('/[\x00-\x20\x7f-\xff#%]/', fn($m) => sprintf('%%%02X', ord($m[0])), $s);
}

/** An IPv4 address however it's written (3279880203, 0xC3.0x7f.0.11, 0303.127.11) as dotted decimal, or null. */
function sb_ipv4(string $host): ?string
{
    $parts = explode('.', $host);
    if (count($parts) > 4) return null;
    $nums = [];
    foreach ($parts as $p) {
        if (preg_match('/^0x([0-9a-f]*)$/i', $p, $m)) $nums[] = $m[1] === '' ? 0 : hexdec($m[1]);
        elseif (preg_match('/^0[0-7]+$/', $p)) $nums[] = octdec($p);
        elseif (preg_match('/^(?:0|[1-9][0-9]*)$/', $p)) $nums[] = (float)$p;
        else return null;
    }
    $last = array_pop($nums);
    foreach ($nums as $n) if ($n > 255) return null;
    if ($last >= 256 ** (4 - count($nums))) return null;
    $bytes = $nums;
    for ($i = 3 - count($nums); $i >= 0; $i--) $bytes[] = (int)floor($last / 256 ** $i) % 256;
    return implode('.', array_map('intval', $bytes));
}

/** A path with "/./" and "/../" resolved and runs of slashes made one. */
function sb_path(string $path): string
{
    $segs = explode('/', (string)preg_replace('#/+#', '/', $path));
    $out = [];
    $n = count($segs);
    for ($i = 1; $i < $n; $i++) {
        $s = $segs[$i];
        if ($s === '.' || $s === '..') {
            if ($s === '..') array_pop($out);
            if ($i === $n - 1) $out[] = '';
            continue;
        }
        $out[] = $s;
    }
    return '/' . implode('/', $out);
}

/**
 * A link in Safe Browsing's canonical form: [host, path with its query]
 * ("http://www.GOOgle.com.../a//b/../c#x" → ["www.google.com", "/a/c"]), or
 * null for one with no host.
 */
function sb_canonical(string $url): ?array
{
    $url = trim(str_replace(["\t", "\r", "\n"], '', $url), " ");
    $hash = strpos($url, '#');
    if ($hash !== false) $url = substr($url, 0, $hash);
    if (!preg_match('#^[a-z][a-z0-9+.-]*://#i', $url)) $url = 'http://' . $url;
    $rest = substr($url, strpos($url, '://') + 3);
    $cut = strcspn($rest, '/?');
    [$authority, $tail] = [substr($rest, 0, $cut), substr($rest, $cut)];
    $at = strrpos($authority, '@');
    if ($at !== false) $authority = substr($authority, $at + 1);
    $authority = (string)preg_replace('/:\d*$/', '', $authority);

    $host = strtolower(sb_unescape($authority));
    $host = (string)preg_replace('/\.{2,}/', '.', trim($host, '.'));
    if ($host === '') return null;
    $host = sb_ipv4($host) ?? $host;

    if ($tail === '' || $tail[0] === '?') $tail = '/' . $tail;
    $q = strpos($tail, '?');
    $path = sb_path(sb_unescape($q === false ? $tail : substr($tail, 0, $q)));
    $query = $q === false ? '' : '?' . sb_unescape(substr($tail, $q + 1));
    return [sb_escape($host), sb_escape($path) . sb_escape($query)];
}

/**
 * The expressions a link is looked up by: up to 5 host suffixes (the host,
 * then from its last five labels down to two; an IP address only as itself)
 * times up to 6 path prefixes (the path with and without its query, then
 * "/" and up to three folders down).
 * @return string[] "host/path" strings
 */
function sb_expressions(string $host, string $path): array
{
    $hosts = [$host];
    if (!preg_match('/^\d+\.\d+\.\d+\.\d+$/', $host)) {
        $labels = explode('.', $host);
        $n = count($labels);
        for ($i = max(1, $n - 5); $i <= $n - 2; $i++) $hosts[] = implode('.', array_slice($labels, $i));
    }
    $paths = [$path];
    $q = strpos($path, '?');
    $bare = $q === false ? $path : substr($path, 0, $q);
    $paths[] = $bare;
    $dirs = explode('/', substr($bare, 1));
    array_pop($dirs); // the last part is a file (or nothing, after a slash)
    $prefix = '/';
    $paths[] = $prefix;
    foreach (array_slice($dirs, 0, 3) as $d) $paths[] = $prefix .= $d . '/';
    $out = [];
    foreach (array_unique($hosts) as $h) foreach (array_unique($paths) as $p) $out[$h . $p] = true;
    return array_keys($out);
}

// ─── Protobuf, as Google answers ─────────────────────────────────────────────

/** A message's fields, in order: [[number, value], …] (a varint as an int, a length-delimited field as bytes). */
function pb_fields(string $buf): array
{
    $out = [];
    $i = 0;
    $len = strlen($buf);
    $varint = function () use ($buf, $len, &$i): int {
        $v = 0;
        for ($shift = 0; $shift < 64; $shift += 7) {
            if ($i >= $len) throw new ProxyError('Google\'s answer was cut short.', 502);
            $b = ord($buf[$i++]);
            $v |= ($b & 0x7f) << $shift;
            if ($b < 0x80) return $v;
        }
        throw new ProxyError('Google\'s answer couldn\'t be read.', 502);
    };
    while ($i < $len) {
        $tag = $varint();
        [$field, $type] = [$tag >> 3, $tag & 7];
        if ($type === 0) $value = $varint();
        elseif ($type === 2) {
            $n = $varint();
            if ($n < 0 || $i + $n > $len) throw new ProxyError('Google\'s answer was cut short.', 502);
            $value = substr($buf, $i, $n);
            $i += $n;
        } elseif ($type === 1 || $type === 5) {
            $value = substr($buf, $i, $type === 1 ? 8 : 4);
            $i += $type === 1 ? 8 : 4;
        } else throw new ProxyError('Google\'s answer couldn\'t be read.', 502);
        $out[] = [$field, $value];
    }
    return $out;
}

/** A repeated enum, packed or not: its numbers. */
function pb_enums(array $fields, int $number): array
{
    $out = [];
    foreach ($fields as [$f, $v]) {
        if ($f !== $number) continue;
        if (is_int($v)) { $out[] = $v; continue; }
        foreach (pb_packed($v) as $n) $out[] = $n;
    }
    return $out;
}

function pb_packed(string $bytes): array
{
    $out = [];
    $v = 0;
    $shift = 0;
    foreach (str_split($bytes) as $c) {
        $b = ord($c);
        $v |= ($b & 0x7f) << $shift;
        if ($b < 0x80) { $out[] = $v; $v = 0; $shift = 0; } else $shift += 7;
    }
    return $out;
}

/**
 * Google's SearchHashesResponse, read against the link's own full hashes:
 * the threats listed for any of them (a CANARY or FRAME_ONLY listing left
 * out), and how long that may be kept.
 * @param string[] $mine the link's expressions' full SHA-256 hashes (raw)
 * @return array{threats: string[], ttl: int}
 */
function sb_verdict(string $proto, array $mine): array
{
    $threats = [];
    $seconds = 0;
    foreach (pb_fields($proto) as [$f, $v]) {
        if ($f === 2 && is_string($v)) { // cache_duration: google.protobuf.Duration
            foreach (pb_fields($v) as [$df, $dv]) if ($df === 1 && is_int($dv)) $seconds = $dv;
        }
        if ($f !== 1 || !is_string($v)) continue; // full_hashes: FullHash
        $hash = null;
        $details = [];
        foreach (pb_fields($v) as [$hf, $hv]) {
            if ($hf === 1 && is_string($hv)) $hash = $hv;
            if ($hf === 2 && is_string($hv)) $details[] = pb_fields($hv); // FullHashDetail
        }
        if ($hash === null || !in_array($hash, $mine, true)) continue;
        foreach ($details as $d) {
            $type = 0;
            foreach ($d as [$df, $dv]) if ($df === 1 && is_int($dv)) $type = $dv;
            if (isset(SB_THREATS[$type]) && !array_intersect(pb_enums($d, 2), SB_IGNORE)) $threats[SB_THREATS[$type]] = true;
        }
    }
    $threats = array_keys($threats);
    // A clean answer may be kept longer than Google's cache_duration, up to half an hour
    $ttl = max(SB_CACHE_MIN, min($threats ? SB_CACHE_MAX : 1800, $seconds));
    return ['threats' => $threats, 'ttl' => $ttl];
}

/** Google's reason in an error answer (a google.rpc.Status: its message), or "". */
function sb_error(string $body): string
{
    $json = json_decode($body, true);
    if (is_array($json)) return trim((string)($json['error']['message'] ?? ''));
    try {
        foreach (pb_fields($body) as [$f, $v]) if ($f === 2 && is_string($v) && mb_check_encoding($v, 'UTF-8')) return trim($v);
    } catch (ProxyError $e) { /* not protobuf either */ }
    return '';
}

/**
 * The hash prefixes to send for a link, and its full hashes to match.
 * @return array{prefixes: string[], hashes: string[]}
 */
function sb_hashes(string $url): array
{
    $canon = sb_canonical($url);
    if ($canon === null) throw new ProxyError('That isn\'t a web link.', 400);
    $hashes = array_map(fn($e) => hash('sha256', $e, true), sb_expressions($canon[0], $canon[1]));
    return ['prefixes' => array_values(array_unique(array_map(fn($h) => substr($h, 0, 4), $hashes))), 'hashes' => $hashes];
}

/** Ask Google about one link (or answer from the cache). */
function sb_lookup(string $key, string $url): array
{
    $file = cache_dir() . '/sb-' . sha1($url) . '.json';
    $cached = is_file($file) ? json_decode((string)file_get_contents($file), true) : null;
    if (is_array($cached) && ($cached['until'] ?? 0) > time() && is_array($cached['threats'] ?? null)) {
        return $cached['threats'];
    }
    $mine = sb_hashes($url);
    $query = 'alt=proto&key=' . rawurlencode($key); // v5 answers only in binary protobuf
    foreach ($mine['prefixes'] as $p) $query .= '&hashPrefixes=' . rawurlencode(base64_encode($p));
    $res = http_request('GET', SB_SEARCH_URL . '?' . $query, ['Accept: application/x-protobuf']);
    if ($res['status'] !== 200) {
        $why = str_replace($key, '…', mb_substr((string)preg_replace('/\s+/', ' ', sb_error($res['body'])), 0, 160));
        error_log('[firetable safebrowsing proxy] Google answered ' . $res['status'] . ': ' . ($why ?: bin2hex(substr($res['body'], 0, 120))));
        throw new ProxyError('Google answered: ' . ($why !== '' ? $why : 'error ' . $res['status']), 502);
    }
    $verdict = sb_verdict($res['body'], $mine['hashes']);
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
