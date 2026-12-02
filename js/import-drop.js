/**
 * import-drop.js — a Spotify, YouTube or SoundCloud link dropped on Your
 * playlists, where Import's own way of taking it is needed.
 *
 * A playlist's link (a YouTube playlist, a SoundCloud set, a Spotify playlist)
 * and a Spotify album's open Import at its songs, headed for the list on
 * screen: you see the songs, what's already there and what wasn't found, and
 * Import N songs puts them in. A Spotify song goes straight in, as a YouTube
 * or SoundCloud song's link does: the room's bot reads it on Spotify and finds
 * it (importJobs/<uid>/<job> with spotify and spotifyKind "track", the
 * hostbot's lib/imports.js), and the best match is added. Spotify links come
 * as open.spotify.com addresses or spotify: URIs (Spotify's app and web player
 * drag both); Spotify is read only while the bot says it can
 * (discover/caps/spotify, which shows Import's Spotify tab).
 *
 * A drop is taken whole (firetable.actions.queueFromLinks → I.dropLinks): a
 * drag from Spotify carries a song several ways (its address, its spotify:
 * URI) and its album's, artist's or playlist's links too, so each song counts
 * once and a drop with a song in it adds the song, never its album or
 * playlist. The same thing dropped again within a moment counts once too.
 */

(function (I) {
  if (!I) return;
  var recent = {};

  var el = function (id) { return document.getElementById(id); };
  var say = function (msg) { firetable.ui.toast(msg, "error"); };

  /** The same thing, dropped a moment ago? */
  var again = function (key) {
    var now = Date.now();
    var same = recent[key] && now - recent[key] < 1500;
    recent[key] = now;
    return !!same;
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

  // ─── Spotify ──────────────────────────────────────────────────────────────

  /** A Spotify link's kind and id ({kind: "track", id}), or null. */
  var spotifyLink = function (text) {
    var list = I.parseSpotify(text);
    if (list) return { kind: "playlist", id: list };
    var m = text.match(/^https?:\/\/(?:open|play)\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|artist|show|episode)\/([A-Za-z0-9]{22})(?:[/?#]|$)/i) ||
      text.match(/^spotify:(track|album|artist|show|episode):([A-Za-z0-9]{22})$/i);
    return m ? { kind: m[1].toLowerCase(), id: m[2] } : null;
  };

  /** Whether the room's bot reads Spotify now (Import's Spotify tab shows then); says so when it doesn't. */
  var botReadsSpotify = function (key) {
    var tab = el("spimportchoice");
    if (tab && !tab.hidden) return true;
    if (!again("sp-off:" + key)) say("Spotify can't be read right now: the room's bot can't reach it. Try again later, or search for the song in Find tracks.");
    return false;
  };

  var spotify = function (sp) {
    var key = sp.kind + ":" + sp.id;
    if (!botReadsSpotify(key) || again("sp:" + key)) return;
    if (sp.kind === "track") return findSong(sp.id);
    openWith(function () { I.showSpotify(sp.id, sp.kind === "album" ? "album" : null); });
  };

  // a dropped Spotify song: the bot reads and finds it, the best match goes in
  var SONG_WAIT = 90000;
  var findSong = function (id) {
    if (!window.ftapi || !ftapi.uid) return say("Join to add songs to your playlists.");
    var list = (firetable.ui.shownList && firetable.ui.shownList()) || "0";
    var format = firetable.utilities.listFormat(list) || "ytm";
    var ref = ftapi.db().ref("importJobs/" + ftapi.uid).push();
    var fn = null, timer = null, over = false;
    var finish = function (val, why) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (fn) ref.off("value", fn);
      ref.remove().catch(function () { /* already gone */ });
      if (why) say(why);
      else addFound(val);
    };
    firetable.ui.toast("Finding that Spotify song\u2026");
    ref.set({ spotify: id, spotifyKind: "track", format: format, status: "new", at: firebase.database.ServerValue.TIMESTAMP }).then(function () {
      timer = setTimeout(function () { finish(null, "The room's bot didn't answer about that Spotify song. Try dropping it again in a little while."); }, SONG_WAIT);
      fn = ref.on("value", function (snap) {
        var val = snap.val();
        if (!val) return;
        if (val.status === "failed") finish(null, val.note || "The room's bot couldn't read that Spotify song. Try again later.");
        else if (val.status === "done") finish(val);
      });
    }, function () {
      finish(null, "The room's bot can't look songs up right now. Try again later.");
    });
  };

  /** The bot's answer for a dropped song: its best match into the list, or why not. */
  var addFound = function (val) {
    var item = (val.items && (val.items[0] || val.items["0"])) || {};
    var asked = (item.a ? item.a + " - " : "") + (item.t || "that song");
    var r = val.results && (val.results[0] || val.results["0"]);
    var picks = r && Array.isArray(r.picks) ? r.picks.filter(function (p) { return p && p.cid; }) : [];
    if (!picks.length) {
      say(r && r.s === "later" ? "Couldn't look up \u201c" + asked + "\u201d right now. Try again later." : "Couldn't find \u201c" + asked + "\u201d to play here.");
      return;
    }
    var p = picks[0];
    var name = (p.artist ? p.artist + " - " : "") + (p.title || asked);
    firetable.actions.queueTrack(String(p.cid), name, Number(p.type) || MEDIA_YOUTUBE, false, { img: p.img, url: p.url });
  };

  // ─── YouTube and SoundCloud playlists ─────────────────────────────────────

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
   * What a dropped link is: {what: "song"|"list"|"other", key, sp?, p?}.
   * A song is a Spotify song's or one that goes straight in (YouTube, SoundCloud);
   * a list is a playlist's or a Spotify album's; other, a Spotify artist or podcast.
   */
  var sortLink = function (text) {
    var sp = spotifyLink(text);
    if (sp) return { what: sp.kind === "track" ? "song" : /^(playlist|album)$/.test(sp.kind) ? "list" : "other", key: "sp:" + sp.kind + ":" + sp.id, sp: sp };
    if (/^(?:https?:\/\/(?:open|play)\.spotify\.com\/|spotify:)/i.test(text)) return { what: "other", key: text };
    var p = I.parseLink(text);
    if (p) return { what: "list", key: p.type + ":" + (p.id || p.url), p: p };
    return { what: "song", key: firetable.actions.extractYoutubeVideoId(text) || text };
  };

  /**
   * One drop's links: its songs go in, each once (a song's own link before
   * its album's or playlist's, which are left alone then); with no song, the
   * first playlist or album opens Import.
   * @param {Array<string>} links
   * @param {Function} asSong - adds a YouTube or SoundCloud song's link
   */
  I.dropLinks = function (links, asSong) {
    var seen = {}, got = { song: [], list: [], other: [] };
    (links || []).forEach(function (link) {
      var text = String(link || "").trim();
      var it = text && sortLink(text);
      if (!it || seen[it.key]) return;
      seen[it.key] = true;
      it.text = text;
      got[it.what].push(it);
    });
    if (got.song.length) {
      got.song.forEach(function (it) { if (it.sp) spotify(it.sp); else asSong(it.text); });
    } else if (got.list.length) {
      var first = got.list[0];
      if (first.sp) spotify(first.sp);
      else playlist(first.p, first.text, asSong);
    } else if (got.other.length && !again("sp-other:" + got.other[0].key)) {
      say("That's a Spotify artist or podcast. Drop a Spotify song, album or playlist.");
    }
  };
})(firetable.importer);
