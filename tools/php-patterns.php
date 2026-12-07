<?php
/**
 * php-patterns.php — every regular expression in the API proxies (api/*.php)
 * must compile, and ImgBB's picture addresses must pass api/imgbb.php's
 * IMGBB_HOSTED while look-alikes don't. A pattern PHP can't read (e.g. its
 * delimiter inside it) makes preg_match() return false: it never matches,
 * and `php -l` doesn't notice. Lint runs it: php tools/php-patterns.php
 * Never deployed.
 */
declare(strict_types=1);

$root = dirname(__DIR__);
$failed = 0;
$fail = function (string $msg) use (&$failed): void { fwrite(STDERR, "FAIL $msg\n"); $failed++; };

// Every quoted pattern handed to preg_* or kept in a const, as written
foreach (glob($root . '/api/*.php') as $file) {
    $src = (string)file_get_contents($file);
    preg_match_all("/(?:preg_[a-z_]+\\(\\s*|const\\s+[A-Z_]+\\s*=\\s*)('(?:[^'\\\\]|\\\\.)*')/", $src, $m);
    foreach ($m[1] as $lit) {
        $re = eval('return ' . $lit . ';');
        if (!is_string($re) || !preg_match('/^[\\/#~!@%|]/', $re)) continue; // not a pattern
        if (@preg_match($re, '') === false) $fail(basename($file) . ': ' . $re . ' does not compile (' . preg_last_error_msg() . ')');
    }
}

// api/imgbb.php's addresses
preg_match("/const IMGBB_HOSTED\\s*=\\s*('(?:[^'\\\\]|\\\\.)*');/", (string)file_get_contents($root . '/api/imgbb.php'), $m);
$hosted = isset($m[1]) ? eval('return ' . $m[1] . ';') : '';
$cases = [
    'https://i.ibb.co/w04Prt6/c1f64245afb2.gif' => 1, 'https://i.ibb.co/abc123/image.webp' => 1,
    'https://i.ibb.co.com/abc123/image.jpg' => 1, 'https://i.ibb.co/x/my%20pic~1.jpeg' => 1,
    'http://i.ibb.co/abc/image.webp' => 0, 'https://i.ibb.co.evil.test/a/b.png' => 0, 'https://evilibb.co/a/b.png' => 0,
    'https://ibb.co/abc123' => 0, 'https://i.ibb.co/abc/x.webp"><script>' => 0,
];
foreach ($cases as $url => $want) {
    $got = @preg_match($hosted, $url);
    if ($got !== $want) $fail("IMGBB_HOSTED on $url: " . var_export($got, true) . " (want $want)");
}

echo $failed ? "" : "PHP patterns: all compile; ImgBB's addresses pass, look-alikes don't.\n";
exit($failed ? 1 : 0);
