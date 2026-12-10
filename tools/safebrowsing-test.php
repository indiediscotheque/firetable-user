<?php
/**
 * safebrowsing-test.php — api/safebrowsing.php looks links up as Google's
 * Safe Browsing documentation specifies: the canonical form (its own test
 * cases), the host-suffix and path-prefix expressions (its own example), and
 * reading Google's binary protobuf answers (built here, as Google sends them)
 * as the link warning needs them (js/link-guard.js). Also which links it
 * will look up at all. Lint runs it: php tools/safebrowsing-test.php.
 * Never deployed.
 */
declare(strict_types=1);

putenv('FIRETABLE_SB_TEST=1');
require dirname(__DIR__) . '/api/safebrowsing.php';

$failed = 0;
$same = function (mixed $got, mixed $want, string $what) use (&$failed): void {
    if ($got === $want) return;
    fwrite(STDERR, "FAIL $what: got " . json_encode($got, JSON_UNESCAPED_SLASHES) . ', want ' . json_encode($want, JSON_UNESCAPED_SLASHES) . "\n");
    $failed++;
};

// The canonical form: Google's own examples ("URLs and hashing" → Canonicalization)
$canon = function (string $url): string {
    $c = sb_canonical($url);
    return $c === null ? 'none' : 'http://' . $c[0] . $c[1];
};
$cases = [
    'http://host/%25%32%35' => 'http://host/%25',
    'http://host/%25%32%35%25%32%35' => 'http://host/%25%25',
    'http://host/%2525252525252525' => 'http://host/%25',
    'http://host/asdf%25%32%35asd' => 'http://host/asdf%25asd',
    'http://host/%%%25%32%35asd%%' => 'http://host/%25%25%25asd%25%25',
    'http://www.google.com/' => 'http://www.google.com/',
    'http://%31%36%38%2e%31%38%38%2e%39%39%2e%32%36/%2E%73%65%63%75%72%65/%77%77%77%2E%65%62%61%79%2E%63%6F%6D/'
        => 'http://168.188.99.26/.secure/www.ebay.com/',
    'http://195.127.0.11/uploads/%20%20%20%20/.verify/.eBaysecure=updateuserdataxplimnbqmn-xplmvalidateinfoswqpcmlx=hgplmcx/'
        => 'http://195.127.0.11/uploads/%20%20%20%20/.verify/.eBaysecure=updateuserdataxplimnbqmn-xplmvalidateinfoswqpcmlx=hgplmcx/',
    'http://host%23.com/%257Ea%2521b%2540c%2523d%2524e%25f%255E00%252611%252A22%252833%252944_55%252B'
        => 'http://host%23.com/~a!b@c%23d$e%25f^00&11*22(33)44_55+',
    'http://3279880203/blah' => 'http://195.127.0.11/blah',
    'http://www.google.com/blah/..' => 'http://www.google.com/',
    'www.google.com/' => 'http://www.google.com/',
    'www.google.com' => 'http://www.google.com/',
    'http://www.evil.com/blah#frag' => 'http://www.evil.com/blah',
    'http://www.GOOgle.com/' => 'http://www.google.com/',
    'http://www.google.com.../' => 'http://www.google.com/',
    "http://www.google.com/foo\tbar\rbaz\n2" => 'http://www.google.com/foobarbaz2',
    'http://www.google.com/q?' => 'http://www.google.com/q?',
    'http://www.google.com/q?r?' => 'http://www.google.com/q?r?',
    'http://www.google.com/q?r?s' => 'http://www.google.com/q?r?s',
    'http://evil.com/foo#bar#baz' => 'http://evil.com/foo',
    'http://evil.com/foo;' => 'http://evil.com/foo;',
    'http://evil.com/foo?bar;' => 'http://evil.com/foo?bar;',
    "http://\x01\x80.com/" => 'http://%01%80.com/',
    'http://notrailingslash.com' => 'http://notrailingslash.com/',
    'http://www.gotaport.com:1234/' => 'http://www.gotaport.com/',
    '  http://www.google.com/  ' => 'http://www.google.com/',
    'http:// leadingspace.com/' => 'http://%20leadingspace.com/',
    'http://%20leadingspace.com/' => 'http://%20leadingspace.com/',
    '%20leadingspace.com/' => 'http://%20leadingspace.com/',
    'http://host.com/ab%23cd' => 'http://host.com/ab%23cd',
    'http://host.com//twoslashes?more//slashes' => 'http://host.com/twoslashes?more//slashes',
    // and these, beyond Google's list
    'https://user:pw@Example.COM:8443/a/./b/../c?x=1#y' => 'http://example.com/a/c?x=1',
    'http://0x7f.1/' => 'http://127.0.0.1/',
    'http://017700000001/' => 'http://127.0.0.1/',
    'http://256.1.1.1/' => 'http://256.1.1.1/',
    'http://host.com?q=1' => 'http://host.com/?q=1',
    'http:///nohost' => 'none',
];
foreach ($cases as $in => $want) $same($canon($in), $want, 'canonical ' . json_encode($in));

// The expressions: Google's own example, and an IP address
$same(sb_expressions('a.b.c', '/1/2.html?param=1'), [
    'a.b.c/1/2.html?param=1', 'a.b.c/1/2.html', 'a.b.c/', 'a.b.c/1/',
    'b.c/1/2.html?param=1', 'b.c/1/2.html', 'b.c/', 'b.c/1/',
], 'expressions for a.b.c/1/2.html?param=1');
$same(sb_expressions('a.b.c.d.e.f.g', '/1.html'), [
    'a.b.c.d.e.f.g/1.html', 'a.b.c.d.e.f.g/', 'c.d.e.f.g/1.html', 'c.d.e.f.g/', 'd.e.f.g/1.html', 'd.e.f.g/',
    'e.f.g/1.html', 'e.f.g/', 'f.g/1.html', 'f.g/',
], 'expressions for a.b.c.d.e.f.g/1.html');
$same(sb_expressions('1.2.3.4', '/1/'), ['1.2.3.4/1/', '1.2.3.4/'], 'an IP address is looked up as itself');
$same(count(sb_expressions('a.b.c.d.e.f', '/1/2/3/4/5/6.html?x')), 30, 'at most 5 hosts × 6 paths');
$h = sb_hashes('https://testsafebrowsing.appspot.com/s/phishing.html');
$same([count($h['hashes']), count($h['prefixes']), strlen($h['prefixes'][0])], [6, 6, 4], 'the hashes and their 4-byte prefixes');
$same($h['hashes'][0], hash('sha256', 'testsafebrowsing.appspot.com/s/phishing.html', true), 'SHA-256 of the expression');

// Protobuf, as Google sends it
$varint = function (int $v): string { $s = ''; while ($v > 0x7f) { $s .= chr(($v & 0x7f) | 0x80); $v >>= 7; } return $s . chr($v); };
$field = fn(int $n, int|string $v): string => is_int($v) ? $varint($n << 3) . $varint($v) : $varint(($n << 3) | 2) . $varint(strlen($v)) . $v;
$detail = fn(int $type, array $attrs = [], bool $packed = false): string => $field(1, $type)
    . ($packed && $attrs ? $field(2, implode('', array_map($varint, $attrs))) : implode('', array_map(fn($a) => $field(2, $a), $attrs)));
$fullHash = fn(string $hash, string ...$details): string => $field(1, $hash) . implode('', array_map(fn($d) => $field(2, $d), $details));
$answer = fn(int $seconds, string ...$hashes): string => implode('', array_map(fn($x) => $field(1, $x), $hashes)) . $field(2, $field(1, $seconds) . $field(2, 500000000));

$mine = [hash('sha256', 'evil.test/', true), hash('sha256', 'evil.test/a', true)];
$other = hash('sha256', 'someone-else.test/', true);
$same(sb_verdict('', $mine), ['threats' => [], 'ttl' => 60], 'an empty answer: nothing known');
$same(sb_verdict($answer(300), $mine), ['threats' => [], 'ttl' => 300], 'a clean answer, as long as Google says');
$same(sb_verdict($answer(99999), $mine)['ttl'], 1800, 'a clean answer, kept half an hour at most');
$same(sb_verdict($answer(600, $fullHash($other, $detail(2))), $mine)['threats'], [], 'a full hash that is someone else\'s');
$same(sb_verdict($answer(600, $fullHash($mine[1], $detail(2), $detail(1)), $fullHash($mine[0], $detail(1)), $fullHash($other, $detail(3))), $mine),
    ['threats' => ['SOCIAL_ENGINEERING', 'MALWARE'], 'ttl' => 600], 'listed: its threats, once each');
$same(sb_verdict($answer(999999, $fullHash($mine[0], $detail(4))), $mine)['ttl'], 86400, 'a listing kept a day at most');
$same(sb_verdict($answer(60, $fullHash($mine[0], $detail(2, [1]), $detail(1, [2], true), $detail(3, [0]), $detail(0))), $mine)['threats'], [],
    'a CANARY, FRAME_ONLY or unspecified listing, or an unknown threat, isn\'t enforced');
$same(sb_verdict($answer(60, $fullHash($mine[0], $detail(3, [9]))), $mine)['threats'], ['UNWANTED_SOFTWARE'], 'an attribute it doesn\'t know of is no reason to ignore it');
$cut = function (string $bytes): string { try { sb_verdict($bytes, []); return 'read'; } catch (ProxyError $e) { return 'refused ' . $e->status; } };
$same($cut("\x0a\x05ab"), 'refused 502', 'an answer cut short');
$same($cut("\x0b"), 'refused 502', 'a wire type protobuf doesn\'t use');

// Google's reasons, as protobuf (google.rpc.Status) or JSON
$same(sb_error($field(1, 3) . $field(2, 'API key not valid. Please pass a valid API key.')), 'API key not valid. Please pass a valid API key.', 'a protobuf error');
$same(sb_error('{"error":{"code":400,"message":"Bad request"}}'), 'Bad request', 'a JSON error');
$same(sb_error("\xff\xff"), '', 'something else');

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

if ($failed) exit(1);
echo "Safe Browsing proxy: canonical form, expressions and Google's answers read as specified.\n";
