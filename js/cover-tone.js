/**
 * cover-tone.js — a song's colour, read from its cover: the player bar's tint,
 * the full-screen player's and a chart lead's panel, and its two strongest
 * for the Turntable theme's lights (js/ttstage.js).
 *
 * A small copy of the cover is read once per song (YouTube's and SoundCloud's
 * art allow it, as the chart image already relies on): the most vivid colour
 * family in it, made light enough to read on the dark bar. Grey or unreadable
 * art gives null, and the room's accent stays.
 *
 * discover.js loads this the first time a colour is wanted (js/lazy.js, the
 * tone-js meta in index.html) and keeps the colours it has read (toneOf).
 * Defines firetable.coverTone: read(url), readTwo(url) and pick(pixels).
 */
firetable.coverTone = (function () {
  "use strict";
  var SIZE = 24; // the copy that's read, in pixels a side

  /**
   * The colour of the cover at url.
   * @param {string} url
   * @returns {Promise<string|null>} "hsl(h s% l%)", or null for grey or unreadable art
   */
  function read(url) { return look(url, pick); }

  /** Its two strongest colours, as stage lights: ["hsl(…)", "hsl(…)"], or null for grey or unreadable art. */
  function readTwo(url) { return look(url, pickTwo); }

  /** What `find` makes of a small copy of the cover's pixels; null when they can't be read. */
  function look(url, find) {
    return new Promise(function (done) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var c = document.createElement("canvas");
          c.width = c.height = SIZE;
          var g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0, SIZE, SIZE);
          done(find(g.getImageData(0, 0, SIZE, SIZE).data));
        } catch (e) { done(null); } // art that can't be read: the accent
      };
      img.onerror = function () { done(null); };
      img.src = url;
    });
  }

  /**
   * The most vivid hue family in some pixels, averaged, lifted to read on the bar.
   * @param {Uint8ClampedArray|number[]} px - RGBA, four numbers a pixel
   * @returns {string|null}
   */
  function pick(px) {
    var best = families(px)[0];
    if (!best) return null;
    return "hsl(" + Math.round(best.h) + " " + Math.round(Math.min(85, Math.max(40, best.s))) + "% " + Math.round(Math.min(70, Math.max(58, best.l))) + "%)";
  }

  /** The strongest hue and the strongest one well apart from it; with only one, the second light is a paler shade of it. */
  function pickTwo(px) {
    var all = families(px), one = all[0];
    if (!one) return null;
    var two = all.filter(function (x) { var d = Math.abs(x.h - one.h); return x.w > one.w * 0.12 && Math.min(d, 360 - d) >= 50; })[0];
    var light = function (h, l) { return "hsl(" + Math.round(h) + " 90% " + l + "%)"; };
    return [light(one.h, 60), two ? light(two.h, 66) : light(one.h, 82)];
  }

  /** The hue families in some pixels, strongest first: [{w (its weight), h, s, l}]; none when it's all but grey. */
  function families(px) {
    var bins = [];
    var total = 0;
    for (var i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 200) continue;
      var r = px[i] / 255, gr = px[i + 1] / 255, b = px[i + 2] / 255;
      var max = Math.max(r, gr, b), min = Math.min(r, gr, b), l = (max + min) / 2, d = max - min;
      if (l < 0.12 || l > 0.92 || d < 0.08) continue; // black, white and grey say nothing
      var s = d / (1 - Math.abs(2 * l - 1));
      var h = max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
      var w = s * (1 - Math.abs(l - 0.5));
      var bin = bins[Math.floor(h * 2) % 12] || (bins[Math.floor(h * 2) % 12] = { w: 0, r: 0, g: 0, b: 0 });
      bin.w += w; bin.r += px[i] * w; bin.g += px[i + 1] * w; bin.b += px[i + 2] * w;
      total += w;
    }
    if (total < 6) return [];
    return bins.filter(Boolean).sort(function (a, b) { return b.w - a.w; }).map(function (x) {
      var hsl = toHsl(x.r / x.w, x.g / x.w, x.b / x.w);
      return { w: x.w, h: hsl[0], s: hsl[1], l: hsl[2] };
    });
  }

  /** [hue 0-360, saturation %, lightness %] of an RGB colour (0-255 each). */
  function toHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min, h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    }
    return [h, s * 100, l * 100];
  }

  return { read: read, readTwo: readTwo, pick: pick };
})();
