/**
 * square-art.js — a song's cover cut square, for the phone's lock screen and
 * media notification, and what the phone hands it on to: a car's screen over
 * Bluetooth, a watch.
 *
 * Those boxes are square and fill them by stretching (Android sends a car a
 * 200 × 200 copy, whatever the shape), so YouTube's 16:9 frame arrived
 * squashed. Here the cover is cut from its middle at its full height and
 * never stretched. A YouTube Music audio track's frame is the album cover
 * between two bands of colour, so the cut is the cover itself. A YouTube
 * song uses its sharpest still: maxres, else sd or hq (4:3, with the 16:9
 * frame letterboxed inside: the bars are cut off too), else the 320px one.
 * A SoundCloud song uses its 500px art, not the 100px copy saved with it.
 *
 * One engine for both stages, as js/flame.js is: js/discover.js loads it the
 * first time a song plays (js/lazy.js, the square-js meta in index.html), and
 * the live stage for other sites (embed/stage/) loads it with its page.
 *
 *   window.ftSquareArt(url) → Promise of a 512px square JPEG (a data:
 *   address), or null when the art can't be read: then use the original.
 */
(function () {
  "use strict";
  var SIZE = 512; // the size Chrome asks for its media notification
  var KEEP = 12; // squares kept, newest
  var made = {}; // cover url -> Promise
  var order = [];

  /** What to try, best first. box: a 4:3 still with the 16:9 frame letterboxed inside. min: YouTube answers a missing size with a 120px grey stand-in. */
  function candidates(url) {
    var yt = /^https?:\/\/(?:i\.ytimg|img\.youtube)\.com\/vi(?:_webp)?\/([\w-]{6,})\//.exec(url);
    // SoundCloud's art is already square: take its 500px copy rather than blow up the 100px one, else the url as given
    if (!yt) return /-large\.(jpg|png)/.test(url) ? [{ src: url.replace(/-large\.(jpg|png)/, "-t500x500.$1"), min: 1 }, { src: url, min: 1 }] : [{ src: url, min: 1 }];
    var base = "https://i.ytimg.com/vi/" + yt[1] + "/";
    return [
      { src: base + "maxresdefault.jpg", min: 121 },
      { src: base + "sddefault.jpg", min: 121, box: true },
      { src: base + "hqdefault.jpg", min: 121, box: true },
      { src: base + "mqdefault.jpg", min: 121 }
    ];
  }

  /** The image, readable (YouTube's and SoundCloud's art allow it), or null. */
  function load(c) {
    return new Promise(function (done) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () { done(img.naturalWidth >= c.min ? img : null); };
      img.onerror = function () { done(null); };
      img.src = c.src;
    });
  }

  /** The middle square at full height (inside the letterbox for a box still), drawn at SIZE. Throws for art that can't be read. */
  function cut(img, box) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var side = Math.min(w, h, box ? Math.round(w * 9 / 16) : h);
    var c = document.createElement("canvas");
    c.width = c.height = SIZE;
    var g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIZE, SIZE);
    return c.toDataURL("image/jpeg", 0.9);
  }

  window.ftSquareArt = function (url) {
    if (!url) return Promise.resolve(null);
    if (made[url]) return made[url];
    var list = candidates(String(url)), i = 0;
    var p = made[url] = new Promise(function (done) {
      (function next() {
        var c = list[i++];
        if (!c) return done(null);
        load(c).then(function (img) {
          if (!img) return next();
          try { done(cut(img, c.box)); } catch (e) { done(null); } // a host that won't let its pixels be read
        });
      })();
    });
    p.then(function (sq) { if (!sq && made[url] === p) delete made[url]; }); // asked again next time (offline, a hiccup)
    order.push(url);
    if (order.length > KEEP) delete made[order.shift()];
    return p;
  };
})();
