<?php
/**
 * imgbb.php — puts a picture pasted, dropped or picked in the chat on ImgBB
 * (https://api.imgbb.com/), so it's hosted there and never on this server.
 *
 * The ImgBB key stays here instead of in the browser: the page sends the
 * picture's bytes, this script checks them and passes them on, and answers
 * with ImgBB's address for it. Nothing is kept on this server.
 *
 *   GET                              → { "ready": true|false } (is it set up?)
 *   POST (body: the image's bytes,   → { "url": "https://i.ibb.co/…/image.webp",
 *         Content-Type: image/…,          "width": W, "height": H, "thumb": "…" }
 *         X-Id-Token: <the account's Firebase ID token>)
 *
 * Only JPEG, PNG, GIF and WebP, at most max_bytes (default 8 MB), from a
 * signed-in account of this room (its Firebase ID token is checked against
 * Google's keys, for the project named in config.js), within the rate limits.
 * Errors come back as { "error": "message" }: 400 not a picture, 401 not
 * signed in, 403 a request from another website, 405 another method, 413 too
 * big, 429 too many, 501 not set up, 502/504 ImgBB said no or didn't answer.
 *
 * Key: set IMGBB_API_KEY in the environment, or copy imgbb-config.php.example
 * to imgbb-config.php (next to this file), or set the IMGBB_API_KEY repository
 * secret and the deploy writes that file. It's never committed or deployed.
 */

declare(strict_types=1);

const IMGBB_UPLOAD_URL = 'https://api.imgbb.com/1/upload';
const IMGBB_CERTS_URL  = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const IMGBB_MAX_BYTES  = 8 * 1024 * 1024;
const IMGBB_MAX_SIDE   = 10000;
const IMGBB_RATE_LIMIT = [30, 3600]; // default: 30 pictures an hour, per account and per IP
const IMGBB_TYPES      = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/gif' => 'gif', 'image/webp' => 'webp'];
// ImgBB's picture addresses: i.ibb.co, and i.ibb.co.com where .co is blocked
const IMGBB_HOSTED     = '#^https://(?:[a-z0-9-]+\.)*ibb\.co(?:\.com)?/[A-Za-z0-9._%~+/-]+\.(?:jpe?g|png|gif|webp)$#i';

require __DIR__ . '/common.php';
proxy_setup('imgbb', 'image upload', 'imgbb');

function imgbb_key(): string
{
    $key = config_secret('IMGBB_API_KEY', 'api_key');
    return preg_match('/^[A-Za-z0-9]{16,64}$/', $key) ? $key : '';
}

/**
 * The Firebase project whose accounts may upload: the config's
 * firebase_project, or else the one config.js (the site's own, one folder up)
 * names, read as text and never run.
 */
function imgbb_project(): string
{
    $id = (string)(load_config()['firebase_project'] ?? getenv('FIREBASE_PROJECT_ID') ?: '');
    if ($id === '') {
        $js = @file_get_contents(dirname(__DIR__) . '/config.js') ?: '';
        if (preg_match('/\bprojectId\s*:\s*["\']([a-z0-9-]{4,40})["\']/', $js, $m)
            || preg_match('/\bauthDomain\s*:\s*["\']([a-z0-9-]{4,40})\.(?:firebaseapp\.com|web\.app)["\']/', $js, $m)
            || preg_match('/\bdatabaseURL\s*:\s*["\']https:\/\/([a-z0-9-]{4,40})(?:-default-rtdb)?\.(?:firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)/', $js, $m)) {
            $id = $m[1];
        }
    }
    return preg_match('/^[a-z0-9-]{4,40}$/', $id) ? $id : '';
}

function b64url(string $s): string
{
    return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
}

/** Google's keys for Firebase ID tokens ({kid: PEM}), cached as long as Google says. */
function imgbb_certs(): array
{
    $file = cache_dir() . '/securetoken-certs.json';
    $cached = is_file($file) ? json_decode((string)file_get_contents($file), true) : null;
    if (is_array($cached) && ($cached['until'] ?? 0) > time() && is_array($cached['certs'] ?? null)) return $cached['certs'];

    $res = http_request('GET', IMGBB_CERTS_URL);
    $certs = json_decode($res['body'], true);
    if ($res['status'] !== 200 || !is_array($certs) || !$certs) {
        if (is_array($cached['certs'] ?? null)) return $cached['certs']; // stale beats none
        throw new ProxyError('Could not check your sign-in right now. Try again in a moment.', 502);
    }
    $old = umask(0077);
    @file_put_contents($file, json_encode(['until' => time() + 3600, 'certs' => $certs]), LOCK_EX);
    umask($old);
    return $certs;
}

/**
 * The account id (uid) of a valid Firebase ID token for this project.
 * Checked as Firebase documents it: RS256 with one of Google's current keys,
 * this project's audience and issuer, not expired, not from the future.
 */
function imgbb_account(string $project): string
{
    // Its own header: shared hosts running PHP as CGI often drop Authorization
    $token = trim((string)($_SERVER['HTTP_X_ID_TOKEN'] ?? ''));
    if (!preg_match('/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/', $token, $m)) {
        throw new ProxyError('Sign in to send pictures.', 401);
    }
    $head = json_decode(b64url($m[1]), true);
    $claims = json_decode(b64url($m[2]), true);
    $certs = imgbb_certs();
    $now = time();
    $ok = is_array($head) && is_array($claims)
        && ($head['alg'] ?? '') === 'RS256' && is_string($head['kid'] ?? null) && isset($certs[$head['kid']])
        && openssl_verify($m[1] . '.' . $m[2], b64url($m[3]), (string)$certs[$head['kid']], OPENSSL_ALGO_SHA256) === 1
        && ($claims['aud'] ?? '') === $project
        && ($claims['iss'] ?? '') === 'https://securetoken.google.com/' . $project
        && (int)($claims['exp'] ?? 0) > $now
        && (int)($claims['iat'] ?? PHP_INT_MAX) <= $now + 300
        && is_string($claims['sub'] ?? null) && $claims['sub'] !== '' && strlen($claims['sub']) <= 128;
    if (!$ok) throw new ProxyError('Your sign-in has expired. Reload the page and try again.', 401);
    return $claims['sub'];
}

/** The picture in the request body, checked: [bytes, mime type, width, height]. */
function imgbb_picture(): array
{
    $max = (int)(load_config()['max_bytes'] ?? IMGBB_MAX_BYTES);
    $len = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > $max) throw new ProxyError('That picture is too big (over ' . round($max / 1048576) . ' MB).', 413);
    $in = fopen('php://input', 'rb');
    $bytes = $in ? (string)stream_get_contents($in, $max + 1) : '';
    if ($in) fclose($in);
    if (strlen($bytes) > $max) throw new ProxyError('That picture is too big (over ' . round($max / 1048576) . ' MB).', 413);
    if ($bytes === '') throw new ProxyError('No picture came with the request.', 400);

    $mime = (string)(new finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
    $size = @getimagesizefromstring($bytes);
    if (!isset(IMGBB_TYPES[$mime]) || !$size || ($size['mime'] ?? '') !== $mime) {
        throw new ProxyError('Only JPG, PNG, GIF and WebP pictures can be sent.', 400);
    }
    [$w, $h] = [(int)$size[0], (int)$size[1]];
    if ($w < 1 || $h < 1 || $w > IMGBB_MAX_SIDE || $h > IMGBB_MAX_SIDE) {
        throw new ProxyError('That picture is too large to send (' . $w . '×' . $h . ').', 400);
    }
    return [$bytes, $mime, $w, $h];
}

/** Send the picture to ImgBB; its answer as the page needs it. */
function imgbb_upload(string $key, string $bytes, string $mime): array
{
    $query = ['key' => $key];
    $expire = (int)(load_config()['expiration'] ?? 0);
    if ($expire >= 60 && $expire <= 15552000) $query['expiration'] = (string)$expire;
    $fields = ['image' => new CURLStringFile($bytes, 'image.' . IMGBB_TYPES[$mime], $mime), 'name' => 'image'];

    $res = http_request('POST', IMGBB_UPLOAD_URL . '?' . http_build_query($query), [], $fields, 60);
    $json = json_decode($res['body'], true);
    $data = is_array($json) ? ($json['data'] ?? null) : null;
    // The picture itself: data.url, or else the other fields that can carry it
    $url = '';
    foreach (is_array($data) ? [$data['url'] ?? '', $data['image']['url'] ?? '', $data['display_url'] ?? ''] : [] as $u) {
        if (is_string($u) && preg_match(IMGBB_HOSTED, $u)) { $url = $u; break; }
    }
    $seen = is_array($data) && is_string($data['url'] ?? null) ? $data['url'] : '';
    if ($res['status'] !== 200 || !preg_match(IMGBB_HOSTED, $url)) {
        // ImgBB's own reason ("Invalid API v1 key.", "Rate limit reached."…) is
        // safe to show and says what to fix; the key itself never is
        $why = is_array($json) ? trim((string)($json['error']['message'] ?? '')) : '';
        $why = str_replace($key, '…', mb_substr(preg_replace('/\s+/', ' ', $why), 0, 160));
        if ($why === '') {
            $why = $res['status'] !== 200 ? 'it answered ' . $res['status']
                : ($seen !== '' ? 'its picture address wasn\'t one this site knows: ' . mb_substr($seen, 0, 120) : 'its answer had no picture address');
        }
        error_log('[firetable imgbb proxy] ImgBB answered ' . $res['status'] . ': ' . $why . ' ' . mb_substr($res['body'], 0, 600));
        throw new ProxyError('ImgBB didn\'t take the picture (' . rtrim($why, '.') . ').', 502);
    }
    $thumb = (string)($data['thumb']['url'] ?? '');
    return [
        'url'    => $url,
        'width'  => (int)($data['width'] ?? 0),
        'height' => (int)($data['height'] ?? 0),
        'thumb'  => preg_match(IMGBB_HOSTED, $thumb) ? $thumb : $url,
    ];
}

proxy_run(function (): void {
    check_caller();
    $method = (string)($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'OPTIONS') {
        header('Access-Control-Allow-Methods: GET, POST');
        header('Access-Control-Allow-Headers: X-Id-Token, Content-Type');
        respond(204, []);
    }
    $key = imgbb_key();
    $project = imgbb_project();
    $open = (load_config()['require_sign_in'] ?? true) === false;
    if ($method === 'GET') respond(200, ['ready' => $key !== '' && ($project !== '' || $open)]);
    if ($method !== 'POST') {
        header('Allow: GET, POST');
        throw new ProxyError('Send the picture with POST.', 405);
    }
    if ($key === '') throw new ProxyError('Pictures in chat aren\'t set up on this server (no ImgBB key).', 501);
    if ($project === '' && !$open) throw new ProxyError('Pictures in chat aren\'t set up on this server (no Firebase project).', 501);

    rate_limit(1, IMGBB_RATE_LIMIT);
    $who = $open ? '' : imgbb_account($project);
    if ($who !== '') rate_limit(1, IMGBB_RATE_LIMIT, $who);
    [$bytes, $mime] = imgbb_picture();
    respond(200, imgbb_upload($key, $bytes, $mime));
});
