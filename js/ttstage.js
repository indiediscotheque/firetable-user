/**
 * ttstage.js — the Turntable theme's stage: how much of it a window shows,
 * the song's cover on the right screen, and the lights in the cover's colours.
 *
 * The view: with room for it, the whole stage. In a window too narrow for
 * that (a phone, or the room between two sidebars) the live screen shrank to
 * a stamp, so there the view moves in and to the left: the live screen, the
 * songboard and the decks get bigger, and the right screen (a still of the
 * same song) runs out of the frame. In between, part of it shows, so nothing
 * jumps as a window is dragged.
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttStage = (function () {
  "use strict";

  var W = 1468, TALL = 820;    // the stage art's width, and how much height it wants with a floor under it
  var MID = 734;               // the middle of the stage: the songboard, the decks
  var FLOOR = 715;             // where the floor's first row stands
  var DEEP = 620;              // and how far down the crowd goes at most: near the stage, however tall the window is
  var LEFT = 30, CLOSE = 1048; // moved all the way in: from the live screen's edge to the far tower
  var SCREEN = 302;            // the live screen's width (css/ttskin.css #screenBox), and the least it should be, in pixels
  var LEAST = 210;
  var ABOVE = 40;              // what a short window may cut off over the truss
  var MARGIN = 70;             // between the crowd and the window's edge

  /**
   * How a room this big shows the stage.
   * @param {number} w - the room's width in pixels
   * @param {number} h - and its height
   * @returns {{s: number, x: number, y: number, left: number, right: number}} the scale, where the art's
   *   corner lands (pixels), and the part of the art in sight (its own units)
   */
  function view(w, h) {
    var whole = w / W;
    var s = whole * SCREEN >= LEAST ? whole : Math.min(w / CLOSE, LEAST / SCREEN);
    s = Math.min(s, h / (TALL - ABOVE));
    if (whole * SCREEN >= LEAST) s = Math.min(s, h / TALL);
    var wide = w / s, spare = h - TALL * s;
    var left = wide >= W ? 0 : LEFT * Math.min(1, (W - wide) / (W - CLOSE));
    return {
      s: s,
      x: wide >= W ? (w - W * s) / 2 : -left * s,
      y: spare < 0 ? Math.max(-ABOVE * s, spare) : Math.min(24, spare / 2),
      left: left,
      right: Math.min(W, left + wide)
    };
  }

  /** Draw the stage to fit the room: the numbers css/ttskin.css places everything with. */
  function fit(stage) {
    var h = stage.clientHeight, v = view(stage.clientWidth, h);
    var set = function (name, value, unit) { stage.style.setProperty(name, value.toFixed(unit ? 1 : 4) + (unit || "")); };
    // the crowd's middle: in front of the stage, but not so far over that one side is empty
    var centre = (v.left + v.right) / 2, mid = centre + (MID - centre) * 0.35;
    set("--tt-s", v.s);
    set("--tt-x", v.x, "px");
    set("--tt-y", v.y, "px");
    set("--tt-fh", Math.max(120, Math.min(DEEP, (h - v.y) / v.s - FLOOR - 40)), "px");
    set("--tt-fm", mid, "px");
    set("--tt-fl", mid - v.left - MARGIN, "px");
    set("--tt-fr", v.right - mid - MARGIN, "px");
    stage.classList.toggle("tt-small", v.s < 0.6); // people's words take less of it (css/ttskin.css .tt-says)
    set("--tt-tw", 2 * (v.right - MID) - 24, "px"); // the theme's widest, centred over the stage
  }

  /**
   * A DJ's menu at a size that reads on a small stage, all of it in sight.
   * @param {HTMLElement} menu - open, with its items
   */
  function fitMenu(menu) {
    var stage = document.getElementById("djStage"), v = view(stage.clientWidth, stage.clientHeight);
    menu.style.setProperty("--k", 1);
    menu.style.setProperty("--up", "0px");
    var bottom = (stage.clientHeight - v.y) / v.s - 8, tall = menu.offsetHeight;
    var k = Math.max(1, Math.min(0.9 / v.s, (bottom + v.y / v.s - 8) / tall));
    menu.style.setProperty("--k", k.toFixed(3));
    menu.style.setProperty("--up", Math.min(0, bottom - menu.offsetTop - tall * k).toFixed(1) + "px");
  }

  // ─── The cover: on the right screen, and in the lights ────────────────────

  var SCREEN_W = 302, SCREEN_H = 239; // .tt-screenart's size, in the stage's units
  var seen = {};  // a cover's address -> the art track's box in it, or null
  var tones = {}; // a cover's address -> its two colours, or null
  var showing = null;

  /** The song's cover (null: none) on both screens, and the lights in its colours. */
  function art(url) {
    if (url === showing) return;
    showing = url;
    ["tt-artL", "tt-artR"].forEach(function (id) {
      var el = document.getElementById(id);
      el.style.backgroundImage = url ? "url(" + JSON.stringify(url) + ")" : "none";
      el.style.backgroundSize = el.style.backgroundPosition = "";
    });
    if (url) artTrackZoom(url);
    lights(url);
  }

  /** The beams in the cover's two strongest colours; their own when it has none (or there's no song). */
  function lights(url) {
    if (!url || url in tones) return tint(url ? tones[url] : null);
    ftLazy.own("tone-js", "js/cover-tone.js").then(function () { return firetable.coverTone.readTwo(url); }).then(function (two) {
      tones[url] = two;
      if (showing === url) tint(two);
    }, function () { /* the colours' script didn't load: the beams' own, and another try with the next song */ });
  }
  function tint(two) {
    var room = document.getElementById("tt-room");
    room.classList.toggle("tt-tint", !!two);
    if (!two) return;
    room.style.setProperty("--tt-warm", two[0]);
    room.style.setProperty("--tt-cool", two[1]);
  }

  /**
   * An art track (a still cover shown as a video) comes as a picture with flat
   * bars on all four sides: the right screen zooms so the cover fills its
   * height. Anything else (a video's frame, square art) stays as it is. One
   * look per picture, at a 96-pixel copy, kept.
   */
  function artTrackZoom(url) {
    var apply = function (box) {
      var el = document.getElementById("tt-artR");
      if (!box || showing !== url) return;
      var k = SCREEN_H / box.ch;
      el.style.backgroundSize = (box.iw * k).toFixed(1) + "px " + (box.ih * k).toFixed(1) + "px";
      el.style.backgroundPosition = (SCREEN_W / 2 - (box.cx + box.cw / 2) * k).toFixed(1) + "px " + (SCREEN_H / 2 - (box.cy + box.ch / 2) * k).toFixed(1) + "px";
    };
    if (url in seen) return apply(seen[url]);
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
      var box = null;
      try { box = coverBox(img); } catch (e) { /* the picture can't be read: leave it as it is */ }
      seen[url] = box;
      apply(box);
    };
    img.onerror = function () { seen[url] = null; };
    img.src = url;
  }

  /** The cover inside a picture with flat bars round it, in the picture's pixels; null when it isn't one. */
  function coverBox(img) {
    var w = 96, h = Math.max(1, Math.round(96 * img.naturalHeight / img.naturalWidth));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    var px = x.getImageData(0, 0, w, h).data;
    var lum = function (i) { return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; };
    // a line is a bar when it's all one colour, and the colour of the edge's outermost line
    // (a cover's own flat background, say green inside black bars, isn't a bar)
    var line = function (from, to, step) {
      var n = 0, s = 0, s2 = 0, rgb = [0, 0, 0];
      for (var i = from; i < to; i += step) {
        var l = lum(i); s += l; s2 += l * l; n++;
        rgb[0] += px[i]; rgb[1] += px[i + 1]; rgb[2] += px[i + 2];
      }
      var mean = s / n;
      return { flat: s2 / n - mean * mean < 60, rgb: [rgb[0] / n, rgb[1] / n, rgb[2] / n] };
    };
    var strip = function (at, from, to, step) {
      var edge = at(from);
      if (!edge.flat) return from;
      var i = from;
      while (i !== to) {
        var l = at(i);
        if (!l.flat || l.rgb.some(function (v, c) { return Math.abs(v - edge.rgb[c]) > 24; })) break;
        i += step;
      }
      return i;
    };
    var row = function (y) { return line(y * w * 4, (y + 1) * w * 4, 4); };
    var top = strip(row, 0, h - 1, 1);
    var bottom = strip(row, h - 1, top, -1);
    var col = function (xx) { return line((top * w + xx) * 4, ((bottom + 1) * w + xx) * 4, w * 4); };
    var left = strip(col, 0, w - 1, 1);
    var right = strip(col, w - 1, left, -1);
    var cw = right - left + 1, ch = bottom - top + 1;
    // bars at the sides, each a good part of the width, round something about square: a cover
    if (left < w * 0.08 || w - 1 - right < w * 0.08 || ch < h * 0.3 || cw / ch < 0.75 || cw / ch > 1.35) return null;
    var f = img.naturalWidth / w;
    return { iw: img.naturalWidth, ih: img.naturalHeight, cx: left * f, cy: top * f, cw: cw * f, ch: ch * f };
  }

  return { fit: fit, fitMenu: fitMenu, art: art };
})();
