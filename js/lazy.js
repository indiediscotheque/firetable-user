/**
 * lazy.js — load what most visits never use only when it's first needed.
 *
 * The album-art glitch (p5.js, ~265 KB) shows only during SoundCloud songs
 * with the screen down. Most visits never need it, so it's loaded on first
 * use, not with the page. (The fire needs no library: js/flame.js.) It's pinned to an exact version and checked with
 * Subresource Integrity; when upgrading it, update its integrity hash too (see
 * the README). SoundCloud's player script comes with the first SoundCloud song
 * (js/sc-player.js); SoundCloud publishes no versions of it to pin.
 *
 * The site's own scripts load the same way (ftLazy.own): the Turntable theme
 * (js/ttskin.js), an easter egg, comes the first time someone goes in. Until
 * then firetable.tt is the stand-in at the end of this file. So do going to
 * an @mention (js/mention-jump.js) and the bus menu (js/bus-menu.js).
 */

var ftLazy = (function () {
  var LIBS = {
    p5: {
      src: "https://cdnjs.cloudflare.com/ajax/libs/p5.js/0.5.7/p5.min.js",
      integrity: "sha384-Nc6Wpwz02/84Nk70wNI+ylNG2C8ynXTyEv7mPrL017fNCyPIP/hiEI1FVXGPuxvQ"
    },
    soundcloud: { src: "https://w.soundcloud.com/player/api.js" }
  };
  var loading = {};

  /**
   * Add a script to the page (once per key); resolves when it has run.
   * A script that threw as it ran (something it builds on isn't there, a
   * syntax this browser doesn't know) still counts as loaded to the browser,
   * with nothing of what it was to define: here that's a script that didn't
   * load, so whoever asked hears of it instead of calling what isn't there.
   * It isn't tried again (it would throw again); one the network lost is.
   */
  function script(key, src, integrity) {
    if (loading[key]) return loading[key];
    loading[key] = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      if (integrity) {
        s.integrity = integrity;
        s.crossOrigin = "anonymous";
      }
      var threw = false;
      var watch = function (e) { if (e.filename && e.filename.split(/[?#]/)[0] === s.src.split(/[?#]/)[0]) threw = true; };
      window.addEventListener("error", watch);
      s.onload = function () {
        window.removeEventListener("error", watch);
        if (threw) reject(new Error(src + " didn't run"));
        else resolve();
      };
      s.onerror = function () {
        window.removeEventListener("error", watch);
        delete loading[key]; // try again next time
        s.remove();
        reject(new Error("couldn't load " + src));
      };
      document.head.appendChild(s);
    });
    return loading[key];
  }

  /** Load one library (once); resolves when it has run. */
  function one(name) {
    return script(name, LIBS[name].src, LIBS[name].integrity);
  }

  /**
   * Load libraries in order (each runs before the next starts).
   * @param {Array<string>} names - keys of LIBS
   * @returns {Promise}
   */
  function load(names) {
    return names.reduce(function (p, name) {
      return p.then(function () { return one(name); });
    }, Promise.resolve());
  }

  /**
   * Load one of this site's own scripts (once), from the address in the
   * page's <meta name="..."> (index.html), so the deploy versions it like
   * every other link.
   * @param {string} meta - the meta's name, e.g. "tt-js"
   * @param {string} fallback - the script's path, without a meta
   * @returns {Promise}
   */
  function own(meta, fallback) {
    var m = document.querySelector('meta[name="' + meta + '"]');
    return script("own:" + meta, (m && m.content) || fallback);
  }

  /**
   * The Konami code, heard anywhere on the page, the chat box included.
   * Done in a text box, its last two keys ("b", "a") don't stay there as text.
   * @param {Function} done - called when the code is entered
   * @returns {Function} the keydown listener
   */
  function konami(done) {
    var CODE = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
    var at = 0;
    return function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) { at = 0; return; }
      var k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
      at = k === CODE[at] ? at + 1 : (k === CODE[0] ? 1 : 0);
      if (at < CODE.length) return;
      at = 0;
      e.preventDefault(); // the "a" isn't typed anywhere, even where going in or out moves the focus
      unType(e.target);
      done();
    };
  }

  /** The code ended in a text box: take back the "b" typed there. */
  function unType(t) {
    if (!t || !/^(INPUT|TEXTAREA)$/.test(t.tagName) || typeof t.selectionStart !== "number") return;
    var end = t.selectionStart;
    if (end !== t.selectionEnd || end < 1 || t.value.charAt(end - 1).toLowerCase() !== "b") return;
    t.value = t.value.slice(0, end - 1) + t.value.slice(end);
    t.setSelectionRange(end - 1, end - 1);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** An iPhone, iPod or iPad (an iPad says it's a Mac, but a Mac has no touch screen). */
  function ios() {
    var ua = navigator.userAgent || "";
    return /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && navigator.maxTouchPoints > 1);
  }

  return { load: load, own: own, konami: konami, ios: ios, LIBS: LIBS };
})();

/*
 * The Turntable theme's stand-in: the same calls as js/ttskin.js, and the
 * same ways in (/turntable in chat, the Konami code, the :id: logo clicked
 * three times, in Live). Going in loads the theme, starts it and goes in;
 * on a device where it was left on, it loads with the page. Until then
 * nothing is on, so the rest has nothing to do.
 */
firetable.tt = (function () {
  "use strict";
  var clicks = [], started = null;
  var noop = function () {};
  var stub;

  function inLive() { return !document.body.classList.contains("ft-discover"); }

  /** The real theme, loaded and started (once). */
  function real() {
    if (!started) {
      // what the theme needs first: the laptops' format, who wears what, the cat, the avatar picker, the floor, the sticker builder, the stage, the speech bubbles
      started = Promise.all([ftLazy.own("tt-laptop-js", "js/ttlaptop.js"), ftLazy.own("tt-avatars-js", "js/ttavatars.js"),
        ftLazy.own("tt-cat-js", "js/ttcat.js"), ftLazy.own("tt-picker-js", "js/ttpicker.js"), ftLazy.own("tt-floor-js", "js/ttfloor.js"),
        ftLazy.own("tt-stickers-js", "js/ttstickers.js"), ftLazy.own("tt-stage-js", "js/ttstage.js"), ftLazy.own("tt-say-js", "js/ttsay.js")]).then(function () {
        return ftLazy.own("tt-js", "js/ttskin.js");
      }).then(function () {
        if (firetable.tt === stub) throw new Error("js/ttskin.js didn't set up the theme");
        firetable.tt.init();
      });
      started.catch(function (err) {
        started = null; // try again next time
        console.error("[firetable] the Turntable theme:", err);
        if (firetable.ui && firetable.ui.toast) firetable.ui.toast("The Turntable theme didn't load. Try again in a moment.", "error");
      });
    }
    return started;
  }

  /** A call that needs the real theme: made once it's here. */
  function later(name) {
    return function () {
      var args = arguments;
      real().then(function () { firetable.tt[name].apply(firetable.tt, args); }, noop);
    };
  }

  stub = {
    init: function () {
      if (ftPopout) return; // a popped-out chat has no stage to theme
      var on = null;
      try { on = localStorage.getItem(STORAGE.ttSkin); } catch (e) { /* storage blocked */ }
      if (on === "1") { real(); return; }
      var heard = ftLazy.konami(function () { if (inLive()) stub.toggle(); });
      document.addEventListener("keydown", function (e) {
        if (!started) heard(e); // once it's loaded, the theme listens for itself
      });
      var logo = document.getElementById("roomlogo");
      if (logo) logo.addEventListener("click", function () {
        if (started || !inLive()) return;
        var now = Date.now();
        clicks = clicks.filter(function (t) { return now - t < 900; }).concat(now);
        if (clicks.length >= 3) { clicks = []; stub.toggle(); }
      });
    },
    enter: later("enter"),
    toggle: later("toggle"),
    leave: function () { if (started) later("leave").apply(null, arguments); },
    fires: noop,
    stage: noop,
    openPicker: noop,
    openLaptop: noop,
    isOn: function () { return false; }
  };
  return stub;
})();

/*
 * The email theme's stand-in (js/olskin.js: Live drawn as a mail program, for
 * listening at work): /email (or /outlook) in chat, or Email view in the
 * account menu, loads it and goes in; on a device where it was left on, it
 * loads with the page.
 */
firetable.ol = (function () {
  "use strict";
  var started = null, stub;

  /** The real theme, loaded and started (once). */
  function real() {
    if (!started) {
      started = Promise.all([ftLazy.own("ol-chrome-js", "js/ol-chrome.js"), ftLazy.own("ol-mail-js", "js/ol-mail.js")]).then(function () {
        return ftLazy.own("ol-js", "js/olskin.js");
      }).then(function () {
        if (firetable.ol === stub) throw new Error("js/olskin.js didn't set up the theme");
        firetable.ol.init();
      });
      started.catch(function (err) {
        started = null; // try again next time
        console.error("[firetable] the email theme:", err);
        if (firetable.ui && firetable.ui.toast) firetable.ui.toast("The email view didn't load. Try again in a moment.", "error");
      });
    }
    return started;
  }

  stub = {
    init: function () {
      if (ftPopout) return; // a popped-out chat is only the chat
      var on = null;
      try { on = localStorage.getItem(STORAGE.olSkin); } catch (e) { /* storage blocked */ }
      if (on === "1") real();
    },
    toggle: function () { real().then(function () { firetable.ol.toggle(); }, function () {}); },
    leave: function () {},
    isOn: function () { return false; }
  };
  // the account menu's Email view: the same switch as /email
  document.addEventListener("click", function (e) {
    if (!e.target.closest || !e.target.closest("#nav-emailView")) return;
    var menu = document.getElementById("nav-accountMenu");
    if (menu && menu.matches(":popover-open")) menu.hidePopover();
    firetable.ol.toggle();
  });
  return stub;
})();

/*
 * Going to an @mention in the room's chat (js/mention-jump.js, loaded the
 * first time a mention is tapped). A tapped notification that opens the app
 * comes with #mentions/<message id>: that's Live (#live) from the start, so
 * the page opens there, and the message is shown once you're signed in and
 * the chat has loaded (firetable.mentionJump.resume, from js/chat.js). A row
 * in the @ inbox (or its Show button) goes there too.
 */
firetable.mentionJump = (function () {
  "use strict";
  var pending = null;
  var tapped = /^#mentions(?:\/([\w-]{1,64}))?$/.exec(location.hash);
  if (tapped) {
    pending = tapped[1] || "";
    try { history.replaceState(history.state, "", location.pathname + location.search + "#live"); } catch (e) { /* stays as it is */ }
  }
  var stub = {
    /** Go to a mention (its chat message's id) in Live's chat. */
    show: function (id) {
      return ftLazy.own("mention-js", "js/mention-jump.js").then(function () {
        if (firetable.mentionJump === stub) throw new Error("js/mention-jump.js didn't load");
        return firetable.mentionJump.show(id);
      }).catch(function (err) {
        console.error("[firetable] going to the mention:", err);
      });
    },
    /** Signed in, the chat loaded: show the mention a notification opened the app for. */
    resume: function () {
      if (pending === null || !ftapi.uid || !firetable._chatBooted) return;
      var id = pending;
      pending = null;
      firetable.mentionJump.show(id);
    }
  };
  // the inbox's rows: Show, or the row itself (not its other buttons or links)
  document.addEventListener("click", function (e) {
    var row = e.target.closest && e.target.closest("#inboxList .inboxItem[data-id]");
    if (row && (e.target.closest(".inboxGo") || !e.target.closest("button, a"))) firetable.mentionJump.show(row.getAttribute("data-id"));
  });
  return stub;
})();

/*
 * The bus menu (js/bus-menu.js, loaded the first time a bus button is
 * tapped): when to step down, after a song or more or in a while. If it
 * can't load, the button does what it always did: the bus after the next
 * song, or off it.
 */
firetable.busMenu = (function () {
  "use strict";
  var stub = {
    /**
     * @param {Element} anchor - the bus button
     * @param {string} [uid] - whose bus (yours when left out)
     * @param {string} [name] - their name, a mod's for someone else
     */
    open: function (anchor, uid, name) {
      return ftLazy.own("bus-js", "js/bus-menu.js").then(function () {
        if (firetable.busMenu === stub) throw new Error("js/bus-menu.js didn't load");
        return firetable.busMenu.open(anchor, uid, name);
      }).catch(function (err) {
        console.error("[firetable] the bus menu:", err);
        var self = !uid || uid === ftapi.uid;
        var on = !!(firetable.people && firetable.people.bus(firetable.ui.djStatus(uid || ftapi.uid).entry));
        firetable.actions.toggleBus(!on, self ? "" : name);
      });
    }
  };
  return stub;
})();

/*
 * Songs the room played lately, marked in your playlist (js/recent-plays.js,
 * loaded once you're signed in: only members have playlists). Until then
 * nothing is marked.
 */
firetable.recentPlays = (function () {
  "use strict";
  var stub = {
    /** Load it, then follow what the room played lately. */
    watch: function () {
      return ftLazy.own("recent-js", "js/recent-plays.js").then(function () {
        if (firetable.recentPlays === stub) throw new Error("js/recent-plays.js didn't load");
        return firetable.recentPlays.watch();
      }).catch(function (err) {
        console.error("[firetable] songs played lately:", err);
      });
    }
  };
  if (window.ftapi && ftapi.events) ftapi.events.on("loggedIn", function () { firetable.recentPlays.watch(); });
  return stub;
})();

/*
 * The left column folded into a toolbar, on wide screens (js/rail.js, and
 * css/rail.css, loaded the first time it's folded; where it was left folded,
 * or where it starts folded (a smaller computer screen, once the device has
 * signed in), js/head.js put both on before the first paint and the script
 * loads with the page). Its ways in stay here, so they work before it's
 * loaded and go to the real thing once it is: the button at the column's
 * bottom, the [ key and Settings' switch; and so does the window narrowing
 * into that range with no choice kept, which folds it (not a choice).
 */
firetable.rail = (function () {
  "use strict";
  var root = document.documentElement;
  var loading = null;
  var stub;

  /** The real thing, loaded (once). */
  function real() {
    if (!loading) {
      loading = ftLazy.own("rail-js", "js/rail.js").then(function () {
        if (firetable.rail === stub) throw new Error("js/rail.js didn't set up the toolbar");
      });
      loading.catch(function (err) {
        loading = null; // try again next time
        console.error("[firetable] the toolbar:", err);
        if (firetable.ui && firetable.ui.toast) firetable.ui.toast("The toolbar didn't load. Try again in a moment.", "error");
      });
    }
    return loading;
  }

  stub = {
    isOn: function () { return root.classList.contains("rail"); },
    toggle: function () { return real().then(function () { return firetable.rail.toggle(); }, function () {}); },
    set: function (on, quiet) { return real().then(function () { return firetable.rail.set(on, quiet); }, function () {}); }
  };

  /** [ : not while typing, with Ctrl, Cmd or Alt held, over a dialog, or where there's no column to fold. */
  function railKey(e) {
    if (e.key !== "[" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return false;
    var t = e.target;
    if (/^(input|textarea|select)$/i.test(t.tagName || "") || t.isContentEditable) return false;
    if (document.querySelector("dialog[open]") || document.body.classList.contains("tt-skin") || document.body.classList.contains("ol-skin")) return false;
    return !!(window.matchMedia && window.matchMedia("(min-width: 1024px)").matches);
  }
  document.addEventListener("keydown", function (e) {
    if (!railKey(e)) return;
    e.preventDefault();
    firetable.rail.toggle();
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("#nav-railBtn")) firetable.rail.toggle();
  });
  var box = document.getElementById("railToggle");
  if (box) {
    box.checked = stub.isOn();
    box.addEventListener("change", function () { firetable.rail.set(box.checked); });
  }
  if (stub.isOn()) real();
  // into a smaller computer screen's range (the same in js/head.js), with no choice kept, once the
  // device has signed in: folded, quietly (still so once it's loaded: the window may have moved on)
  var small = window.matchMedia && window.matchMedia("(min-width: 1024px) and (max-width: 1369px) and (hover: hover)");
  var byDefault = function () {
    var v = null, known = null;
    try { v = localStorage.getItem(STORAGE.rail); known = localStorage.getItem("ft-has-account"); } catch (e) { /* storage blocked */ }
    return small.matches && v === null && !!known;
  };
  if (small && small.addEventListener) small.addEventListener("change", function () {
    if (firetable.rail !== stub || !byDefault()) return;
    real().then(function () { if (byDefault()) firetable.rail.set(true, true); }, function () {});
  });
  return stub;
})();

/*
 * The card case and a card's larger view (js/card-case.js), loaded the first
 * time either opens: the Cards view, a card shared in chat, a DJ page's
 * featured cards. Until then these stand in, and load it first.
 */
firetable.actions = firetable.actions || {};
["cardCase", "viewLargerCard"].forEach(function (name) {
  var stub = firetable.actions[name] = function () {
    var args = arguments;
    return ftLazy.own("cardcase-js", "js/card-case.js").then(function () {
      if (firetable.actions[name] !== stub) firetable.actions[name].apply(null, args);
    }, function () {
      firetable.ui.toast("Couldn't load your cards. Check your connection and try again.", "error");
    });
  };
});

/*
 * The mods' tools (js/mod-tools.js): the stage's mod menu and flagging,
 * with the room's moderation (js/mod-actions.js, js/mod-kit.js,
 * js/mod-safety.js), loaded once you turn out to be a mod (modCheck, room.js). A flag pressed
 * before they're here loads them first.
 */
firetable.ui = firetable.ui || {};
firetable.ui.loadModTools = function () {
  return Promise.all([
    ftLazy.own("modtools-js", "js/mod-tools.js"), ftLazy.own("modactions-js", "js/mod-actions.js"),
    ftLazy.own("modkit-js", "js/mod-kit.js"), ftLazy.own("modsafety-js", "js/mod-safety.js")
  ]).then(function () {
    if (firetable.modTools.ready) return;
    firetable.modTools.ready = true;
    firetable.modTools.init();
    firetable.modKit.init(); // the room's moderation: chat commands, the card's menu, Room safety
  });
};
// The mods' actions (js/mod-actions.js, each with its mod log line) come with
// the mod tools: until they're here, each loads them first
["banUser", "unbanUser", "modUser", "unmodUser", "deleteChat", "setRoomSetting", "mute", "unmute", "setResident", "setFilterWords"].forEach(function (name) {
  var stub = ftapi.actions[name] = function () {
    var args = arguments;
    return firetable.ui.loadModTools().then(function () {
      return ftapi.actions[name] !== stub && ftapi.actions[name].apply(ftapi.actions, args);
    }, function () {
      firetable.ui.toast("Couldn't load the mod tools. Check your connection and try again.", "error");
      return false;
    });
  };
});
(function () {
  var stub = firetable.ui.openFlagMenu = function (btn, target) {
    return firetable.ui.loadModTools().then(function () {
      if (firetable.ui.openFlagMenu !== stub) firetable.ui.openFlagMenu(btn, target);
    }, function () {
      firetable.ui.toast("Couldn't load the mod tools. Check your connection and try again.", "error");
    });
  };
})();

/*
 * Your account's menu and dialog (js/account.js): Profile, Account and
 * sign-in, Settings and Mod. Loaded once you're signed in (a visitor has no
 * account to show); opening the dialog before it's here loads it first.
 */
firetable.ui.loadAccount = function () {
  return ftLazy.own("account-js", "js/account.js");
};
(function () {
  var stub = firetable.ui.openAccount = function (tab) {
    return firetable.ui.loadAccount().then(function () {
      if (firetable.ui.openAccount !== stub) firetable.ui.openAccount(tab);
    }, function () {
      firetable.ui.toast("Couldn't load your account. Check your connection and try again.", "error");
    });
  };
  // the avatar's menu pressed in the moment before it's here: it opens once it is
  var menu = document.getElementById("nav-accountMenu");
  if (menu) {
    menu.addEventListener("beforetoggle", function (e) {
      if (e.newState !== "open" || firetable.ui.openAccount !== stub || !window.ftapi || !ftapi.uid) return;
      e.preventDefault();
      firetable.ui.loadAccount().then(function () { if (ftapi.uid) menu.showPopover(); }, function () {});
    });
  }
  if (window.ftapi && ftapi.events) {
    ftapi.events.on("loggedIn", function () {
      firetable.ui.loadAccount().catch(function (err) { console.error("[firetable] your account:", err); });
    });
  }
})();

/*
 * A person's card (js/user-tip.js), the first time a face is pressed (in the
 * people list, the waitlist, on the decks or the Turntable theme's floor).
 * Until then firetable.userTip is this stand-in: there's no card open to keep
 * up to date.
 */
firetable.ui.loadUserTip = function () {
  return ftLazy.own("usertip-js", "js/user-tip.js").then(function () { firetable.userTip.bind(); });
};
firetable.userTip = (function () {
  var stub = {
    open: function (anchorEl, userid) {
      return firetable.ui.loadUserTip().then(function () {
        if (firetable.userTip !== stub) firetable.userTip.open(anchorEl, userid);
      }, function () {
        firetable.ui.toast("Couldn't load their card. Check your connection and try again.", "error");
      });
    },
    refresh: function () {},
    bind: function () {}
  };
  return stub;
})();

/*
 * The chat in its own window (js/popout.js; css/popout.css comes with it).
 * In the room, "Pop out chat" at the top of the chat column (#ch-head), on a
 * computer's screen, loads it the first time it's pressed. In that window (?popout=chat: js/head.js's
 * ftPopout) it loads with the page.
 */
firetable.popout = (function () {
  "use strict";
  var btn = document.getElementById("popoutChat");
  var head = document.getElementById("ch-head");
  var stub = {
    open: function () {
      return ftLazy.own("popout-js", "js/popout.js").then(function () {
        if (firetable.popout === stub) throw new Error("js/popout.js didn't load");
        firetable.popout.open();
      }).catch(function (err) {
        console.error("[firetable] pop out chat:", err);
        firetable.ui.toast("The chat's window didn't open. Check your connection and try again.", "error");
      });
    }
  };
  if (ftPopout) {
    ftLazy.own("popout-js", "js/popout.js").then(function () { firetable.popout.start(); }, function (err) {
      console.error("[firetable] the chat's window:", err);
    });
    return stub;
  }
  if (!btn || !head || !window.matchMedia) return stub;
  var wide = matchMedia("(min-width: 1024px) and (hover: hover)");
  function fit() { head.hidden = !wide.matches; }
  fit();
  if (wide.addEventListener) wide.addEventListener("change", fit);
  btn.addEventListener("click", function () { firetable.popout.open(); });
  return stub;
})();

/*
 * Snooze this song (js/snooze.js), the first time its button (beside the
 * volume) or Z is pressed; once it's here it answers its button itself.
 */
(function () {
  var btn = document.getElementById("snoozeBtn");
  if (!btn) return;
  btn.addEventListener("click", function first() {
    btn.removeEventListener("click", first);
    ftLazy.own("snooze-js", "js/snooze.js").then(function () { firetable.snooze.toggle(); }, function () {
      btn.addEventListener("click", first);
      firetable.ui.toast("Couldn't load Snooze. Check your connection and try again.", "error");
    });
  });
})();

/*
 * A new member's first steps, over the chat (js/first-steps.js): an account
 * signing in for the first time (made today, with no "joined" yet), then on this
 * device until they're done or put away.
 */
ftapi.events.on("loggedIn", function (me) {
  if (ftPopout) return; // the chat in a window of its own: they're on the page
  var left = null, made = Date.parse(firebase.app("firetable").auth().currentUser.metadata.creationTime);
  var isNew = !(me.user && me.user.joined) && Date.now() - made < 86400000;
  try { left = JSON.parse(localStorage.getItem("firetableFirstSteps")); } catch (e) { /* storage blocked */ }
  if (!isNew && !(left && left.uid === me.uid)) return;
  // a new account, counted once (js/analytics.js: how it was made, never whose)
  if (isNew && !(left && left.uid === me.uid) && window.ftAnalytics) window.ftAnalytics.event("sign_up", { method: ftapi.actions.accountInfo().providers[0] || "" });
  ftLazy.own("firststeps-js", "js/first-steps.js").then(function () { if (ftapi.uid === me.uid) firetable.firstSteps.start(me.uid); }, function () { /* offline: the room works without them */ });
});

/*
 * Radio (js/radio.js): the room from its radio stream instead of YouTube's
 * and SoundCloud's players, for members only: its button (beside cast; R)
 * shows once someone signs in, and goes again when they sign out. A member
 * who left it on has it on from the start (so the room's first song never
 * starts in a player), and it loads and plays once they're signed in; a
 * visitor (or a member signed out) gets the players back, and the radio
 * stays saved on for their next sign-in. Once loaded, a press reaches it at
 * once, so the browser counts the press as what starts the sound.
 */
(function () {
  var btn = document.getElementById("radioBtn");
  var load = function () { return ftLazy.own("radio-js", "js/radio.js"); };
  var saved = function () { try { return !ftPopout && localStorage.getItem(STORAGE.radio) === "1"; } catch (e) { return false; } };
  firetable.radioOn = saved();
  /** Signed in (true) or out: the button, and the radio as it was left (or the players). */
  function member(on) {
    if (btn) btn.hidden = btn.disabled = !on;
    if (firetable.radio) return firetable.radio.member(on);
    if (!on && firetable.radioOn) {
      firetable.radioOn = false;
      firetable.utilities.resumeCurrentSong();
    } else if (on && saved()) load().then(function () { firetable.radio.member(true); }, function () { member(false); });
  }
  ftapi.events.on("loggedIn", function () { member(true); });
  ftapi.events.on("loggedOut", function () { member(false); });
  if (btn) btn.addEventListener("click", function () {
    if (firetable.radio) return firetable.radio.toggle();
    load().then(function () { firetable.radio.toggle(); }, function () {
      firetable.ui.toast("Couldn't load the radio. Check your connection and try again.", "error");
    });
  });
})();

/*
 * Sharing a playlist (js/playlist-share.js), the first time Share is chosen
 * in the playlist's ⋮ or All playlists' row ⋮. A shared playlist's link,
 * <site>/?list=<uid>.<listId>, opens its page in Discover
 * (#discover/list/…, js/discover-list.js).
 */
firetable.actions = firetable.actions || {};
(function () {
  var stub = firetable.actions.shareList = function (id, name) {
    return ftLazy.own("share-js", "js/playlist-share.js").then(function () {
      if (firetable.actions.shareList !== stub) firetable.actions.shareList(id, name);
    }, function () {
      firetable.ui.toast("Couldn't load Share. Check your connection and try again.", "error");
    });
  };
  var q = /[?&]list=([A-Za-z0-9_-]{1,128}\.[A-Za-z0-9_-]{1,40})(?:&|$)/.exec(location.search);
  if (!q) return;
  var rest = location.search.replace(/([?&])list=[^&]*&?/, "$1").replace(/[?&]$/, "");
  try { history.replaceState(history.state, "", location.pathname + rest + "#discover/list/" + q[1]); } catch (e) { /* stays as it is */ }
})();

/*
 * "Open this link?" (js/link-guard.js; css/link-guard.css comes with it): a
 * link in the chat to a site that isn't a well-known one asks first, and
 * Google Safe Browsing is asked about it. It loads once the page has settled,
 * so whether a link asks is known on the click itself. A link clicked before
 * then waits for it and always asks. Settings → Chat turns it off
 * (firetable.linkAsk, js/settings.js).
 */
firetable.linkGuard = (function () {
  "use strict";
  var load = function () { return ftLazy.own("linkguard-js", "js/link-guard.js"); };
  var stub = {
    asks: function () { return true; },
    ask: function (href) {
      return load().then(function () {
        if (firetable.linkGuard === stub) throw new Error("js/link-guard.js didn't load");
        firetable.linkGuard.ask(href);
      }).catch(function (err) {
        console.error("[firetable] Open this link?:", err);
        firetable.ui.toast("Couldn't check that link. Check your connection and try again.", "error");
      });
    }
  };
  /** A click (or middle click) on a link people posted: ask first, where it should. */
  function guard(e) {
    if (e.defaultPrevented || e.button > 1 || (e.type === "auxclick" && e.button !== 1)) return;
    var a = e.target.closest && e.target.closest("a.userLink, a.inlineImgLink");
    if (!a || firetable.linkAsk === false || !firetable.linkGuard.asks(a.href)) return;
    e.preventDefault();
    firetable.linkGuard.ask(a.href);
  }
  document.addEventListener("click", guard);
  document.addEventListener("auxclick", guard);
  function soon() { setTimeout(function () { load().catch(function () { /* the first click tries again */ }); }, 2000); }
  if (document.readyState === "complete") soon();
  else window.addEventListener("load", soon);
  return stub;
})();
