<?php
/**
 * soundcloud-test.php — api/soundcloud.php's stream action picks the right
 * stream out of SoundCloud's answer (AAC over HLS for a browser that plays
 * HLS itself, the MP3 file otherwise, never the 30-second preview) and hands
 * the browser only addresses on SoundCloud's own hosts (js/sc-audio.js plays
 * them on iPhones and iPads). Lint runs it: php tools/soundcloud-test.php.
 * Never deployed.
 */
declare(strict_types=1);

putenv('FIRETABLE_SC_TEST=1');
require dirname(__DIR__) . '/api/soundcloud.php';

$failed = 0;
$same = function (mixed $got, mixed $want, string $what) use (&$failed): void {
    if ($got === $want) return;
    fwrite(STDERR, "FAIL $what: got " . json_encode($got, JSON_UNESCAPED_SLASHES) . ', want ' . json_encode($want, JSON_UNESCAPED_SLASHES) . "\n");
    $failed++;
};

// /tracks/{id}/streams, as SoundCloud answers it
$api = 'https://api.soundcloud.com/tracks/293/streams/';
$all = [
    'http_mp3_128_url' => $api . 'a/http', 'hls_mp3_128_url' => $api . 'b/hls', 'hls_opus_64_url' => $api . 'c/hls',
    'hls_aac_160_url' => $api . 'd/hls', 'hls_aac_96_url' => $api . 'e/hls', 'preview_mp3_128_url' => $api . 'f/preview',
];
$same(pick_stream($all, true), ['kind' => 'hls', 'url' => $api . 'd/hls'], 'HLS browser: the best AAC');
$same(pick_stream($all, false), ['kind' => 'mp3', 'url' => $api . 'a/http'], 'no HLS: the MP3 file');
$noAac = array_diff_key($all, ['hls_aac_160_url' => 1, 'hls_aac_96_url' => 1]);
$same(pick_stream($noAac, true), ['kind' => 'mp3', 'url' => $api . 'a/http'], 'HLS browser, no AAC: the MP3 file before MP3 over HLS');
$aacOnly = ['hls_aac_96_url' => $api . 'e/hls', 'preview_mp3_128_url' => $api . 'f/preview'];
$same(pick_stream($aacOnly, true), ['kind' => 'hls', 'url' => $api . 'e/hls'], 'HLS browser: the smaller AAC when it is all there is');
$same(pick_stream($aacOnly, false), null, 'no HLS and only HLS on offer: nothing');
$same(pick_stream(['preview_mp3_128_url' => $api . 'f/preview'], true), null, 'a preview alone is never played');
$same(pick_stream(['http_mp3_128_url' => ''], false), null, 'an empty address is no stream');
$same(pick_stream(['http_mp3_128_url' => ['x']], false), null, 'an address that is not text is no stream');
$same(pick_stream([], true), null, 'an empty answer');

// what the browser may be handed: https, on SoundCloud's hosts
foreach ([
    'https://cf-media.sndcdn.com/abc.128.mp3?Policy=x&Signature=y&Key-Pair-Id=z' => true,
    'https://cf-hls-media.sndcdn.com/playlist/abc.128.mp3/playlist.m3u8?Policy=x' => true,
    'https://playback.media-streaming.soundcloud.cloud/abc/aac_160k/playlist.m3u8?expires=1' => true,
    'https://api.soundcloud.com/tracks/293/streams/a/http' => true,
    'https://SNDCDN.com/a.mp3' => true,
    'http://cf-media.sndcdn.com/abc.mp3' => false,
    'https://cf-media.sndcdn.com.evil.test/abc.mp3' => false,
    'https://evilsndcdn.com/abc.mp3' => false,
    'https://evil.test/?u=https://cf-media.sndcdn.com/a.mp3' => false,
    'https://user@evil.test/sndcdn.com' => false,
    'javascript:alert(1)' => false,
    '' => false,
] as $url => $ok) {
    $same(is_media_url($url), $ok, 'is_media_url ' . json_encode($url, JSON_UNESCAPED_SLASHES));
}

// only the API's own addresses get the token
$same(is_api_url('https://api.soundcloud.com/tracks/293/streams'), true, 'the API is the API');
$same(is_api_url('https://cf-media.sndcdn.com/abc.mp3'), false, 'the CDN is not the API (the token never goes there)');

if ($failed) exit(1);
echo "SoundCloud proxy: the stream picked and the hosts allowed are as specified.\n";
