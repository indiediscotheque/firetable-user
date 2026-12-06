/**
 * olskin.js — the email theme: Live, drawn as a mail program.
 *
 * For listening at work. /email in chat turns the room into an inbox: no
 * stage, no video, no covers, no avatars, nothing that moves. A glance over
 * the shoulder sees mail. It's the same room underneath, and every control is
 * the room's own, moved nowhere and renamed by css/olskin.css:
 * - the reading pane is the song: its subject is "Artist - Title", it's from
 *   the DJ, to the other DJs (the waitlist is Cc), with the song as an
 *   attachment that shows its time. The thread under it is the chat, and the
 *   reply box is the chat box;
 * - the folders are Live's views: Inbox is Recent, Drafts your playlists,
 *   Notes your cards, and the room's group (or People, down the left) who's
 *   here, the decks and the waitlist;
 * - the ribbon is the player bar: Archive is Grab (Move to picks the
 *   playlist), Flag is Fire, Delete skips your own track, Forward opens the
 *   song, Snooze is Snooze, Work offline stops the room's sound, Report is
 *   the mods' tools, Print plays on a speaker or TV. View has the volume
 *   (Zoom), mute (Read aloud), the screen, density and full screen. New mail
 *   finds tracks to add;
 * - Search filters the folder you're in; Enter finds tracks;
 * - the bell is your mentions, and your account is where it always is.
 * Each button's real name is its tooltip. It's light, as the program starts;
 * Dark mode, in View, draws it as the program's dark theme (kept on the device).
 *
 * The video keeps playing out of sight (nothing here pauses or reloads it);
 * Immersive reader, in View, shows it and the cover in the message. The tab's
 * title and icon are a mailbox's while it's on.
 *
 * Ways in: /email or /outlook in chat, or Email view in the account menu.
 * Ways out: any of those again, or the New Outlook switch at the top right. It's
 * kept on this device, is Live's alone (Discover is itself, and the theme is
 * back with Live), and only shows for someone signed in: a visitor sees the
 * site, and the way to log in, as they are.
 *
 * Not in the page's scripts: js/lazy.js loads it (after js/ol-chrome.js, its
 * markup, and js/ol-mail.js, what it shows of the room) the first time
 * someone goes in, and calls init().
 */
firetable.ol = (function () {
  "use strict";

  var CHROME = firetable.olChrome, MAIL = firetable.olMail;
  // a folder, and the view of Live's it is (js/nav-state.js); People is the theme's own
  var VIEWS = { inbox: "history", drafts: "playlists", notes: "cards" };
  var NAMES = { inbox: ["Inbox", "Recent"], drafts: ["Drafts", "Your playlists"], notes: ["Notes", "Your cards"], people: ["People", "People here"] };
  var DENSITIES = ["compact", "cozy", "comfortable"];

  var S = {
    pref: false,      // on, on this device
    css: null,        // its stylesheets, loading or loaded
    active: false,    // drawn now (on, in Live, signed in)
    built: false,
    list: "inbox",    // the folder showing
    tab: "home",      // the ribbon's tab
    title: null,      // the page's own title and icon, to put back
    icon: null,
    box: null,        // the chat box's own placeholder
    dark: false,      // its own Dark mode (View), kept on this device
    asked: null,      // the view a folder asked Live for (it changes after a fade)
    searched: {},     // the room's filters Search has typed in, to clear when the folder changes
    watchers: [], timer: 0
  };

  var $id = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  };
  var linked = function (name, path) {
    var meta = document.querySelector('meta[name="' + name + '"]');
    return (meta && meta.content) || path;
  };
  var press = function (id) { var el = $id(id); if (el && !el.disabled) el.click(); };

  // ─── Its stylesheets ──────────────────────────────────────────────────────

  /** Added to the page the first time someone goes in, so nobody else downloads them. */
  function styles() {
    if (S.css) return S.css;
    var one = function (meta, path) {
      return new Promise(function (resolve, reject) {
        var link = document.createElement("link");
        link.rel = "stylesheet";
        link.className = "ol-css";
        link.href = linked(meta, path);
        link.addEventListener("load", resolve);
        link.addEventListener("error", function () { link.remove(); reject(new Error("couldn't load " + path)); });
        document.head.appendChild(link);
      });
    };
    S.css = Promise.all([one("ol-icons-css", "css/olskin-icons.css"), one("ol-css", "css/olskin.css")]);
    S.css.catch(function () {
      S.css = null; // try again next time
      document.querySelectorAll("link.ol-css").forEach(function (l) { l.remove(); });
    });
    return S.css;
  }

  // ─── Building it ──────────────────────────────────────────────────────────

  function add(parent, tag, id, html, before) {
    var el = document.createElement(tag);
    el.id = id;
    el.innerHTML = html;
    parent.insertBefore(el, before || null);
    return el;
  }

  function build() {
    if (S.built) return;
    S.built = true;
    var grid = $id("mainGrid"), bar = $id("topbar"), logo = $id("roomlogo"), stage = $id("stage");
    logo.insertAdjacentHTML("beforebegin", CHROME.waffle());
    logo.insertAdjacentHTML("afterend", CHROME.search());
    bar.insertAdjacentHTML("beforeend", CHROME.exit());
    add(grid, "nav", "ol-rail", CHROME.rail()).setAttribute("aria-label", "Mail or People");
    add(grid, "div", "ol-tabs", CHROME.tabs());
    add(grid, "nav", "ol-folders", CHROME.folders(MAIL.room())).setAttribute("aria-label", "Folders");
    add(grid, "div", "ol-listhead", CHROME.listHead());
    // the message's header goes over the stage's own words (a section: the stage's rules place every div in it)
    add(stage, "section", "ol-read", CHROME.message(), stage.firstChild).setAttribute("aria-label", "The song");
    bind();
  }

  /** The ribbon's own buttons: the player bar is built again when someone signs in or out, without them. */
  function ribbon() {
    var bar = $id("dMini");
    if (bar && !$id("ol-ribbon")) {
      bar.insertAdjacentHTML("beforeend", CHROME.ribbon());
      pressed("ol-dark", S.dark);
      pressed("ol-media", document.body.classList.contains("ol-media"));
    }
    MAIL.ribbon();
  }

  function pressed(id, on) { var b = $id(id); if (b) b.setAttribute("aria-pressed", on ? "true" : "false"); }

  // ─── Folders, tabs and panes ──────────────────────────────────────────────

  function setList(name, quiet) {
    if (!NAMES[name]) name = "inbox";
    S.list = name;
    document.body.setAttribute("data-ol-list", name);
    clearSearch();
    if (VIEWS[name] && !quiet && firetable.nav.view !== VIEWS[name]) ask(VIEWS[name]);
    document.querySelectorAll("#ol-folders [data-ol-list]").forEach(function (b) {
      if (b.getAttribute("data-ol-list") === name) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    document.querySelectorAll("#ol-rail [data-ol-app]").forEach(function (b) {
      if ((b.getAttribute("data-ol-app") === "people") === (name === "people")) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    var title = $id("ol-listName"), real = $id("ol-listReal");
    if (title) title.textContent = NAMES[name][0];
    if (real) real.textContent = NAMES[name][1];
    setPane("list");
    setDrawer(false);
  }

  /** Ask Live for a folder's view. It changes after a short fade, and two asked for at once can land in either order. */
  function ask(view) {
    S.asked = view;
    firetable.nav.setView(view);
    setTimeout(function () {
      if (S.asked !== view) return;
      S.asked = null;
      if (S.active && VIEWS[S.list] && firetable.nav.view !== VIEWS[S.list]) ask(VIEWS[S.list]);
    }, 600);
  }

  /** Live changed its own view (a link to Recent, Open in Playlists): the folder follows. */
  function followView() {
    var view = firetable.nav.view;
    if (S.asked) {
      if (view !== S.asked) return; // a folder's own change, still on its way
      S.asked = null;
      if (S.list === "people") return; // arriving after People was picked: no reason to leave People
    }
    if (S.list !== "people" && VIEWS[S.list] === view) return;
    Object.keys(VIEWS).forEach(function (name) { if (VIEWS[name] === view) setList(name, true); });
  }

  function setTab(name) {
    S.tab = name === "view" ? "view" : "home";
    document.body.setAttribute("data-ol-tab", S.tab);
    ["home", "view"].forEach(function (t) {
      var b = $id("ol-tab-" + t);
      if (b) b.setAttribute("aria-selected", t === S.tab ? "true" : "false");
    });
  }

  /** Narrow screens show the list or the message, one at a time (`chatFirst`: the message folded to its heading, for the chat under it). */
  function setPane(pane, chatFirst) {
    document.body.setAttribute("data-ol-pane", pane === "read" ? "read" : "list");
    document.body.classList.toggle("ol-convo", pane === "read" && !!chatFirst);
  }

  function setNav(open) {
    document.body.setAttribute("data-ol-nav", open ? "open" : "shut");
    var b = $id("ol-menu");
    if (b) b.setAttribute("aria-expanded", open ? "true" : "false");
    store.set(STORAGE.olNav, open ? null : "0");
  }

  /** Narrower windows: the folders are a drawer over the list. */
  var narrow = window.matchMedia("(max-width: 1023px)");
  function setDrawer(open) {
    document.body.classList.toggle("ol-drawer", open);
    var b = $id("ol-menu");
    if (b && narrow.matches) b.setAttribute("aria-expanded", open ? "true" : "false");
  }

  /** Dark mode: the theme's own, whatever the room's look is (js/head.js draws the page's look from it). */
  function setDark(on) {
    S.dark = !!on;
    store.set(STORAGE.olDark, S.dark ? "1" : null);
    document.body.classList.toggle("ol-dark", S.dark && S.active);
    pressed("ol-dark", S.dark);
    ftLook.apply();
  }

  function setMedia(on) {
    document.body.classList.toggle("ol-media", on);
    pressed("ol-media", on);
    window.dispatchEvent(new Event("resize")); // the screen measures itself again
  }

  // ─── What its own buttons do ──────────────────────────────────────────────

  /** The chat box, with the DJ's name started for a reply to them. */
  function reply(toDj) {
    var box = $id("newchat"), song = firetable.song || {};
    if (!box) return;
    setPane("read");
    if (toDj && song.djname && song.djid !== ftapi.uid && !box.value.trim()) {
      box.value = "@" + song.djname + " ";
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  /**
   * Conversation History: the room's chat, at its latest line. It's under the
   * song's message, so on a phone (one pane at a time) this is the way over to
   * it; with a keyboard the reply box is ready to type in.
   */
  function conversation() {
    setDrawer(false);
    setPane("read", true);
    firetable.utilities.scrollToBottom();
    var box = $id("newchat");
    if (box && !window.matchMedia("(pointer: coarse)").matches) box.focus();
  }

  /** Find tracks, in your playlists, looking for `query` if there is one. */
  function findTracks(query) {
    setList("drafts");
    firetable.ui.showSearchPanel();
    var box = $id("qsearch");
    if (!box) return;
    if (query) { box.value = query; firetable.actions.searchTracks(query); }
    box.focus();
  }

  /** Search filters the folder you're in: Recent's own filter, or your playlist's. */
  function filter(query) {
    var id = S.list === "inbox" ? "histFilter" : S.list === "drafts" ? "queueFilter" : "", box = $id(id);
    if (!box || box.value === query) return;
    S.searched[id] = !!query;
    box.value = query;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** Leaving a folder (or the theme): what Search typed into the room's own filters goes with it. */
  function clearSearch() {
    Object.keys(S.searched).forEach(function (id) {
      var box = $id(id);
      if (S.searched[id] && box && box.value) { box.value = ""; box.dispatchEvent(new Event("input", { bubbles: true })); }
    });
    S.searched = {};
    var q = $id("ol-q");
    if (q) q.value = "";
  }

  function nextDensity() {
    var pick = $id("densityPicker");
    if (!pick) return;
    pick.value = DENSITIES[(DENSITIES.indexOf(pick.value) + 1) % DENSITIES.length];
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    firetable.ui.toast("Density: " + pick.value + ".");
  }

  var ACTS = {
    list: function (name) { setList(name); },
    tab: function (name) { setTab(name); },
    nav: function () {
      if (narrow.matches) setDrawer(!document.body.classList.contains("ol-drawer"));
      else setNav(document.body.getAttribute("data-ol-nav") === "shut");
    },
    back: function () { setPane("list"); },
    read: function () { setPane("read"); },
    exit: function () { leave(); },
    discover: function () { var d = document.querySelector('#modeTabs [data-mode="discover"]'); if (d) d.click(); },
    help: function () { firetable.ui.openHelp(); },
    "new": function () { findTracks(""); },
    reply: function () { reply(true); },
    replyall: function () { reply(false); },
    chat: conversation,
    like: function () { press("fire"); },
    forward: function () { press("songlink"); },
    media: function () { setMedia(!document.body.classList.contains("ol-media")); },
    density: nextDensity,
    dark: function () { setDark(!S.dark); }
  };

  function bind() {
    document.addEventListener("click", function (e) {
      var b = S.active && e.target.closest("[data-ol]");
      // a click anywhere else shuts the folders' drawer
      if (S.active && !e.target.closest("#ol-folders, #ol-menu")) setDrawer(false);
      if (!b) return;
      var what = b.getAttribute("data-ol").split(":");
      if (ACTS[what[0]]) ACTS[what[0]](what[1]);
    });
    var form = $id("ol-search"), q = $id("ol-q");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (q.value.trim()) findTracks(q.value.trim());
    });
    q.addEventListener("input", function () { filter(q.value); });
  }

  // ─── Keeping it in step with the room ─────────────────────────────────────

  var redraw = null; // once a frame (made in init)

  function render() {
    if (!S.active) return;
    ribbon();
    MAIL.message();
    MAIL.counts();
    MAIL.faces();
    title();
  }

  /** The tab's title and icon: a mailbox's while the theme is on, the page's own after. */
  function title() {
    var icon = document.querySelector('link[rel="icon"]');
    if (!S.active) {
      if (S.title != null) { document.title = S.title; S.title = null; }
      if (icon && S.icon != null) { icon.href = S.icon; icon.type = "image/png"; S.icon = null; }
      return;
    }
    var want = "Mail - " + (ftapi.uname || "Inbox") + " - Outlook";
    if (document.title !== want) {
      S.title = document.title; // the page's own, as it is now: the song changes it
      document.title = want;
    }
    if (icon && S.icon == null) {
      S.icon = icon.getAttribute("href");
      icon.type = "image/svg+xml";
      icon.href = linked("ol-icon", "img/ol/mail.svg");
    }
  }

  /** What the room changes on its own: the song's words, fire, the lists, the faces, the page's title. */
  function watch(on) {
    S.watchers.forEach(function (w) { w.disconnect(); });
    S.watchers = [];
    clearInterval(S.timer);
    if (!on) return;
    var observe = function (ids, opts, fn) {
      var mo = new MutationObserver(fn);
      ids.forEach(function (id) { var el = typeof id === "string" ? $id(id) : id; if (el) mo.observe(el, opts); });
      S.watchers.push(mo);
    };
    observe(["track", "artist", "fire", "inboxBadge", "numListeners", "mainqueue"],
      { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] }, redraw);
    observe(["chats", "usersbox", "thehistory", "loggedInUser", "nav-accountMenu", "inboxPopover", "ft-user-tip", "dMini"], { childList: true, subtree: true }, redraw);
    observe([document.querySelector("title")], { childList: true, characterData: true, subtree: true }, title);
    observe(["mainGrid"], { attributes: true, attributeFilter: ["class"] }, followView);
    S.timer = setInterval(MAIL.tick, 1000);
  }

  // ─── Turning it on and off ────────────────────────────────────────────────

  function wanted() {
    var b = document.body.classList;
    return S.pref && !!ftapi.uid && !b.contains("ft-discover") && !b.contains("tt-skin");
  }

  function apply() {
    var want = wanted();
    if (want === S.active) return;
    if (want) {
      // nothing shows until the stylesheets are here
      styles().then(function () { if (wanted() && !S.active) show(); }, function () {
        S.pref = false;
        firetable.ui.toast("The email view didn't load. Try again in a moment.", "error");
      });
    } else hide();
  }

  function show() {
    S.active = true;
    build();
    document.body.classList.add("ol-skin");
    setDark(store.get(STORAGE.olDark) === "1"); // light, or its own dark, whatever the room's look (js/head.js)
    setTab(S.tab);
    setNav(store.get(STORAGE.olNav) !== "0");
    setList(Object.keys(VIEWS).filter(function (n) { return VIEWS[n] === firetable.nav.view; })[0] || "inbox", true);
    var box = $id("newchat");
    if (box) { S.box = box.getAttribute("placeholder"); box.setAttribute("placeholder", "Reply all"); }
    watch(true);
    render();
    settle();
  }

  function hide() {
    S.active = false;
    document.body.classList.remove("ol-skin", "ol-dark", "ol-media", "ol-drawer", "ol-convo");
    ["data-ol-list", "data-ol-tab", "data-ol-pane", "data-ol-nav"].forEach(function (a) { document.body.removeAttribute(a); });
    ftLook.apply(); // the look as it was chosen comes back
    var box = $id("newchat");
    if (box && S.box != null) { box.setAttribute("placeholder", S.box); S.box = null; }
    clearSearch(); // a search typed in the theme isn't left on the room's lists
    watch(false);
    title();
    settle();
  }

  /** The room's own pieces find their places again: the theme's pill, the screen, the stage's fire. */
  function settle() {
    var item = $id("nav-emailView"); // the account menu's switch says which it is
    if (item) item.setAttribute("aria-checked", S.active ? "true" : "false");
    if (firetable.themeSlot) firetable.themeSlot.place();
    window.dispatchEvent(new Event("resize"));
  }

  function enter() {
    if (!ftapi.uid) return firetable.ui.toast("Log in to use the email view.", "notice");
    if (firetable.tt && firetable.tt.isOn()) firetable.tt.leave(); // one theme at a time
    S.pref = true;
    store.set(STORAGE.olSkin, "1");
    var live = document.querySelector('#modeTabs [data-mode="live"]');
    if (document.body.classList.contains("ft-discover") && live) live.click();
    apply();
    firetable.actions.localChatResponse("The email view is on. /email again, or the New Outlook switch at the top right, brings the room back.");
  }

  function leave() {
    S.pref = false;
    store.set(STORAGE.olSkin, null);
    apply();
  }

  function toggle() { if (S.pref) leave(); else enter(); }

  /** The ribbon is along the top, where the player bar it's made of was along the bottom: its menus open under it. */
  function menusBelow() {
    var place = firetable.ui.positionPopover;
    firetable.ui.positionPopover = function (anchor, floating, arrow, placement) {
      var onRibbon = S.active && anchor && anchor.closest && anchor.closest("#dMini");
      return place.call(firetable.ui, anchor, floating, arrow, onRibbon ? "bottom-start" : placement);
    };
  }

  function init() {
    S.pref = store.get(STORAGE.olSkin) === "1";
    menusBelow();
    redraw = firetable.utilities.oncePerFrame(render);
    // Discover and Live, and the Turntable theme going on over this one: all the body's classes
    new MutationObserver(function () {
      if (S.pref && document.body.classList.contains("tt-skin")) { S.pref = false; store.set(STORAGE.olSkin, null); }
      apply();
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    ["tableChanged", "waitlistChanged", "newSong", "usersChanged", "loggedIn", "loggedOut"].forEach(function (ev) {
      ftapi.events.on(ev, function () { setTimeout(function () { apply(); redraw(); }, 0); });
    });
    apply();
  }

  return {
    init: init,
    enter: enter,
    leave: leave,
    toggle: toggle,
    isOn: function () { return S.active; }
  };
})();
