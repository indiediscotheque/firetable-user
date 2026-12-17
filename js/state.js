/**
 * state.js — Central application state object for firetable.
 *
 * This is the single source of truth for all runtime state. Every property
 * is documented with its type and purpose. Other modules read/write these
 * properties directly via the global `firetable` object.
 *
 * Also sets up the chat scroll container, idle-detection, and throws early
 * if config.js is missing.
 */

// ─── Config Guard ────────────────────────────────────────────────────────────
if (typeof ftconfigs === "undefined") {
  throw new Error("config.js is missing! Copy config.js.example and rename to config.js. Edit this file and add your own app's information.");
}
// Text settings a config.js may leave out (older copies don't have them all)
["roomName", "roomNameShort", "defaultAlbumArtUrl", "logoImage", "roomInfoUrl",
  "facebookURL", "redditURL", "lastfmURL", "discordURL", "soundcloudURL"].forEach(function (k) {
  if (typeof ftconfigs[k] !== "string") ftconfigs[k] = k === "roomName" ? "firetable" : "";
});
// The room's own accounts, shown in the Community menu unless config.js sets
// its own (or "" to hide one), so they're live without editing the server's config.js
[["instagramURL", "https://www.instagram.com/indie_discotheque/"],
  ["threadsURL", "https://www.threads.com/@indie_discotheque"],
  ["blueskyURL", "https://bsky.app/profile/indiediscotheque.com"],
  ["patreonURL", "https://patreon.com/indiedisco"]].forEach(function (d) {
  if (typeof ftconfigs[d[0]] !== "string") ftconfigs[d[0]] = d[1];
});

// ─── Application State ──────────────────────────────────────────────────────
var firetable = {

  // ── Session ──
  /** @type {boolean}  Has firetable.init() been called? */
  started: false,
  /** @type {boolean}  Is the current user authenticated? */
  loggedIn: false,
  /** @type {string|null}  Current user's UID (set after login) */
  uid: null,
  /** @type {string|null}  Current user's display name */
  uname: null,

  // ── Avatars ──
  /** @type {string}  Robohash set name (e.g. "set1", "set2") */
  avatarset: "set1",
  /** @type {string|null}  Everyone's avatar style (AVATAR_STYLES): a supermod's choice, else the room's default */
  roomAvatarStyle: null,
  /** @type {string|null}  The season's style that everyone wears (October's monsters), Bouletmatons too; null = none */
  avatarForced: null,
  /** @type {string|null|undefined}  Your own saved Bouletmaton code (null = none saved yet, undefined = not loaded) */
  myBoulet: undefined,
  /** @type {boolean}  Whether you've switched your Bouletmaton on (users/<uid>/bouletOn) */
  myBouletOn: false,
  /** @type {string|null}  Current user's own avatar style key e.g. "dicebear:pixel-art" (null = room default) */
  avatarStyle: null,

  // ── Preview State ──
  /** @type {number}  Elapsed preview bar counter (seconds, in 0.2 increments) */
  pvCount: 0,
  /** @type {string|false}  Song key currently being previewed, or false */
  preview: false,
  /** @type {number|null}  setInterval ID for the preview progress bar */
  movePvBar: null,
  /** @type {number|null}  setTimeout ID for auto-stopping preview after 30s */
  ptimeout: null,
  /** @type {number|null}  Media type of the active preview (MEDIA_YOUTUBE / MEDIA_SOUNDCLOUD) */
  previewType: null,

  // ── Playback ──
  /** @type {number}  Index of the currently-active DJ seat (0-3) */
  playdex: 0,
  /** @type {number|null}  setInterval ID for the song progress bar */
  moveBar: null,
  /** @type {Object|null}  Current song data {cid, type, artist, title, started, duration, …} */
  song: null,
  /** @type {boolean}  Play notification sound on @-mentions? */
  playBadoop: true,

  // ── Idle ──
  /** @type {boolean}  Is the current user idle / tab hidden? */
  idle: false,
  /** @type {number|null}  Timestamp of last idle-state change */
  idleChanged: null,

  // ── Display Preferences ──
  /** @type {boolean}  Show inline images in chat? (typo preserved: "sbhowImages" in original) */
  showImages: false,
  /** @type {boolean}  Show GIFs sent from the GIF picker (js/gif-picker.js) as pictures? On unless turned off */
  showGifs: true,
  /** @type {string}  Screen control mode: "sync" | "on" | "off" */
  screenControl: "sync",
  /** @type {boolean}  Are festive lights showing? (manual switch OR season) */
  lights: false,
  /** @type {boolean}  Manual "lights" switch from Firebase */
  lightsManual: false,
  /** @type {boolean}  Server-side screen-up/down position (used when screenControl == "sync") */
  screenSyncPos: false,
  /** @type {boolean}  Should media playback be completely disabled? */
  disableMediaPlayback: false,
  /** @type {boolean}  Radio on: the room's song plays from its radio stream, not the players (js/radio.js; js/lazy.js sets it at start) */
  radioOn: false,
  /** @type {boolean}  Show avatar images in chat? */
  showAvatars: true,
  /** @type {boolean}  Show automatic now-playing song announcements in chat? */
  showSongAnnouncements: true,

  // ── SoundCloud ──
  /** @type {number|false}  Seek position (ms) to set when SC widget starts playing */
  scSeek: false,
  /** @type {Object|null}  SoundCloud Widget API instance */
  scwidget: null,
  /** @type {string}  URL of the current SoundCloud track's large artwork */
  scImg: "",
  /** @type {boolean|null}  Has the SoundCloud widget finished loading? */
  scLoaded: null,

  // ── YouTube ──
  /** @type {boolean|null}  Has the YouTube IFrame API finished loading? */
  ytLoaded: null,

  // ── Desktop Notifications ──
  /** @type {boolean}  Send desktop notifications on @-mentions? */
  desktopNotifyMentions: false,

  // ── Theme / Colours ──
  /** @type {string}  The default brand orange (never changes) */
  orange: COLOR_ORANGE,
  /** @type {string}  Current room accent colour (hex) — set by colorsChanged event */
  color: COLOR_ORANGE,
  /** @type {string}  Current text colour for accent backgrounds */
  countcolor: "#fff",

  // ── Playlist / Queue ──
  /** @type {Object|false}  Current playlist data keyed by song ID */
  queue: false,
  /** @type {string|null}  Which playlist panel is currently visible */
  listShowing: null,
  /** @type {number}  Play limit per DJ turn */
  playlimit: 2,

  // ── DOM / Parser ──
  /** @type {DOMParser|null}  Shared DOMParser for stripping HTML */
  parser: null,

  // ── Tag Editing ──
  /** @type {string|null}  Song ID currently being tag-edited */
  songToEdit: null,
  /** @type {Object|null}  Latest tag update data from server */
  tagUpdate: null,

  // ── Search Source Toggle ──
  /** @type {number}  1 = YouTube, 2 = SoundCloud — tracks the "Add" search toggle */
  searchSelectsChoice: MEDIA_YOUTUBE,
  /** @type {number}  1 = YouTube, 2 = SoundCloud — tracks the "Import" toggle */
  importSelectsChoice: MEDIA_YOUTUBE,

  // ── Chat State ──
  /** @type {string|false}  UID of the last person who sent a chat (for message grouping) */
  lastChatPerson: false,
  /** @type {string|false}  Chat ID of the last grouped message block */
  lastChatId: false,
  /** @type {boolean}  Suppress the first "now playing" chat message on page load */
  nonpmsg: true,
  /** @type {number}  Shared fire reaction count for the current song */
  fireCount: 0,
  /** @type {Object<string, boolean>}  User IDs that have fired on the current song */
  fireReactors: {},
  /** @type {Array<Object>}  Fire/rain reaction chat messages seen before current song state is ready */
  pendingFireReactions: [],

  // ── Mod Tools ──
  /** @type {Object|null}  Ban update subscription data */
  superCopBanUpdates: null,

  // ── Login ──
  /** @type {string|null}  Cached login form HTML (preserved across auth state changes) */
  loginForm: null,

  // ── Emoji ──
  /** @type {Object|null}  Map of shortname → unicode emoji character */
  emojiMap: null,
  /** @type {boolean}  Has the emoji picker been twemoji-parsed? */
  pickerInit: false,

  // ── @-Mention Autocomplete ──
  /** @type {boolean}  Is the user currently in @-mention mode? */
  atLand: false,
  /** @type {Array<string>}  All usernames available for @-mention */
  atUsers: [],
  /** @type {Array<string>}  Filtered usernames matching current @-string */
  atUsersFiltered: [],
  /** @type {string}  Characters typed after the @ symbol so far */
  atString: "",

  // ── Debug ──
  /** @type {boolean}  Enable verbose console logging */
  debug: false
};

// ─── Version ─────────────────────────────────────────────────────────────────
firetable.version = "01.12.08";

// ─── Chat Scroll Container ──────────────────────────────────────────────────
/** Native scroll container wrapper preserving the legacy chatScroll API shape. */
var chatScrollElement = document.getElementById('chatsWrap');
var chatScroll = chatScrollElement ? {
  el: chatScrollElement,
  contentEl: chatScrollElement,
  contentWrapperEl: chatScrollElement,
  getScrollElement: function () {
    return chatScrollElement;
  }
} : null;

/**
 * Sticky-bottom tracking. While pinned, any growth of the chat (new messages,
 * late-loading images/emoji/cards, now-playing updates, font swaps, the panel
 * being shown or resized) keeps the newest message fully in view. Only the
 * user scrolling away (wheel, touch, keys, scrollbar drag) unpins it; reaching
 * the bottom again re-pins it. Scrolls the user didn't make (layout clamping,
 * scroll anchoring, a panel being re-shown) never unpin it.
 */
var chatPinned = true;

if (chatScroll) {
  (function () {
    var wrap = chatScroll.getScrollElement();
    var content = document.getElementById('chats') || wrap;
    var lastIntent = 0;
    var pointerDown = false;
    var NAV_KEYS = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/;

    var markIntent = function () { lastIntent = Date.now(); };
    var userIsScrolling = function () { return pointerDown || Date.now() - lastIntent < 1000; };
    var ready = function () { return firetable.utilities && firetable.utilities.scrollToBottom; };
    var repin = function () {
      if (chatPinned && ready()) firetable.utilities.scrollToBottom();
    };

    wrap.addEventListener('wheel', markIntent, { passive: true });
    wrap.addEventListener('touchstart', markIntent, { passive: true });
    wrap.addEventListener('touchmove', markIntent, { passive: true });
    wrap.addEventListener('pointerdown', function () { pointerDown = true; markIntent(); }, { passive: true });
    var release = function () { if (pointerDown) { pointerDown = false; markIntent(); } };
    window.addEventListener('pointerup', release, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (NAV_KEYS.test(e.key) && wrap.contains(document.activeElement)) markIntent();
    }, { passive: true });

    wrap.addEventListener('scroll', function () {
      // Hidden/collapsed panel: nothing to measure
      if (wrap.clientHeight === 0 || !ready()) return;
      if (firetable.utilities.chatDistanceFromBottom() <= 25) {
        chatPinned = true;
        firetable.utilities.showMoreChats(false);
      } else if (userIsScrolling()) {
        chatPinned = false;
      } else {
        repin(); // moved by layout, not the user: stay on the newest message
      }
    }, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(repin);
      ro.observe(wrap);
      ro.observe(content);
    }
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(repin).observe(content, { childList: true, subtree: true, characterData: true });
    }
    // Inline images, avatars and emoji: load/error don't bubble, so capture them
    wrap.addEventListener('load', repin, true);
    wrap.addEventListener('error', repin, true);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(repin);
    window.addEventListener('load', repin);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) repin();
    });
  })();
}

// ─── Global Player Reference ────────────────────────────────────────────────
/** @type {YT.Player}  YouTube IFrame Player instance (set in onYouTubeIframeAPIReady) */
var player;

// ─── Idle Detection ─────────────────────────────────────────────────────────
/**
 * Marks you idle after IDLE_TIMEOUT without mouse, keyboard or touch, or
 * when the tab is hidden, and active again on the next activity or when the
 * tab shows. Others see it in the room (ftapi.actions.changeIdleStatus skips
 * repeats, so reporting the same state twice costs nothing).
 *
 * A hidden tab counts as away once it has stayed hidden HIDDEN_AWAY (a
 * minute) on a computer: every report reaches every browser in the room
 * (the database bills each), and a quick look at another tab isn't worth
 * two. On a touch screen it's at once, as before: a phone that locks stops
 * the page's timers, so a later report might never be sent (and the bot's
 * push notifications go to people who are away). Leaving the page reports
 * at once everywhere.
 */
var idleTracker = (function () {
  var timer = null, idle = false, last = 0, hiding = null;
  var HIDDEN_AWAY = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 0 : 60000;
  var report = function (isIdle) { ftapi.actions.changeIdleStatus(isIdle, 1); };
  var schedule = function () {
    clearTimeout(timer);
    timer = setTimeout(function () { idle = true; report(true); }, IDLE_TIMEOUT);
  };
  var activity = function () {
    if (idle) { idle = false; report(false); }
    var now = Date.now();
    if (now - last < 1000) return; // mousemove fires constantly: restart the clock at most once a second
    last = now;
    schedule();
  };
  ["mousemove", "keydown", "mousedown", "touchstart"].forEach(function (ev) {
    window.addEventListener(ev, activity, { passive: true, capture: true });
  });
  var away = function () { clearTimeout(hiding); hiding = null; if (document.hidden) report(true); };
  document.addEventListener("visibilitychange", function () {
    clearTimeout(hiding);
    hiding = null;
    if (document.hidden) {
      if (HIDDEN_AWAY) hiding = setTimeout(away, HIDDEN_AWAY);
      else report(true);
    } else {
      idle = false;
      report(false);
      last = 0;
      schedule();
    }
  });
  // the page going away (closed, or frozen in the background): no minute to wait
  window.addEventListener("pagehide", away);
  document.addEventListener("freeze", away);
  schedule();
  return { isIdle: function () { return idle || document.hidden; } };
})();
