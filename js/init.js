/**
 * init.js — Application bootstrap.
 *
 * This is the last module loaded. It defines firetable.init() which:
 *  1. Marks the app as started
 *  2. Applies room branding from ftconfigs (title, logo, social links)
 *  3. Sets up the DOMParser for HTML stripping
 *  4. Binds the window resize handler (debounced)
 *  5. (The SoundCloud widget is made on first use: firetable.media.scLoad, js/sc-player.js)
 *  6. Removes playlist/tag editor DOM templates for later cloning
 *  7. Boots Firebase via ftapi.init()
 *  8. Binds auth lifecycle events (login, logout, reconnect, ban)
 *  9. Calls firetable.ui.init() to wire up the rest of the UI, then
 *     firetable.install.init() ("Get the app" guide, js/install.js),
 *     firetable.cast.init() (the speaker and TV guide, js/cast.js) and
 *     firetable.push.init() (@mention push notifications, js/push.js)
 *
 * The final line auto-starts the app: `if (!firetable.started) firetable.init();`
 *
 * Depends on: All other modules must be loaded before this file.
 */

// ─── Bootstrap ───────────────────────────────────────────────────────────────

firetable.init = function () {
  console.log(
    "\n" +
    " (                           )             )   (\n" +
    " )\\ )   (    (       (    ( /(      )   ( /(   )\\     (\n" +
    "(()/(   )\\   )(     ))\\   )\\())  ( /(   )\\()) (_))   ))\\\n" +
    " /(_)) ((_) (()\\   /((_) (_))/   )(_)) ((_)\\  | |   /((_)\n" +
    "(_) _|  (_)  ((_) (_))   | |_   ((_)_  | |(_) | |  (_))\n" +
    " |  _|  | | | '_| / -_)  |  _|  / _` | | '_ \\ | |  / -_)\n" +
    " |_|    |_| |_|   \\___|   \\__|  \\__,_| |_.__/ |_|  \\___|"
  );

  firetable.started = true;

  // ── Room Branding ──
  var welcomeName = document.getElementById("welcomeName");
  if (welcomeName) welcomeName.textContent = ftconfigs.roomName;

  // Avatars (helpers.js avatarURL): the room's style is a supermod's choice
  // (roomSettings/avatarStyle, Mod tools, applied in settings.js), else config.js
  // avatarset, else Bouletmaton (members' own, robot busts for the rest). The season (monsters in October)
  // overrides it for everyone, Bouletmatons too, unless config.js sets
  // avatarset; the supermod's choice comes back when the season ends.
  firetable.roomAvatarDefault = firetable.utilities.normalizeAvatarStyle(ftconfigs.avatarset) || DEFAULT_AVATAR_STYLE;
  firetable.avatarForced = firetable.utilities.normalizeAvatarStyle(ftconfigs.avatarset) ? null
    : firetable.utilities.seasonalAvatarStyle(new Date());
  firetable.roomAvatarStyle = firetable.roomAvatarDefault;
  firetable.avatarset = /^robohash:/.test(firetable.utilities.baseAvatarStyle()) ? firetable.utilities.baseAvatarStyle().slice(9) : "set1";
  document.documentElement.setAttribute("data-avatars", firetable.utilities.avatarKind());

  // Social links — show each icon only if the URL is configured
  var socialLinks = [
    { cls: "facebook",   url: ftconfigs.facebookURL },
    { cls: "instagram",  url: ftconfigs.instagramURL },
    { cls: "reddit",     url: ftconfigs.redditURL },
    { cls: "threads",    url: ftconfigs.threadsURL },
    { cls: "discord",    url: ftconfigs.discordURL },
    { cls: "soundcloud", url: ftconfigs.soundcloudURL },
    { cls: "bluesky",    url: ftconfigs.blueskyURL },
    { cls: "lastfm",     url: ftconfigs.lastfmURL },
    { cls: "patreon",    url: ftconfigs.patreonURL }
  ];
  socialLinks.forEach(function (link) {
    if (!link.url) return;
    document.querySelectorAll(".sociallogo." + link.cls).forEach(function (a) { a.setAttribute("href", link.url); });
  });

  // Social popover: position anchored to trigger, swap icon on toggle
  var socialPopoverEl = document.getElementById('socialPopover');
  if (socialPopoverEl) {
    socialPopoverEl.addEventListener('toggle', function (e) {
      var btn = document.getElementById('socialTrigger');
      var icon = btn && btn.querySelector('[class*="material-symbols-"]');
      if (e.newState === 'open') {
        if (icon) icon.textContent = 'close';
        socialPopoverEl.style.visibility = 'hidden';
        firetable.ui.positionPopover(btn, socialPopoverEl, document.getElementById('socialArrow'));
      } else {
        if (icon) icon.textContent = 'diversity_3'; // the room's people elsewhere (index.html)
      }
    });
  }

  if (ftconfigs.logoImage) {
    var roomLogo = document.getElementById("roomlogo");
    if (roomLogo) roomLogo.style.backgroundImage = "url(" + ftconfigs.logoImage + ")";
  }
  // The page's own title stands when it already names the room (index.html,
  // and each library page under /music/); otherwise the room's name.
  if (ftconfigs.roomName && document.title.indexOf(ftconfigs.roomName) === -1) document.title = ftconfigs.roomName + " | firetable";
  // About: the header's, and the account menu's (wide screens)
  if (ftconfigs.roomInfoUrl.length) {
    document.querySelectorAll("#roomInfo, #nav-acctAbout").forEach(function (a) { a.setAttribute("href", ftconfigs.roomInfoUrl); });
  }
  var version = document.getElementById("version");
  if (version) version.textContent = "You're running firetable v" + firetable.version + ".";

  // ── Utilities Setup ──
  firetable.utilities.getEmojiMap();
  firetable.parser = new DOMParser();

  // (Nothing here follows the window's size: the SoundCloud cover's canvas
  // follows the screen's size itself, glitch.js, and the YouTube player is
  // sized in CSS, taller than the frame, to crop its chrome.)

  firetable.utilities.scrollToBottom();

  // ── SoundCloud Widget: made the first time something plays from
  // SoundCloud (firetable.media.scLoad in sc-player.js), not on every visit ──

  // ── Firebase Init ──
  ftapi.init(ftconfigs.firebase);

  // ── Discover (always on since 5.3). Sign-in is
  // reported later, so its listeners are in place in time. ──
  if (firetable.discover) firetable.discover.init();
  // the theme: Live's left column on a computer, else in the header (js/theme-slot.js)
  firetable.themeSlot.init();

  // ── Auth Lifecycle Events ──

  /** User successfully logged in */
  ftapi.events.on("loggedIn", function (data) {
    firetable.actions.loggedIn(data);
    // your listening, kept for you alone (Charts › You): js/listen-log.js
    ftLazy.own("listen-js", "js/listen-log.js").then(function () { firetable.listenLog.begin(); }, function () { /* offline: the next sign-in tries again */ });
  });

  /** User logged out */
  ftapi.events.on("loggedOut", firetable.actions.showLoginScreen);

  /** Firebase reconnected after a network drop */
  ftapi.events.on("authReconnected", function () {
    firetable.debug && console.log('reconnected');
    document.body.classList.remove('disconnected');
    var newchat = document.getElementById('newchat');
    if (newchat) { newchat.disabled = false; newchat.focus(); }
  });

  /** Firebase connection lost */
  ftapi.events.on("authDisconnected", function () {
    firetable.debug && console.log('disconnected');
    document.body.classList.add('disconnected');
    var newchat = document.getElementById('newchat');
    if (newchat) { newchat.disabled = true; newchat.blur(); }
  });

  /** Current user was banned */
  ftapi.events.on("userBanned", function () {
    firetable.debug && console.log("ban detected.");
    if (document.getElementById("notice") == null) {
      document.querySelectorAll('.notice').forEach(function (n) { n.id = 'notice'; });
    }
  });

  /** Current user was un-banned */
  ftapi.events.on("userUnbanned", function () {
    window.location.reload();
  });

  // ── Visibility-change recovery ─────────────────────────────────────────
  // Chrome suppresses audible autoplay in background tabs.  When the user
  // returns, retry playback so they don't have to click "refresh audio".
  document.addEventListener('visibilitychange', function () {
    // (nothing playing, the bot's cid 0 too: nothing to start again, or the last song loaded would play)
    if (document.hidden || firetable.disableMediaPlayback || firetable.radioOn || !firetable.song || firetable.song.cid == 0) return; // (the radio sees to itself)
    var vol = firetable.utilities.getEffectiveVolume(true);
    if (firetable.song && firetable.song.type == MEDIA_YOUTUBE && firetable.ytLoaded && !firetable.preview) {
      if (player.getPlayerState() !== 1) {
        player.setVolume(vol);
        player.playVideo();
      }
    } else if (firetable.song && firetable.song.type == MEDIA_SOUNDCLOUD && firetable.scLoaded && !firetable.preview) {
      firetable.scwidget.isPaused(function (paused) {
        if (paused) {
          firetable.scwidget.setVolume(vol);
          firetable.scwidget.play();
        }
      });
    }
  });

  // ── UI Init (wires everything up) ──
  firetable.ui.init();
  // the extras: one a browser can't do is reported, and the rest still start
  ["install", "cast", "push", "snow"].forEach(function (part) {
    try { firetable[part].init(); } catch (e) { if (window.reportError) reportError(e); else setTimeout(function () { throw e; }); }
  });
  // the screen stays on while the app is in front (js/keep-awake.js, with its switch in Settings): once the page is up
  setTimeout(function () { ftLazy.own("keep-awake-js", "js/keep-awake.js").catch(function () { /* offline: the next visit */ }); }, 2000);
  if (firetable.tt) firetable.tt.init();
  if (firetable.ol) firetable.ol.init();
};

// ─── Auto-start ──────────────────────────────────────────────────────────────
if (!firetable.started) firetable.init();
