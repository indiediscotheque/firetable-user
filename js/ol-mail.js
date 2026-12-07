/**
 * ol-mail.js — what the email theme shows of the room (js/olskin.js calls
 * these while it's on; css/olskin.css draws them):
 * - the song as a message: its subject (artist and title), who it's from
 *   (the DJ), who else it went to (the other DJs, and the waitlist as Cc),
 *   when it started, and the song as an attachment with its time so far;
 * - fire, as the message's thumbs-up and its count;
 * - the folders' counts: unread mentions on Inbox, the songs in your playlist
 *   on Drafts, how many are here on the room's group;
 * - everyone's face as their initials in a circle, as a mail program draws
 *   people: the room's own avatars stay underneath, covered.
 *
 * Loaded by js/lazy.js with the theme, before js/olskin.js.
 */
firetable.olMail = (function () {
  "use strict";

  var $id = function (id) { return document.getElementById(id); };
  var text = function (id) { var el = $id(id); return el ? el.textContent.replace(/\s+/g, " ").trim() : ""; };
  var set = function (id, value) { var el = $id(id); if (el && el.textContent !== value) el.textContent = value; };
  var TONES = 8; // the circles' colours (css/olskin.css [data-ol-c])
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  /** The room's name: the mailbox, and who a message is from between DJs. */
  function room() { return ftconfigs.roomNameShort || ftconfigs.roomName || "Indie Discotheque"; }

  // ─── Faces ────────────────────────────────────────────────────────────────

  /** "Mira Day" → "MD", "dj_rook" → "DR", "matt" → "M". */
  function initials(name) {
    var parts = String(name || "").trim().split(/[\s._-]+/).filter(Boolean);
    if (!parts.length) return "";
    var first = Array.from(parts[0])[0] || "", second = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] || "" : "";
    return (first + second).toUpperCase();
  }

  /** A name's colour, the same every time. */
  function tone(name) {
    var h = 0, s = String(name || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % TONES;
  }

  /** Whose face an avatar is: its own uid, its row's, yours in the account button, else its label. */
  function nameOf(el) {
    var uid = el.getAttribute("data-avatar-uid") || el.getAttribute("data-stage-uid");
    if (!uid) { var row = el.closest("[data-userid]"); uid = row && row.getAttribute("data-userid"); }
    if (!uid && el.closest("#loggedInUser, #nav-accountMenu")) uid = ftapi.uid;
    var user = uid && ftapi.users && ftapi.users[uid];
    if (user && user.username) return user.username;
    var line = el.closest(".newChat, .prson, .waitlist-item, .d-mention");
    var named = line && line.querySelector(".chatName, .prsnName, .waitlist-name");
    if (named && named.textContent.trim()) return named.textContent.trim();
    return (el.getAttribute("aria-label") || "").replace(/\s+—.*$/, "");
  }

  function mark(el, name) {
    var i = initials(name);
    if (el.getAttribute("data-ol-i") !== i) el.setAttribute("data-ol-i", i);
    var c = String(tone(name));
    if (el.getAttribute("data-ol-c") !== c) el.setAttribute("data-ol-c", c);
  }

  /** Every face on the page, by name. */
  function faces() {
    document.querySelectorAll(".ft-avatar:not(.skel)").forEach(function (el) { mark(el, nameOf(el)); });
  }

  // ─── The message ──────────────────────────────────────────────────────────

  /** "Fri 12/4/2026 10:13 AM", as a mail program dates a message. */
  function when(ms) {
    var d = new Date(ms);
    if (!ms || isNaN(d)) return "";
    var h = d.getHours(), m = d.getMinutes();
    return DAYS[d.getDay()] + " " + (d.getMonth() + 1) + "/" + d.getDate() + "/" + d.getFullYear() + " " +
      (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h < 12 ? "AM" : "PM");
  }

  /** "10:13 AM": a message from today, in the list. */
  function clock(ms) { return when(ms).split(" ").slice(2).join(" "); }

  /** Names from the decks or the waitlist, without `skip`. */
  function names(list, skip) {
    var out = [];
    Object.keys(list || {}).forEach(function (k) {
      var p = list[k];
      if (p && p.name && p.id !== skip) out.push(p.name);
    });
    return out;
  }

  /** The subject: "Artist - Title", as the stage has them (its loading words too). */
  function subject() {
    var track = text("track"), artist = text("artist");
    return artist ? artist + " - " + track : track || "(No subject)";
  }

  function message() {
    var song = firetable.song || {};
    var playing = !!(song.cid && song.djname);
    var from = playing ? song.djname : room();
    var subj = subject();
    set("ol-subject", subj);
    set("ol-from", from);
    var face = $id("ol-fromFace");
    if (face) { face.textContent = initials(from); face.setAttribute("data-ol-c", String(tone(from))); }
    var to = names(firetable.tableData, song.djid), cc = names(firetable.waitlistData, song.djid);
    set("ol-to", "To: " + (to.length ? to.join("; ") : room()) + (cc.length ? "   Cc: " + cc.join("; ") : ""));
    set("ol-when", playing ? when(song.started) : "");
    set("ol-attName", subj + ".mp3");
    var att = $id("ol-attach"), now = $id("ol-now");
    if (att) att.hidden = !playing;
    // the same song, as Inbox's first message
    if (now) now.classList.toggle("ol-idle", !playing); // nothing playing: only a phone shows it (it's the way to the chat there)
    set("ol-nowFrom", from);
    set("ol-nowSubject", text("track"));
    set("ol-nowArtist", text("artist"));
    set("ol-nowWhen", playing ? clock(song.started) : "");
    var nowFace = $id("ol-nowFace");
    if (nowFace) { nowFace.textContent = initials(from); nowFace.setAttribute("data-ol-c", String(tone(from))); }
    like();
    tick();
  }

  /** Fire, on the message: yours, and the room's count. */
  function like() {
    var fire = $id("fire"), btn = $id("ol-like"), count = $id("st-fireCount");
    if (!fire || !btn) return;
    var on = fire.classList.contains("on");
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.hidden = fire.hidden || !fire.getClientRects().length; // no fire to give: not signed in, or nothing playing
    set("ol-likes", count && !count.hidden ? count.textContent.trim() : "");
  }

  /** The attachment's time so far and time left, and its line, from the stage's own clocks. */
  function tick() {
    var up = text("timrUp"), left = text("timr");
    set("ol-attMeta", up && left ? up + " / " + left : up || left);
    var from = $id("prgbarbar"), bar = $id("ol-attBar");
    if (from && bar && bar.style.width !== from.style.width) bar.style.width = from.style.width;
  }

  // ─── The ribbon ───────────────────────────────────────────────────────────

  // the player bar's buttons, and what each is called on the ribbon (css/olskin.css draws its icon and this word)
  var AS = { skipTrigger: "Delete", grab: "Archive", "st-grabPick": "Move to", npModBtn: "Report", songlink: "Forward", fire: "Flag",
    snoozeBtn: "Snooze", "st-cast": "Print", reloadtrack: "Sync", screenControl: "Reading pane", fullscreenBtn: "Full screen" };

  function name(el, word) { if (el && el.getAttribute("data-ol-as") !== word) el.setAttribute("data-ol-as", word); }

  /** Name the room's buttons for the ribbon. The bar draws its stop and its mute again as they change. */
  function ribbon() {
    Object.keys(AS).forEach(function (id) { name($id(id), AS[id]); });
    name(document.querySelector("#pv-transport .pb-main"), "Work offline");
    name(document.querySelector("#dMini .d-mute"), "Read aloud");
  }

  // ─── The folders' counts ──────────────────────────────────────────────────

  function counts() {
    var badge = $id("inboxBadge");
    set("ol-nInbox", badge && !badge.hidden ? badge.textContent.trim() : "");
    var songs = document.querySelectorAll("#mainqueue > .pvbar").length;
    set("ol-nDrafts", songs ? "[" + songs + "]" : "");
    set("ol-nPeople", text("numListeners").replace(/\D+/g, ""));
  }

  return { room: room, initials: initials, tone: tone, faces: faces, when: when, subject: subject, message: message, like: like, tick: tick, ribbon: ribbon, counts: counts };
})();
