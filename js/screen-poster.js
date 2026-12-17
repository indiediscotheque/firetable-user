/**
 * screen-poster.js — a SoundCloud song's cover on the stage's screen.
 *
 * A SoundCloud song has no video, so with the screen down it shows the song's
 * cover, whole, over a blur of itself, drifting slowly in so it reads as a
 * title card and not a stuck picture (css/screen-poster.css). The cover is
 * put up only once it's decoded, so the cut never shows a blank frame.
 *
 * A YouTube song gets no still while its video plays: the video shows from
 * the moment it plays to its end (player.js), and the screen is black while
 * it loads. With the radio on (js/radio.js) there's no video, so a YouTube
 * song shows its thumbnail the same way, at the biggest size it has.
 *
 * player.js loads this the first time a SoundCloud song comes with the screen
 * down (firetable.media.poster), then calls sync() on every song change and
 * every change in YouTube's player.
 */
firetable.screenPoster = (function () {
  "use strict";

  var box = null;
  /** The cover wanted ("cid:src"), or null for none */
  var want = null;

  /** The poster, made the first time (under the player). */
  function el() {
    if (box) return box;
    var frame = document.getElementById("screenFrame");
    if (!frame) return null;
    if (!document.getElementById("screen-poster-css")) {
      var meta = document.querySelector('meta[name="poster-css"]');
      var css = document.createElement("link");
      css.id = "screen-poster-css";
      css.rel = "stylesheet";
      css.href = meta ? meta.content : "css/screen-poster.css";
      document.head.appendChild(css);
    }
    box = document.createElement("div");
    box.id = "screenPoster";
    box.setAttribute("aria-hidden", "true");
    box.hidden = true;
    frame.insertBefore(box, frame.firstChild);
    return box;
  }

  /**
   * The room's song when it's a SoundCloud one, or any song on the radio
   * (Discover's picks on the screen are YouTube's videos), or null: nothing to show.
   * @returns {{type: number, cid: string, image?: string}|null}
   */
  function current() {
    if (firetable.preview === "discover") return null;
    var song = firetable.song;
    return song && song.cid && song.cid != 0 && (Number(song.type) === MEDIA_SOUNDCLOUD || firetable.radioOn) ? song : null;
  }

  /** A SoundCloud song's cover at its biggest, a YouTube one's widescreen thumbnail, or "" for none. */
  function cover(song) {
    if (Number(song.type) === MEDIA_YOUTUBE) return "https://i.ytimg.com/vi/" + encodeURIComponent(song.cid) + "/maxresdefault.jpg";
    return String(song.image || "").replace("-large", "-t500x500");
  }

  /**
   * A YouTube thumbnail: the widescreen one (maxresdefault), or where a video
   * has none (YouTube sends a 120-pixel stand-in) the 4:3 one every video has.
   */
  function decodedThumb(src) {
    var small = src.replace("/maxresdefault.jpg", "/hqdefault.jpg");
    return decoded(src).then(function (img) {
      return img.naturalWidth > 120 ? img : decoded(small);
    }, function () { return decoded(small); });
  }

  /** An image, loaded and decoded, ready to show at once. */
  function decoded(src) {
    var img = new Image();
    img.decoding = "async";
    img.alt = "";
    img.src = src;
    var ready = img.decode ? img.decode() : new Promise(function (resolve, reject) {
      img.onload = resolve;
      img.onerror = reject;
    });
    return ready.then(function () { return img; });
  }

  /** Cut to this cover: a new element, so its drift starts again. */
  function put(b, img) {
    while (b.firstChild) b.removeChild(b.firstChild);
    var fill = new Image();
    fill.className = "sp-fill";
    fill.alt = "";
    fill.src = img.src;
    b.appendChild(fill);
    img.className = "sp-pic";
    b.appendChild(img);
    b.hidden = false;
  }

  function clear(b) {
    b.hidden = true;
    while (b.firstChild) b.removeChild(b.firstChild);
  }

  /** Show this song's cover (null, or a YouTube song with the radio off: none). Asking again for the one wanted does nothing. */
  function show(song) {
    var b = el();
    if (!b) return;
    var src = song && (Number(song.type) === MEDIA_SOUNDCLOUD || firetable.radioOn) ? cover(song) : "";
    var key = src ? song.cid + ":" + src : null;
    if (key === want) return;
    want = key;
    if (!src) return clear(b);
    (/ytimg\.com/.test(src) ? decodedThumb(src) : decoded(src)).then(function (img) {
      if (want === key) put(b, img); // else another song came first
    }, function () {
      if (want === key) clear(b); // no cover: black
    });
  }

  /** Bring the poster in step with what the screen's player is on. */
  function sync() {
    show(current());
  }

  return { sync: sync, show: show };
})();
