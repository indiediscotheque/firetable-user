<?php
/**
 * face.php — a member's Bouletmaton, whole: its dozen drawings
 * (img/bouletmaton/) stacked here once, so a browser asks for one file and
 * not twelve. A page with ten avatars asked the host for 160 drawings, and
 * the host limits how fast one address may ask (429 Too Many Requests).
 *
 *   GET img/faces/<version>/<code>-<256|512>.webp
 *
 * .htaccess sends that here only while the file isn't there. It's drawn,
 * answered and written to that very address, so from then on the web server
 * answers it by itself, and browsers keep it for a year. A code never changes
 * what it draws; when a drawing does, the version goes up (here and in
 * js/bouletmaton.js, DRAWN).
 *
 * The picture (js/bouletmaton.js reads it back): <px> wide, the finished
 * Bouletmaton in the top square, and under it at a quarter of the drawings'
 * size the head alone, which the page measures to frame the face.
 *
 * The page draws from the parts itself, as before, whenever this doesn't
 * answer: no PHP or no GD (a test server), or the host refused.
 *
 * Errors: 404 not a Bouletmaton, 429 too many new ones from one address, 501
 * this PHP can't draw.
 */

declare(strict_types=1);

const FACE_VERSION = 1;
const FACE_W = 550;            // the drawings' canvas…
const FACE_SIDE = 626;         // …and the finished picture's square (js/bouletmaton.js W, SIDE)
const FACE_HEAD = 157;         // the head alone: a quarter of FACE_SIDE, rounded up
const FACE_SIZES = [256, 512];
const FACE_KEPT = 6000;        // pictures kept on disk (about 20 KB each); past it the oldest go
const FACE_RATE_LIMIT = [300, 600]; // new pictures per address per 10 minutes
const FACE_UNLIFTED = [19, 25, 31]; // hair that isn't lifted
const FACE_LIFT = 15;
/** The parts back to front, as in js/bouletmaton.js (PARTS): [folder, file, last, blank (0: none), may be hidden, of the head]. */
const FACE_PARTS = [
    ['skin', 'cor', 62, 0, false, false], ['', 'col', 27, 27, false, false], ['skin', 'tete', 54, 0, false, true],
    ['skin', 'menton', 17, 1, false, true], ['skin', 'bou', 93, 0, false, true], ['', 'ye', 96, 0, false, true],
    ['beard', 'bar', 25, 25, false, true], ['', 'so', 42, 0, false, true], ['', 'tache', 18, 18, false, true],
    ['', 'lunette', 21, 21, false, true], ['skin', 'nez', 32, 0, true, true], ['hair', 'coi', 72, 72, false, true],
    ['skin', 'ore', 18, 0, true, true], ['', 'boucle', 25, 25, false, true], ['', 'chapo', 33, 33, false, true],
    ['skin', 'divers', 27, 20, false, false],
];

require __DIR__ . '/common.php';
proxy_setup('face', 'avatar', 'face');
header('Access-Control-Allow-Origin: *'); // as the drawings are: the embedded stage's page has no origin

proxy_run(function (): void {
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) throw new ProxyError('Use GET.', 405);
    $px = (int)($_GET['px'] ?? 0);
    $layers = face_layers((string)($_GET['c'] ?? ''));
    if ($layers === null || !in_array($px, FACE_SIZES, true) || (string)($_GET['v'] ?? '') !== (string)FACE_VERSION) {
        throw new ProxyError('No such Bouletmaton.', 404);
    }
    if (!function_exists('imagewebp') || !function_exists('imagecreatefrompng')) throw new ProxyError('This server has no GD.', 501);
    rate_limit(1, FACE_RATE_LIMIT);
    $webp = face_draw($layers, $px);
    face_keep((string)$_GET['c'] . '-' . $px . '.webp', $webp);
    header('Content-Type: image/webp');
    header('Cache-Control: public, max-age=31536000, immutable');
    header('Content-Length: ' . strlen($webp));
    echo $webp;
});

/** A code's drawings, back to front: [[file, lift, of the head]], or null when it isn't a whole, valid Bouletmaton. */
function face_layers(string $code): ?array
{
    if (!preg_match('/^[1-4]\.(?:[1-9]|1[0-2])\.(?:[1-9]|1[0-2])(?:\.(?:0|[1-9]\d?)){16}$/D', $code)) return null;
    $n = array_map('intval', explode('.', $code));
    $dirs = ['skin' => "peau$n[0]/", 'hair' => "coul$n[1]/", 'beard' => "coul$n[2]/", '' => ''];
    $out = [];
    foreach (FACE_PARTS as $i => [$dir, $file, $last, $blank, $hides, $head]) {
        $v = $n[$i + 3];
        if ($v > $last || ($v === 0 && !$hides)) return null;
        if ($v === 0 || $v === $blank) continue;
        $name = $file === 'divers' && $v > 23 ? 'sec' . ($v - 23) : $dirs[$dir] . $file . $v; // the hidden extras
        $out[] = [__DIR__ . "/../img/bouletmaton/$name.png", $file === 'coi' && !in_array($v, FACE_UNLIFTED, true) ? FACE_LIFT : 0, $head];
    }
    return $out;
}

/** An empty, see-through canvas. */
function face_canvas(int $w, int $h): GdImage
{
    $c = imagecreatetruecolor($w, $h);
    imagealphablending($c, false);
    imagesavealpha($c, true);
    imagefill($c, 0, 0, imagecolorallocatealpha($c, 0, 0, 0, 127));
    imagealphablending($c, true);
    return $c;
}

/** The finished picture, and the head alone under it, as WebP. */
function face_draw(array $layers, int $px): string
{
    $whole = face_canvas(FACE_SIDE, FACE_SIDE);
    $head = face_canvas(FACE_SIDE, FACE_SIDE);
    $x = intdiv(FACE_SIDE - FACE_W, 2);
    foreach ($layers as [$file, $lift, $ofHead]) {
        $part = is_file($file) ? imagecreatefrompng($file) : false;
        if (!$part) throw new ProxyError('A drawing is missing.', 500); // never keep half a face
        imagepalettetotruecolor($part);
        foreach ($ofHead ? [$whole, $head] : [$whole] as $on) imagecopy($on, $part, $x, -$lift, 0, 0, imagesx($part), imagesy($part));
    }
    $sheet = face_canvas($px, $px + FACE_HEAD);
    imagealphablending($sheet, false);
    imagecopyresampled($sheet, $whole, 0, 0, 0, 0, $px, $px, FACE_SIDE, FACE_SIDE);
    imagecopyresampled($sheet, $head, 0, $px, 0, 0, FACE_HEAD, FACE_HEAD, FACE_SIDE, FACE_SIDE);
    ob_start();
    $ok = imagewebp($sheet, null, 90);
    $webp = (string)ob_get_clean();
    if (!$ok || $webp === '') throw new ProxyError('The picture could not be made.', 500);
    return $webp;
}

/** Put it where the web server finds it next time (written whole, then named). If the disk refuses, it's drawn again next time. */
function face_keep(string $name, string $webp): void
{
    $dir = __DIR__ . '/../img/faces/' . FACE_VERSION;
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) return;
    if (random_int(1, 50) === 1) face_prune($dir);
    $tmp = "$dir/." . bin2hex(random_bytes(8)) . '.tmp';
    if (@file_put_contents($tmp, $webp) !== strlen($webp) || !@chmod($tmp, 0644) || !@rename($tmp, "$dir/$name")) @unlink($tmp);
}

/** Past FACE_KEPT, the oldest fifth goes: anyone can ask for a made-up face, and the disk isn't endless. */
function face_prune(string $dir): void
{
    $files = glob("$dir/*.webp") ?: [];
    if (count($files) <= FACE_KEPT) return;
    $at = [];
    foreach ($files as $f) $at[$f] = (int)@filemtime($f);
    asort($at);
    foreach (array_slice(array_keys($at), 0, count($files) - (int)(FACE_KEPT * 0.8)) as $f) @unlink($f);
}
