/**
 * import-drop.js — a playlist's link dropped on Your playlists opens Import
 * at that playlist's songs, headed for the list on screen.
 *
 * A YouTube playlist, a SoundCloud set and a Spotify playlist (open.spotify.com
 * or a spotify:playlist: URI, dragged from Spotify's app or web player) all
 * go the way Import takes them: you see the songs, what's already there and
 * what wasn't found, and Import N songs puts them in. A song's link still
 * goes straight in (firetable.actions.queueFromLink).
 *
 * A drag often carries one link several ways (its address and its spotify:
 * URI), so the same playlist dropped twice in a moment opens once.
 */

(function (I) {
  if (!I) return;
  var last = { key: "", at: 0 };

  var el = function (id) { return document.getElementById(id); };
  var say = function (msg) { firetable.ui.toast(msg, "error"); };

  /** The same playlist, a moment ago (one drop, several of its links)? */
  var again = function (key) {
    var now = Date.now();
    var same = last.key === key && now - last.at < 1500;
    last = { key: key, at: now };
    return same;
  };

  /** Into the list the drop landed on: Import's "A playlist you have". */
  var aimAtShownList = function () {
    var shown = firetable.ui.shownList && firetable.ui.shownList();
    var have = document.querySelector('input[name="im-dest"][value="have"]');
    if (!shown || !have) return;
    have.checked = true;
    I.destNext = shown;
  };

  /** Open Import and show one playlist's songs (`show` does the showing). */
  var openWith = function (show) {
    var d = el("importPromptBox");
    if (!d) return;
    aimAtShownList();
    if (!d.open) d.showModal();
    show();
  };

  var spotify = function (id) {
    var tab = el("spimportchoice");
    if (!tab || tab.hidden) {
      if (!again("sp-off:" + id)) say("Spotify playlists can't be imported right now: the room's bot can't read Spotify. Export it as a CSV and use Import, A list of songs.");
      return;
    }
    if (again("sp:" + id)) return;
    openWith(function () { I.showSpotify(id); });
  };

  var playlist = function (p, link, notPlaylist) {
    if (again(p.type + ":" + (p.id || p.url))) return;
    I.peek(p).then(function (meta) {
      if (meta && !meta.failed) return openWith(function () { I.show(meta); });
      // on.soundcloud.com short links can be a song: it goes in as one
      if (Number(p.type) === MEDIA_SOUNDCLOUD && !meta && notPlaylist) return notPlaylist(link);
      say(meta && meta.failed ? "Couldn't reach YouTube for that playlist. Try dropping it again." : "That playlist isn't public, or it's gone.");
    });
  };

  /**
   * A dropped link, if it's a playlist's: Import opens at its songs.
   * @param {string} link
   * @param {Function} [notPlaylist] - called with the link when a short link turns out to be a song
   * @returns {boolean} whether it was a playlist's link (or a Spotify link), handled here
   */
  I.dropLink = function (link, notPlaylist) {
    var text = String(link || "").trim();
    var sp = I.parseSpotify(text);
    if (sp) { spotify(sp); return true; }
    if (/^(?:https?:\/\/(?:open|play)\.spotify\.com\/|spotify:)/i.test(text)) {
      if (!again("sp-other:" + text)) say("That's a Spotify song, album or artist. Drop a Spotify playlist's link, or search for the song in Find tracks.");
      return true;
    }
    var p = I.parseLink(text);
    if (!p) return false;
    playlist(p, text, notPlaylist);
    return true;
  };
})(firetable.importer);
