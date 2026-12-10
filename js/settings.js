/**
 * settings.js — Settings: what's kept on this device, and the controls that
 * change it.
 *
 * - On/off settings (media, images, avatars, song announcements, "is
 *   typing", the chat sound, mention notifications, previews over the room)
 * - Your name on public pages (kept with your account)
 * - The screen (sync, always on, off), light mode and view density
 * - Avatars: the room's style (a supermod's choice in Mod tools) and the
 *   Profile picker
 *
 * initSettings runs first (ui.init), then setupSettings binds the controls.
 *
 * Depends on: state.js (firetable), constants.js (STORAGE,
 *   DEFAULT_AVATAR_STYLE), firetable.js (ftapi), head.js (ftLook), ui.js
 *   (toast, hidePlayerControls, showPlayerControls), helpers.js
 */

firetable.ui = firetable.ui || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var check = function (id, on) { var el = byId(id); if (el) el.checked = on; };
  var setValue = function (id, value) { var el = byId(id); if (el) el.value = value; };
  /** Do `fn` when the control with this id changes (`this` is the control). */
  var onChange = function (id, fn) { var el = byId(id); if (el) el.addEventListener('change', fn); };

  /**
   * Read an on/off setting. Anything other than "true"/"false" (missing, or
   * mangled by an extension) falls back to the default and is rewritten.
   */
  function readSetting(key, fallback) {
    var raw = localStorage[key];
    if (raw === "true") return true;
    if (raw === "false") return false;
    localStorage[key] = fallback;
    return fallback;
  }

  /**
   * Pictures in chat came on by default on December 10, 2026, once only
   * trusted image hosts could show (js/chat-images.js). Before then the
   * default "off" was saved on every device, so each device gets the new
   * default once; turned off after that, it stays off.
   */
  function imagesOnOnce() {
    if (localStorage[STORAGE.showImagesOn]) return;
    localStorage[STORAGE.showImages] = true;
    localStorage[STORAGE.showImagesOn] = "1";
  }

  /** Older versions saved mention notifications under the key "undefined": move it. */
  function moveLegacyNotify() {
    var legacy = localStorage["undefined"];
    if (legacy !== "true" && legacy !== "false") return;
    if (typeof localStorage[STORAGE.notifyMentions] == "undefined") localStorage[STORAGE.notifyMentions] = legacy;
    localStorage.removeItem("undefined");
  }

  /** The screen as it was left: synced to the room, always on, or off. */
  function restoreScreen() {
    var screenControl = localStorage[STORAGE.screenControl];
    if (["sync", "on", "off"].indexOf(screenControl) === -1) {
      localStorage[STORAGE.screenControl] = "sync";
      firetable.screenControl = "sync";
    } else {
      firetable.screenControl = screenControl;
      firetable.ui.applyScreenSetting();
    }
    firetable.ui.updateScreenBtn(firetable.screenControl);
  }

  /**
   * Restore user settings from localStorage and apply them to the UI.
   * Called once during firetable.ui.init().
   */
  firetable.ui.initSettings = function () {
    // (a popped-out chat never plays: the room's own window does, js/popout.js)
    firetable.disableMediaPlayback = readSetting(STORAGE.disableMedia, false) || ftPopout;
    check("mediaDisableToggle", firetable.disableMediaPlayback);
    if (firetable.disableMediaPlayback) firetable.ui.hidePlayerControls();

    imagesOnOnce();
    firetable.showImages = readSetting(STORAGE.showImages, true);
    check("showImagesToggle", firetable.showImages);
    firetable.linkAsk = readSetting(STORAGE.linkAsk, true);
    check("linkAskToggle", firetable.linkAsk);
    firetable.showGifs = readSetting(STORAGE.showGifs, true);
    check("showGifsToggle", firetable.showGifs);
    firetable.chatImages.syncGifToggle();

    firetable.showAvatars = readSetting(STORAGE.showAvatars, true);
    check("showAvatarsToggle", firetable.showAvatars);
    if (!firetable.showAvatars) byId("actualChat").classList.add("avatarsOff");

    firetable.showSongAnnouncements = readSetting(STORAGE.showSongAnnouncements, true);
    check("showSongAnnouncementsToggle", firetable.showSongAnnouncements);

    // Share "is typing" (#33)
    firetable.shareTyping = readSetting(STORAGE.shareTyping, true);
    check("shareTypingToggle", firetable.shareTyping);

    // the chat sound (badoop)
    firetable.playBadoop = readSetting(STORAGE.badoop, true);
    check("badoopToggle", firetable.playBadoop);

    moveLegacyNotify();
    firetable.desktopNotifyMentions = readSetting(STORAGE.notifyMentions, false);
    check("desktopNotifyMentionsToggle", firetable.desktopNotifyMentions);

    restoreScreen();
    firetable.ui.applyDensity(localStorage[STORAGE.density]); // #142

    var savedAvatarStyle = localStorage[STORAGE.avatarStyle];
    if (savedAvatarStyle) {
      firetable.avatarStyle = savedAvatarStyle;
      setValue("avatarStylePicker", savedAvatarStyle);
    }
    firetable.ui.applySongAnnouncementVisibility();
  };

  /**
   * Light mode on or off (js/head.js keeps the choice on this device). The
   * Turntable theme and the email theme have their own look, so there it only says so.
   */
  firetable.ui.toggleLook = function () {
    var look = ftLook.toggle();
    var theme = firetable.tt && firetable.tt.isOn() ? "the Turntable theme" : firetable.ol && firetable.ol.isOn() ? "the email view" : "";
    if (theme) firetable.ui.toast((look === "light" ? "Light mode is on" : "Light mode is off") + ". You'll see it when you leave " + theme + ".");
    return look;
  };

  /**
   * Every light mode control shows the state: the header button (pressed, and
   * its tooltip; CSS shows its sun or moon), the account menu's switch and the
   * Settings picker.
   * @param {string} look - "light" | "dark": showing now
   * @param {string} pref - "dark" | "light" | "auto": the choice on this device
   */
  firetable.ui.showLook = function (look, pref) {
    var light = look === "light";
    var head = byId("nav-look");
    if (head) {
      head.setAttribute("aria-pressed", light ? "true" : "false"); // its sun or moon is CSS's (data-look)
      var tip = byId("tip-nav-look");
      if (tip) tip.textContent = light ? "Dark mode" : "Light mode";
    }
    var item = byId("nav-acctLook");
    if (item) {
      item.setAttribute("aria-checked", light ? "true" : "false");
      item.querySelector("i").textContent = light ? "light_mode" : "dark_mode";
    }
    setValue("lookPicker", pref);
  };

  /**
   * Compact / Cozy / Comfortable spacing for playlists, Recent and chat.
   * @param {string} density - "compact" | "cozy" | "comfortable"
   */
  firetable.ui.applyDensity = function (density) {
    if (["compact", "cozy", "comfortable"].indexOf(density) === -1) density = "cozy";
    document.body.classList.remove("density-compact", "density-cozy", "density-comfortable");
    document.body.classList.add("density-" + density);
    setValue("densityPicker", density);
    return density;
  };

  /** Show or hide the song announcements in chat, as the setting says. */
  firetable.ui.applySongAnnouncementVisibility = function () {
    var el = byId("actualChat");
    if (!el) return;
    el.classList.toggle("songAnnouncementsOff", firetable.showSongAnnouncements === false);
  };

  /** Raise or lower the video screen to match the user's screen setting. */
  firetable.ui.applyScreenSetting = function () {
    var val = firetable.screenControl;
    if (val === 'on' || (val === 'sync' && firetable.screenSyncPos)) {
      firetable.utilities.screenDown();
    } else {
      firetable.utilities.screenUp();
    }
  };

  /** The screen button: its icon, its name and its tooltip say the setting. */
  firetable.ui.updateScreenBtn = function (val) {
    var icons  = { on: 'tv', off: 'tv_off', sync: 'live_tv' };
    var titles = { on: 'Screen: always on', off: 'Screen: disabled', sync: 'Screen: synced' };
    var title = titles[val] || 'Screen: synced';
    var btn = byId('screenControl'), tip = byId('screenControlTip');
    if (tip) tip.textContent = title;
    if (!btn) return;
    btn.querySelectorAll('[class*="material-symbols-"]').forEach(function (i) { i.textContent = icons[val] || 'live_tv'; });
    btn.setAttribute('aria-label', title);
    btn.classList.toggle('on', (val === 'on') || (val === 'sync' && firetable.screenSyncPos));
  };

  /** An on/off setting kept on this device: saved, and put in `firetable[prop]`. */
  function keepToggle(id, key, prop, after) {
    onChange(id, function () {
      localStorage[key] = this.checked;
      firetable[prop] = this.checked;
      if (after) after.call(this);
    });
  }

  /** The chat and media switches in Settings. */
  function bindToggles() {
    keepToggle('badoopToggle', STORAGE.badoop, 'playBadoop');
    keepToggle('shareTypingToggle', STORAGE.shareTyping, 'shareTyping', function () {
      if (!this.checked) firetable.actions.setTyping(false);
    });
    onChange('showImagesToggle', function () { firetable.chatImages.setEnabled(this.checked); });
    onChange('showGifsToggle', function () { firetable.chatImages.setGifs(this.checked); });
    keepToggle('mediaDisableToggle', STORAGE.disableMedia, 'disableMediaPlayback', function () {
      if (this.checked) {
        if (firetable.scLoaded) firetable.scwidget.pause();
        if (firetable.ytLoaded) player.stopVideo();
        firetable.ui.hidePlayerControls();
      } else {
        firetable.ui.showPlayerControls();
        firetable.actions.reloadtrack();
      }
      firetable.media.refresh();
    });
    keepToggle('showAvatarsToggle', STORAGE.showAvatars, 'showAvatars', function () {
      byId("actualChat").classList.toggle("avatarsOff", !this.checked);
    });
    keepToggle('showSongAnnouncementsToggle', STORAGE.showSongAnnouncements, 'showSongAnnouncements', function () {
      var wasAtBottom = firetable.utilities.isChatPrettyMuchAtBottom(); // before the chat changes
      firetable.ui.applySongAnnouncementVisibility();
      if (this.checked && wasAtBottom) firetable.utilities.scrollToBottom();
    });
    keepToggle('desktopNotifyMentionsToggle', STORAGE.notifyMentions, 'desktopNotifyMentions', function () {
      if (this.checked && typeof Notification !== "undefined" && Notification.permission !== "granted") Notification.requestPermission();
    });
  }

  /** Previews over the room (player.js), your name on public pages (charts, new releases, the visitors' chat), and your rookie card on social media. */
  function bindPrivacy() {
    check('previewOverToggle', firetable.overlayPreview.on());
    onChange('previewOverToggle', function () {
      try { localStorage.setItem(firetable.overlayPreview.KEY, this.checked ? "1" : "0"); } catch (e) { /* private window */ }
      if (!this.checked) firetable.overlayPreview.stop();
    });
    onChange('publicNameToggle', function () {
      var on = this.checked;
      if (!ftapi.uid) return;
      ftapi.db().ref("users/" + ftapi.uid + "/publicName").set(on).then(function () {
        firetable.ui.toast(on ? "Your name shows on public pages" : "You show as nobody on public pages", "success");
      }, function () {
        firetable.ui.toast("Couldn't save that setting. Try again in a moment.", "error");
      });
    });
    // your rookie card on the room's social media (the hostbot shares it, tools/social posts it): off unless turned on
    onChange('shareRookieToggle', function () {
      var box = this, on = box.checked;
      if (!ftapi.uid) return;
      ftapi.db().ref("users/" + ftapi.uid + "/shareRookie").set(on).then(function () {
        firetable.ui.toast(on ? "Your rookie card can be posted on social media" : "Your rookie card won't be posted", "success");
      }, function () {
        box.checked = !on;
        firetable.ui.toast("Couldn't save that setting. Try again in a moment.", "error");
      });
    });
    ftapi.events.on("usersChanged", function () {
      var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
      if (me) check("publicNameToggle", me.publicName !== false);
      if (me) check("shareRookieToggle", me.shareRookie === true);
    });
  }

  /** The screen button (sync → on → off), light mode, and view density. */
  function bindLooks() {
    var screen = byId('screenControl');
    if (screen) {
      screen.addEventListener('click', function () {
        var val = { sync: 'on', on: 'off', off: 'sync' }[firetable.screenControl] || 'sync';
        localStorage[STORAGE.screenControl] = val;
        firetable.screenControl = val;
        firetable.media.forcedScreen = false;
        firetable.ui.updateScreenBtn(val);
        firetable.ui.applyScreenSetting();
      });
    }
    // Light mode (js/head.js): the header's sun and moon, the account menu (a checkbox there: the menu stays open), Settings
    ['nav-look', 'nav-acctLook'].forEach(function (id) {
      var b = byId(id);
      if (b) b.addEventListener('click', function () { firetable.ui.toggleLook(); });
    });
    onChange('lookPicker', function () { ftLook.set(this.value); });
    ftLook.onChange(firetable.ui.showLook);
    var density = byId('densityPicker');
    if (density) {
      density.addEventListener('change', function () {
        var wasAtBottom = firetable.utilities.isChatPrettyMuchAtBottom();
        localStorage[STORAGE.density] = firetable.ui.applyDensity(this.value);
        if (wasAtBottom) firetable.utilities.scrollToBottom();
      });
    }
  }

  /** Everyone's avatars in a style: a supermod's choice (Mod tools), else the room's default. */
  function applyRoomAvatars(settings) {
    var chosen = firetable.utilities.normalizeAvatarStyle(settings && settings.avatarStyle);
    setValue('mo-avatarStyle', chosen || '');
    var style = chosen || firetable.roomAvatarDefault || DEFAULT_AVATAR_STYLE;
    if (style === firetable.roomAvatarStyle) return;
    firetable.roomAvatarStyle = style;
    var base = firetable.utilities.baseAvatarStyle();
    firetable.avatarset = base.indexOf('robohash:') === 0 ? base.slice(9) : 'set1';
    document.documentElement.setAttribute('data-avatars', firetable.utilities.avatarKind());
    firetable.utilities.redrawAvatars();
    firetable.ui.promptBoulet();
  }

  /** A supermod's style for the room saved: say what everyone looks like now. */
  function roomAvatarsSaid(val, label) {
    var style = val || firetable.roomAvatarDefault || DEFAULT_AVATAR_STYLE;
    var what = style === 'bouletmaton' ? 'Bouletmatons on: everyone who built one shows it, everyone else is a robot'
      : 'Everyone is ' + (val ? label : AVATAR_STYLES.filter(function (x) { return x.value === style; })[0].label) + ' now; Bouletmatons are hidden';
    return (val ? what : 'Avatars are back to the room\'s default. ' + what) +
      (firetable.avatarForced ? ' (after this month: it\'s monster month)' : '');
  }

  /** The room's avatar style (Mod tools), and the Profile picker. */
  function bindAvatars() {
    var mine = byId('avatarStylePicker'), room = byId('mo-avatarStyle');
    // the choices are the Profile picker's (members no longer choose their own)
    if (mine && room) mine.querySelectorAll('option').forEach(function (o) { room.appendChild(o.cloneNode(true)); });
    ftapi.events.on('roomSettingsChanged', applyRoomAvatars);
    if (ftapi.roomSettings) applyRoomAvatars(ftapi.roomSettings);
    onChange('mo-avatarStyle', function () {
      var val = this.value || null, picked = this.options[this.selectedIndex], label = picked ? picked.text : '';
      ftapi.actions.setRoomSetting('avatarStyle', val).then(function (saved) {
        if (saved) firetable.ui.toast(roomAvatarsSaid(val, label), 'success');
        else applyRoomAvatars(ftapi.roomSettings);
      });
    });
    onChange('avatarStylePicker', function () {
      var val = this.value;
      firetable.avatarStyle = val;
      localStorage[STORAGE.avatarStyle] = val;
      ftapi.db().ref("users/" + ftapi.uid + "/avatarStyle").set(val).catch(ftapi.saveFailed("your avatar style"));
      document.querySelectorAll("#loggedInUser .ft-avatar").forEach(function (a) {
        a.style.backgroundImage = "url(" + firetable.utilities.avatarURL(ftapi.uid, firetable.uname, null, firetable.roomAvatarStyle || val) + ")";
      });
      if (firetable.ui.updateUsernamePreview) firetable.ui.updateUsernamePreview();
    });
  }

  /**
   * "Ask before opening links to other sites" (js/link-guard.js), and
   * forgetting the sites this device was told to always open (the button
   * shows once there are some: js/link-guard.js unhides it).
   */
  function bindLinkAsk() {
    keepToggle('linkAskToggle', STORAGE.linkAsk, 'linkAsk');
    var forget = byId('linkTrustForget');
    if (!forget) return;
    var list = localStorage[STORAGE.linkTrust];
    forget.hidden = !list || list === "[]";
    forget.addEventListener('click', function () {
      localStorage.removeItem(STORAGE.linkTrust);
      forget.hidden = true;
      firetable.ui.toast("Links to those sites will ask first again.", "notice");
    });
  }

  /** Bind Settings' controls (once, from setupMiscEvents). */
  firetable.ui.setupSettings = function () {
    bindToggles();
    bindLinkAsk();
    bindPrivacy();
    bindLooks();
    bindAvatars();
  };
})();
