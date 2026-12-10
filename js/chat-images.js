/**
 * chat-images.js — image links shown as pictures in chat ("Show images in
 * chat", Settings → Chat; on by default, remembered on this device).
 *
 * - Which links are pictures, and where they load from. A picture loads
 *   from the viewer's browser, so a host the poster runs would learn every
 *   viewer's address and when they were in the room, and could send a file
 *   big enough to bog the chat down. So only a trusted image host (TRUSTED
 *   below: the big image, GIF, social and music-art hosts, and this site) is
 *   loaded from directly. A link to an image file anywhere else comes
 *   through wsrv.nl (VIA: an open-source image proxy), which fetches it
 *   itself and sends it at most 1200×800 (never enlarged; GIFs stay
 *   animated), so that host never sees who looks; if wsrv.nl can't fetch
 *   it, it's a link again. Other links stay links (a page's picture can't be
 *   known without fetching the page). On a trusted host: a link to an image file (jpg, png, gif,
 *   webp, avif, svg, bmp, apng), plus page links whose picture is at a
 *   known address: Imgur ("imgur.com/abc123", ".gifv"), Giphy
 *   ("giphy.com/gifs/…-id"), Unsplash, X ("?format=jpg"), Bluesky, and
 *   wsrv.nl ("?url=…"), which shows a picture from anywhere without that
 *   host seeing who looks.
 * - The picture still links to what was posted, opens in a new tab, and has
 *   a × to fold it away (chat.js). Pictures load lazily and without a
 *   Referer, so other sites don't learn where they were shown (and Imgur,
 *   which turns away hotlinks that send one, shows them).
 * - Pictures sent with the picture button or pasted (js/chat-upload.js) are
 *   ImgBB's direct links (i.ibb.co/…/image.webp), so they're image files here.
 * - "Show images in chat" covers every picture, GIFs included: off, nothing
 *   shows as a picture. With it on, "Show GIFs in chat" (under it) can still
 *   keep GIFs from the GIF button (js/gif-picker.js: KLIPY's static hosts)
 *   as links.
 * - Turning either setting on or off changes the messages already in chat.
 *
 * Every address goes through URL(), which percent-encodes quotes and spaces,
 * and is escaped again before it goes in HTML. The styles are in looks.css
 * (.inlineImgLink, .inlineImage, .hideImage).
 */
firetable.chatImages = (function () {
  var IMAGE_FILE = /\.(?:jpe?g|jfif|png|apng|gif|webp|avif|svg|bmp)$/i;
  var IMGUR_ID = /^\/([a-zA-Z0-9]{5,8})(?:\.gifv)?$/;          // "/abc1234", "/abc1234.gifv"
  var GIPHY_ID = /^\/(?:gifs|embed|media)\/(?:[\w-]*-)?([a-zA-Z0-9]{6,})(?:\/|$)/;
  var GIF_HOST = /^static\d?\.klipy\.com$/; // where the GIF picker's GIFs are

  // Trusted image hosts: a host itself, or any host under it ("sndcdn.com"
  // covers "i1.sndcdn.com"). Each is a big service that serves what its
  // users upload from its own servers, so viewers' addresses stay with it.
  // Never a host anyone can point at their own server (a bare CDN such as
  // fastly.net or cloudfront.net, or a free subdomain service).
  var TRUSTED = [
    // image and GIF hosts
    "imgur.com", "giphy.com", "klipy.com", "tenor.com", "ibb.co", "i.ibb.co.com", "postimg.cc", "gyazo.com",
    "images.unsplash.com", "plus.unsplash.com", "upload.wikimedia.org", "staticflickr.com", "i.pinimg.com",
    // social sites' picture hosts
    "i.redd.it", "preview.redd.it", "external-preview.redd.it", "pbs.twimg.com", "cdn.bsky.app",
    "media.tumblr.com", "cdn.discordapp.com", "media.discordapp.net",
    "lh3.googleusercontent.com", "lh4.googleusercontent.com", "lh5.googleusercontent.com", "lh6.googleusercontent.com",
    "user-images.githubusercontent.com", "avatars.githubusercontent.com", "raw.githubusercontent.com",
    // cover art: YouTube, SoundCloud, Bandcamp, Spotify, Apple Music, Last.fm, MusicBrainz
    "i.ytimg.com", "img.youtube.com", "sndcdn.com", "bcbits.com", "i.scdn.co", "mosaic.scdn.co",
    "mzstatic.com", "lastfm.freetls.fastly.net", "coverartarchive.org", "archive.org",
    // an image proxy: it fetches the picture itself, so the poster's server never sees a viewer
    "wsrv.nl", "images.weserv.nl"
  ];
  var VIA = "https://wsrv.nl/?w=1200&h=800&fit=inside&we&n=-1&url=";
  var X_FORMAT = /^(?:jpe?g|png|gif|webp)$/i; // pbs.twimg.com/media/ID?format=jpg

  /** A URL object for an http(s) link, or null. */
  function parse(raw) {
    var u;
    try { u = new URL(String(raw || "")); } catch (e) { return null; }
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  }

  /** Is the link on a trusted image host (or this site)? */
  function trusted(u) {
    var host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (u.host === location.host) return true;
    return TRUSTED.some(function (t) {
      return host === t || host.slice(-t.length - 1) === "." + t;
    });
  }

  /** Where a known site keeps the picture a page link shows, or null. */
  function hosted(u) {
    var host = u.hostname.replace(/^www\./, "");
    var m;
    if (host === "imgur.com" || host === "i.imgur.com" || host === "m.imgur.com") {
      m = IMGUR_ID.exec(u.pathname);
      if (m) return "https://i.imgur.com/" + m[1] + (/\.gifv$/i.test(u.pathname) ? ".gif" : ".jpg");
    }
    if (/^(?:media\d*\.)?giphy\.com$/.test(host)) {
      m = GIPHY_ID.exec(u.pathname);
      if (m) return "https://media.giphy.com/media/" + m[1] + "/giphy.gif";
    }
    if (/^(?:images|plus)\.unsplash\.com$/.test(host) && u.pathname.length > 1) return u.href;
    if (host === "pbs.twimg.com" && /^\/media\//.test(u.pathname) && X_FORMAT.test(u.searchParams.get("format") || "")) return u.href;
    if (/^(?:images\.weserv\.nl|wsrv\.nl)$/.test(host) && u.searchParams.get("url")) return u.href;
    if (host === "cdn.bsky.app" && /^\/img\/[\w-]+\/plain\/.+@(?:jpeg|png|webp|gif)$/.test(u.pathname)) return u.href;
    return null;
  }

  /**
   * The picture to show for a chat link, or null when it isn't one: from
   * a trusted host itself, or an image file anywhere else through wsrv.nl.
   * @param {string} raw - the link as posted
   * @returns {string|null} a normalized http(s) address, safe in an attribute
   */
  function src(raw) {
    var u = parse(raw);
    if (!u || u.username || u.password) return null;
    if (trusted(u)) return IMAGE_FILE.test(u.pathname) ? u.href : hosted(u);
    return IMAGE_FILE.test(u.pathname) ? VIA + encodeURIComponent(u.href) : null;
  }

  /** A GIF from the GIF picker (KLIPY), which "Show GIFs in chat" can keep as a link. */
  function isGif(raw) {
    var u = parse(raw);
    return !!u && u.protocol === "https:" && GIF_HOST.test(u.hostname) && IMAGE_FILE.test(u.pathname);
  }

  /** Is this link shown as a picture, with the settings as they are? */
  function shown(href) {
    return !!firetable.showImages && !!src(href) && (firetable.showGifs !== false || !isGif(href));
  }

  /** "Image from imgur.com": the picture's name for screen readers. */
  function alt(href) {
    var u = parse(href);
    if (isGif(href)) return "GIF";
    return "Image from " + (u ? u.hostname.replace(/^www\./, "") : "a link");
  }

  /**
   * The picture for a link, as HTML.
   * @param {string} href - the link as posted
   * @param {string} img - its picture, from src()
   * @returns {string}
   */
  function html(href, img) {
    var esc = firetable.utilities.htmlEscape;
    var link = parse(href);
    var safeHref = esc(link ? link.href : img);
    return '<a class="inlineImgLink" href="' + safeHref + '" target="_blank" rel="noopener noreferrer" tabindex="-1">' +
      '<img src="' + esc(img) + '" class="inlineImage" alt="' + esc(alt(href)) + '"' +
      ' loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
      // ui-tells-ok: role-button-focus: out of the Tab order with its picture (the link's tabindex is -1); Settings → Show images turns them all off
      '<span role="button" class="hideImage" aria-label="Hide image">&times;</span></a>';
  }

  /**
   * Upgrade the image links in linkified chat HTML (from textToLinks()) to
   * pictures, as the settings say. Only anchors linkify made are matched.
   * @param {string} chatTxt
   * @returns {string}
   */
  function upgrade(chatTxt) {
    if (!firetable.showImages) return chatTxt;
    return chatTxt.replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>[^<]*<\/a>/gi, function (anchor, href) {
      var decoded = firetable.utilities.decodeEntities(href);
      return shown(decoded) ? html(decoded, src(decoded)) : anchor;
    });
  }

  /** A plain link again, as linkify makes them. */
  function plainLink(href) {
    var a = document.createElement("a");
    a.className = "userLink";
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.tabIndex = -1;
    a.textContent = href;
    return a;
  }

  /** Redraw the messages already in chat as the settings now say (links become pictures, or pictures links). */
  function redraw() {
    // The chat may be set aside with the members' part for the sign-in screen (users.js)
    var shell = firetable.appShell;
    var box = document.getElementById("actualChat") || (shell && shell.querySelector("#actualChat"));
    if (!box) return;
    box.querySelectorAll(".chatText a[href]:not(.inlineImgLink)").forEach(function (a) {
      var href = a.getAttribute("href");
      if (!shown(href)) return;
      a.insertAdjacentHTML("afterend", html(href, src(href)));
      a.remove();
    });
    box.querySelectorAll("a.inlineImgLink").forEach(function (a) {
      if (shown(a.getAttribute("href"))) return;
      var line = a.closest(".chatText");
      if (line) line.classList.remove("hideImg");
      a.replaceWith(plainLink(a.getAttribute("href")));
    });
    firetable.utilities.scrollToBottom();
  }

  /** "Show GIFs in chat" only counts with images on: greyed out and off to the touch otherwise. */
  function syncGifToggle() {
    var box = document.getElementById("showGifsToggle");
    var line = document.getElementById("showGifsLine");
    if (box) box.disabled = !firetable.showImages;
    if (line) line.classList.toggle("is-disabled", !firetable.showImages);
  }

  /**
   * Turn "Show images in chat" on or off: remember it and redraw the chat.
   * @param {boolean} on
   */
  function setEnabled(on) {
    firetable.showImages = !!on;
    try { localStorage[STORAGE.showImages] = firetable.showImages; } catch (e) { /* private mode */ }
    syncGifToggle();
    redraw();
  }

  /**
   * Turn "Show GIFs in chat" on or off: remember it and redraw the chat.
   * @param {boolean} on
   */
  function setGifs(on) {
    firetable.showGifs = !!on;
    try { localStorage[STORAGE.showGifs] = firetable.showGifs; } catch (e) { /* private mode */ }
    redraw();
  }

  // Pictures that don't load (gone, or not a picture after all) go back to
  // being a plain link. error doesn't bubble, so this listens in the capture
  // phase. Staying at the bottom as they load is the chat's sticky-bottom
  // tracker in state.js.
  document.addEventListener("error", function (e) {
    var t = e.target;
    var link = t && t.classList && t.classList.contains("inlineImage") && t.closest(".inlineImgLink");
    if (link) link.replaceWith(plainLink(link.getAttribute("href")));
  }, true);

  return { src: src, trusted: function (raw) { var u = parse(raw); return !!u && trusted(u); }, html: html, upgrade: upgrade, setEnabled: setEnabled, setGifs: setGifs, isGif: isGif, syncGifToggle: syncGifToggle };
})();
