/**
 * session-art.js — the cover a phone hands its lock screen, a watch or a car
 * (the Media Session API): square and sharp, never a squashed video frame.
 *
 * A YouTube song's thumbnail is a 16:9 frame (320×180 at its smallest), and a
 * car's square cover box stretches it to fit: the cover comes out tall and
 * thin. So the sharpest still YouTube has for the song is cropped to the
 * centre square of its frame (firetable.cardArt.albumCrop, as the cards do:
 * on an art track that's the cover itself, edge to edge) and handed over as a
 * 512px square. SoundCloud's art is taken at 500px and squared the same way.
 *
 * YouTube's and SoundCloud's images allow it (cover-tone.js and the chart
 * image read them too). Art that can't be read keeps the thumbnail as it was.
 * Nothing here touches the database.
 *
 * discover.js loads this the first time a song goes to the lock screen
 * (js/lazy.js, the session-art-js meta in index.html).
 * Defines firetable.sessionArt: apply(session, t, art).
 */
firetable.sessionArt = (function () {
  "use strict";
  var SIZE = 512; // what a lock screen or a car asks for at most
  var KEEP = 8; // squares kept for songs heard again (about 50 KB each)
  var made = {}; // source address -> Promise<data URL|null>
  var order = [];

  /** The stills to try, sharpest first: YouTube's sizes (not every video has all), SoundCloud's 500px. */
  function sources(t, art) {
    var yt = Number(t.type || 1) === 1 && t.cid && (!art || /ytimg\.com\/vi(_webp)?\//i.test(art));
    if (!yt) return [/-large\.(jpg|png)/.test(art) ? art.replace(/-large\.(jpg|png)/, "-t500x500.$1") : art, art];
    var base = "https://i.ytimg.com/vi/" + encodeURIComponent(t.cid) + "/";
    return ["maxresdefault.jpg", "sddefault.jpg", "hqdefault.jpg", "mqdefault.jpg"].map(function (f) { return base + f; });
  }

  /** An image that can be drawn and read, or null. YouTube answers a size it lacks with a 120px grey stand-in. */
  function load(src) {
    return new Promise(function (done) {
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () { done(img.naturalWidth > 120 || !/ytimg\.com/i.test(src) ? img : null); };
      img.onerror = function () { done(null); };
      img.src = src;
    });
  }

  /** The centre square of the cover, as a JPEG data address (a car's head unit takes these as readily as any). */
  function square(img) {
    var crop = firetable.cardArt.albumCrop(img, 1);
    var side = Math.min(SIZE, Math.round(crop.w));
    var c = document.createElement("canvas");
    c.width = c.height = side;
    var g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, side, side);
    return { src: c.toDataURL("image/jpeg", 0.9), sizes: side + "x" + side, type: "image/jpeg" };
  }

  /** The first still that loads, squared; null when none can be read. */
  function make(list) {
    var i = 0;
    return new Promise(function (done) {
      (function next() {
        if (i >= list.length) return done(null);
        load(list[i++]).then(function (img) {
          if (!img) return next();
          try { done(square(img)); } catch (e) { next(); } // art that won't be read: the next size, then the thumbnail
        });
      })();
    });
  }

  function squareOf(t, art) {
    var list = sources(t, art).filter(function (s, i, all) { return s && all.indexOf(s) === i; });
    var k = list[0];
    if (!k) return Promise.resolve(null);
    if (!made[k]) {
      made[k] = make(list);
      order.push(k);
      if (order.length > KEEP) delete made[order.shift()];
    }
    return made[k];
  }

  /**
   * Swap the lock screen's thumbnail for the square cover once it's ready,
   * if the same song is still there.
   * @param {MediaSession} session
   * @param {{type?: number, cid?: string}} t - the song
   * @param {string} art - the thumbnail it was given (discover.js artOf)
   */
  function apply(session, t, art) {
    var shown = session.metadata;
    if (!shown || !t) return;
    squareOf(t, art).then(function (cover) {
      if (!cover || session.metadata !== shown) return;
      try {
        session.metadata = new MediaMetadata({ title: shown.title, artist: shown.artist, album: shown.album, artwork: [cover] });
      } catch (e) { /* the thumbnail stays */ }
    });
  }

  return { apply: apply };
})();
