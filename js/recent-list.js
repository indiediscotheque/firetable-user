/**
 * recent-list.js — Recent (#thehistory): the room's plays, newest first,
 * by day (a heading each, folding) and hour (a marker where it changes).
 *
 * Each play: its cover, a preview, the song (title over artist), a link to
 * it, the DJ's face, and buttons to add it to a playlist, and (mods) to fix
 * its tags or flag it. On a narrow screen the mods' buttons fold into a ⋮
 * menu (About this song, Open, Copy the link, Edit tags, Flag). Filter
 * recent plays narrows them by song or DJ; only the latest plays load at
 * first, and scrolling near the end loads older ones (Show older plays is
 * the fallback). A mod's tag correction updates a play where it shows.
 *
 * firetable._historyCache keeps every play shown (Discover, the stage and
 * the helpers read it; it redraws the list after signing in again).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), helpers.js,
 *   player.js (pview), steal-picker.js, mod-tools.js (openFlagMenu; its
 *   stand-in in lazy.js), playlist.js (editTagsPrompt), song-menu (firetable.songMenu)
 */

/**
 * ↑ and ↓ move through a menu's items, round the ends.
 * @param {Element} menu
 * @param {string} [selector='[role="menuitem"]'] - its items
 */
firetable.ui.menuArrows = function (menu, selector) {
  menu.addEventListener("keydown", function (e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    var items = Array.prototype.slice.call(menu.querySelectorAll(selector || '[role="menuitem"]'));
    if (!items.length) return;
    e.preventDefault();
    var idx = items.indexOf(document.activeElement);
    items[(e.key === "ArrowDown" ? idx + 1 : idx - 1 + items.length) % items.length].focus();
  });
};

firetable.recent = (function () {
  var R = { template: null, filterQ: "", hasOlder: true, loading: false, observer: null };
  // An element of the page, or of the room's panels while they're set aside for the
  // sign-in screen (users.js): plays still arrive for signed-out visitors (Discover's Recent)
  var byId = function (id) {
    return document.getElementById(id) || (firetable.appShell && firetable.appShell.querySelector("#" + id)) || null;
  };
  var set = function (el, attrs) { Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); }); };

  /** A play's preview, add-to-playlist, tag and flag buttons. */
  R.bindRow = function (row, data) {
    row.querySelector(".previewicon").addEventListener("click", function () {
      firetable.actions.pview(row.getAttribute("data-key"), true, row.getAttribute("data-type"), true);
    });
    // Edit tags (mods; shown by CSS, body.is-mod, like the flag)
    row.querySelector(".edittags").addEventListener("click", function () {
      var editor = byId("tagEditorPopover");
      if (editor.matches(":popover-open") && firetable.editingPvbar === row) editor.hidePopover();
      else firetable.actions.editTagsPrompt(row.getAttribute("data-key"), row.getAttribute("data-tag") || (data.artist + " - " + data.title), this);
    });
    // Flag (mods, #167): flags this track in the DJ's playlists via the bot
    row.querySelector(".flagplay").addEventListener("click", function () {
      firetable.ui.openFlagMenu(this, { histID: data.histID, label: (data.artist || "") + " - " + (data.title || "") });
    });
    // Add to a playlist (the picker)
    var add = row.querySelector(".histeal");
    add.id = "apv" + data.type + data.cid;
    add.addEventListener("click", function () {
      var link = row.querySelector(".histlink");
      var title = link && link.querySelector(".hist-track-title"), artist = link && link.querySelector(".hist-track-artist");
      var name = title && artist ? artist.textContent.trim() + " - " + title.textContent.trim() : (link ? link.textContent : "");
      firetable.actions.openStealPicker(this, {
        cid: row.getAttribute("data-cid"), type: parseInt(row.getAttribute("data-type"), 10), title: name,
        img: row.getAttribute("data-img") || "", url: data.url || "", djid: data.djid || ""
      });
    });
  };

  /** One play's row (from the template): the song, its link, the DJ, when. */
  R.row = function (data) {
    if (data.img === "img/idlogo.png" && ftconfigs.defaultAlbumArtUrl.length) data.img = ftconfigs.defaultAlbumArtUrl;
    var pkey = (data.type == 2 ? "sc" : "yt") + "cid" + data.cid;
    var row = R.template.cloneNode(true);
    row.id = "pvbar" + pkey;
    set(row, { "data-key": pkey, "data-histid": data.histID, "data-list": "songHistory", "data-cid": data.cid, "data-type": data.type, "data-tag": data.artist + " - " + data.title });
    row.querySelector(".previewicon").id = "pv" + pkey;
    var title = firetable.ui.strip(data.title || ""), artist = firetable.ui.strip(data.artist || "");
    var link = row.querySelector(".histlink");
    link.id = data.histID;
    // Title on top, artist under it: easier to scan on a narrow screen
    link.title = artist + " - " + title;
    link.querySelector(".hist-track-title").textContent = title;
    link.querySelector(".hist-track-artist").textContent = artist;
    var platform = data.type == MEDIA_SOUNDCLOUD ? "SoundCloud" : "YouTube";
    set(row.querySelector(".tracklink-btn"), { href: data.url || (data.cid ? firetable.utilities.trackPageUrl(data) : ""), title: "Open on " + platform, "aria-label": "Open on " + platform });
    var dj = row.querySelector(".histdj");
    if (dj) dj.textContent = data.dj;
    var face = row.querySelector(".pv-dj-avatar");
    if (data.djid) face.setAttribute("data-avatar-uid", data.djid); else face.removeAttribute("data-avatar-uid");
    set(face, { "data-avatar-size": "40x40", "aria-label": data.dj });
    face.style.backgroundImage = "url(" + firetable.utilities.avatarURL(data.djid, data.dj, "40x40") + ")";
    row.querySelectorAll(".dj-avatar-tip").forEach(function (t) { t.setAttribute("label", data.dj); });
    var date = row.querySelector(".histdate"), time = row.querySelector(".histtime");
    if (date) date.textContent = firetable.utilities.shortDate(data.when);
    if (time) time.textContent = firetable.utilities.format_time(data.when);
    R.bindRow(row, data);
    row.querySelector(".pv-art").style.backgroundImage = "url(" + data.img + ")";
    // Cache img by cid so playlist renderer can use it even without Firebase storage
    if (data.img && data.cid) {
      firetable.imgCache = firetable.imgCache || {};
      firetable.imgCache[data.cid] = data.img;
    }
    row.setAttribute("data-img", data.img || "");
    return row;
  };

  /** The day's group (made the first time: on top, or above Show older plays for older ones). */
  R.dayGroup = function (when, older) {
    var list = byId("thehistory");
    var key = firetable.utilities.format_date(when);
    var group = Array.prototype.find.call(list.querySelectorAll(".hist-day-group"), function (g) { return g.getAttribute("data-date") === key; });
    if (group) return group;
    group = document.createElement("div");
    group.className = "hist-day-group";
    group.setAttribute("data-date", key);
    group.innerHTML = '<div class="hist-day-header" role="button" tabindex="0" aria-expanded="true"></div><div class="hist-day-items"></div>';
    group.firstChild.textContent = new Date(when).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    var more = byId("histMore");
    if (!older) list.prepend(group);
    else if (more) more.before(group);
    else list.appendChild(group);
    return group;
  };

  /** An hour marker, labelled with the hour of the play `when` falls in. */
  R.hourMarker = function (when) {
    var d = new Date(when);
    d.setMinutes(0, 0, 0);
    var marker = document.createElement("div");
    marker.className = "hist-hour-marker";
    marker.innerHTML = '<span class="hist-hour-label"></span>';
    marker.firstChild.textContent = d.toLocaleTimeString(undefined, { hour: "numeric" });
    return marker;
  };

  /**
   * Show a play: on top, or below everything shown (`older`, for Show older
   * plays), with an hour marker where the hour changes.
   */
  R.render = function (data, older) {
    var row = R.row(data);
    var hour = new Date(data.when).getHours();
    var entry = document.createElement("div");
    entry.className = "hist-entry";
    set(entry, { "data-hour": hour, "data-when": Number(data.when) });
    entry.innerHTML = '<span class="hist-timestamp"></span>';
    entry.firstChild.textContent = firetable.utilities.format_time(data.when);
    var tip = row.querySelector(".dj-avatar-tip");
    if (tip) entry.appendChild(tip);
    entry.appendChild(row);
    var items = R.dayGroup(data.when, older).querySelector(".hist-day-items");
    if (older) {
      // Below the newer plays; the marker between them is labelled with the newer play's hour
      var prev = Array.prototype.filter.call(items.children, function (c) { return c.classList.contains("hist-entry"); }).pop();
      items.appendChild(entry);
      if (prev && parseInt(prev.getAttribute("data-hour"), 10) !== hour) prev.after(R.hourMarker(parseInt(prev.getAttribute("data-when"), 10)));
      return;
    }
    items.prepend(entry);
    var next = entry.nextElementSibling;
    if (next && next.classList.contains("hist-entry") && parseInt(next.getAttribute("data-hour"), 10) !== hour) entry.after(R.hourMarker(data.when));
  };

  /**
   * Filter recent plays. Only the plays are hidden: day headers and hour
   * markers always stay, so the timeline keeps its shape with no matches and
   * plays come back as soon as the text matches again. Every row is decided
   * before any is changed, so a long history is restyled once, not per row.
   */
  R.filter = function () {
    var box = byId("histFilter");
    var q = ((box && box.value) || "").toLowerCase().trim();
    var root = byId("thehistory");
    if (!root) return;
    // no filter now or before: nothing to hide or show again (each new play
    // called this, a scan of every row, 100 times while the list loads)
    if (!q && !R.filterQ) return;
    R.filterQ = q;
    var entries = root.querySelectorAll(".hist-entry");
    var hide = [], shown = 0;
    for (var i = 0; i < entries.length; i++) {
      var row = entries[i].querySelector(".pvbar");
      // the DJ's name is on their face (the rows have no separate DJ line any more)
      var dj = entries[i].querySelector(".pv-dj-avatar");
      var text = ((row ? row.getAttribute("data-tag") || "" : "") + " " + (dj ? dj.getAttribute("aria-label") || "" : "")).toLowerCase();
      hide.push(q.length > 0 && text.indexOf(q) === -1);
      if (!hide[i]) shown++;
    }
    for (i = 0; i < entries.length; i++) entries[i].classList.toggle("ft-filtered", hide[i]);
    root.classList.toggle("overFiltered", q.length > 0 && entries.length > 0 && shown === 0);
  };

  /** Show older plays: last in the list while there are older ones, watched so scrolling near it loads them. */
  R.syncMore = function () {
    var show = R.hasOlder && ftapi.historyLoaded >= HISTORY_LIVE;
    var btn = byId("histMore");
    if (!show) {
      if (btn) {
        if (R.observer) R.observer.unobserve(btn);
        btn.remove();
      }
      return;
    }
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "histMore";
      btn.className = "butt graybutt small";
    }
    btn.disabled = false;
    btn.textContent = "Show older plays";
    byId("thehistory").appendChild(btn); // always last
    if (R.observer) { R.observer.unobserve(btn); R.observer.observe(btn); }
  };

  /**
   * The next page of older plays, below what's shown; "olderHistory" says they're here.
   * @param {Function} [done] - called once they are (or there are none, or a load was already going)
   */
  R.loadOlder = function (done) {
    done = done || function () {};
    if (!R.hasOlder) return done();
    if (R.loading) return setTimeout(done, 250);
    R.loading = true;
    var btn = byId("histMore");
    if (btn) { btn.disabled = true; btn.textContent = "Loading older plays…"; }
    ftapi.lookup.olderHistory(function (plays, hasMore) {
      R.loading = false;
      R.hasOlder = firetable._historyHasOlder = hasMore;
      // plays come oldest-first; add newest-first below what's shown
      for (var i = plays.length - 1; i >= 0; i--) R.render(plays[i], true);
      firetable._historyCache = plays.concat(firetable._historyCache);
      R.filter();
      R.syncMore(); // re-observing loads the next page if still in view
      ftapi.events.emit("olderHistory");
      done();
    });
  };

  /**
   * Plays loaded back to `n` of them, and to `since` (ms), for what shows more than
   * the live few: Discover's last 100, its map's tonight. Resolves once they are, or
   * there are no older ones.
   */
  R.fill = function (n, since) {
    var enough = function () {
      var c = firetable._historyCache || [];
      var oldest = c.length ? Number(c[0].when) || 0 : Infinity;
      return !R.hasOlder || (c.length >= (n || 0) && (!since || oldest <= since));
    };
    var step = function () { return enough() ? null : new Promise(function (r) { R.loadOlder(r); }).then(step); };
    return Promise.resolve(ftapi.watchFeed ? ftapi.watchFeed("history") : null).then(step);
  };

  /**
   * fill(), for a page that shows the plays to ask on every draw: one at a
   * time, and nothing to do once they're here. The pages that don't show them
   * never ask, so they're not downloaded there (the database bills every byte).
   */
  var filling = false;
  R.want = function (n) {
    if (filling) return;
    filling = true;
    var done = function () { filling = false; };
    try { R.fill(n).then(done, done); } catch (e) { done(); /* before the feeds exist: the next draw asks again */ }
  };

  /**
   * The last `n` plays, newest first, for a page that shows them: the ones
   * here now, and the rest are on their way ("olderHistory" says they're in).
   * @param {number} n
   * @returns {Object[]}
   */
  R.last = function (n) {
    R.want(n);
    var seen = {};
    return (firetable._historyCache || []).slice().reverse().filter(function (h) {
      if (!h || !h.cid || seen[h.histID]) return false;
      seen[h.histID] = true;
      return true;
    }).slice(0, n);
  };

  /** A mod corrected a play's tags (here, or the bot's live window of recent plays). */
  R.edited = function (data) {
    var el = byId(data.histID);
    var title = firetable.ui.strip(data.title || ""), artist = firetable.ui.strip(data.artist || "");
    if (el) {
      var t = el.querySelector(".hist-track-title"), a = el.querySelector(".hist-track-artist");
      if (t && a) {
        t.textContent = title;
        a.textContent = artist;
        if (el.classList.contains("histlink")) el.title = artist + " - " + title;
      } else {
        el.textContent = artist + " - " + title;
      }
      var row = el.closest(".pvbar");
      if (row) row.setAttribute("data-tag", data.artist + " - " + data.title);
    }
    // keep the cached copies (used to redraw after logging back in) in step
    (firetable._historyCache || []).forEach(function (item) {
      if (item.histID === data.histID) { item.artist = data.artist; item.title = data.title; if (data.g) item.g = data.g; }
    });
    R.filter();
  };

  /**
   * The narrow rows' ⋮ (mods): About this song, Open, Copy the link, Edit
   * tags, Flag. Its items come from the one song menu (firetable.songMenu, 2.8).
   */
  R.initMenu = function () {
    var menu = byId("histMenuPopover");
    menu.querySelector(".ft-menu").innerHTML = firetable.songMenu.html(["sheet", "open", "copy", "tags", "flag"], { mods: ["tags", "flag"] });
    var menuRow = null, menuBtn = null;
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("#thehistory .row-more");
      if (!btn) return;
      var row = btn.closest(".pvbar");
      if (menu.matches(":popover-open")) {
        var sameRow = menuRow === row;
        menu.hidePopover();
        if (sameRow) return;
      }
      menuRow = row;
      menuBtn = btn;
      var link = row.querySelector(".tracklink-btn"), href = (link && link.getAttribute("href")) || "";
      menu.querySelector('[data-act="open"]').setAttribute("href", href || "#");
      menu.querySelector(".ft-menu-open-label").textContent = (link && link.getAttribute("title")) || "Open track";
      menu.querySelector('[data-act="copy"]').hidden = !/^https?:/.test(href);
      btn.classList.add("on");
      btn.setAttribute("aria-expanded", "true");
      menu.style.visibility = "hidden";
      menu.showPopover();
      firetable.ui.positionPopover(btn, menu, byId("histMenuArrow"), "bottom-end").then(function () {
        var first = menu.querySelector('[role="menuitem"]');
        if (first) first.focus();
      });
    });
    menu.addEventListener("toggle", function (e) {
      if (e.newState !== "closed" || !menuBtn) return;
      menuBtn.classList.remove("on");
      menuBtn.setAttribute("aria-expanded", "false");
    });
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-act]");
      if (!item) return;
      var act = item.getAttribute("data-act"), row = menuRow;
      menu.hidePopover();
      if (!row || act === "open") return; // the link opens the track itself
      e.preventDefault();
      R.menuAct(act, row, menuBtn);
    });
    firetable.ui.menuArrows(menu);
  };

  /** What the ⋮ menu's items do, for its row. */
  R.menuAct = function (act, row, btn) {
    var label = row.getAttribute("data-tag") || "";
    var link = row.querySelector(".tracklink-btn"), href = link ? link.getAttribute("href") : undefined;
    if (act === "copy") firetable.songMenu.copyLink(href);
    else if (act === "sheet") firetable.songMenu.sheet(row.getAttribute("data-cid"), row.getAttribute("data-type"), label, href);
    else if (act === "tags") firetable.actions.editTagsPrompt(row.getAttribute("data-key"), label, btn);
    else if (act === "flag") firetable.ui.openFlagMenu(btn, { histID: row.getAttribute("data-histid"), label: label });
  };

  /** Draw every play kept again (after signing in: Firebase doesn't send them twice). */
  R.redraw = function () {
    if (!firetable._historyCache || !firetable._historyCache.length) return;
    byId("thehistory").replaceChildren();
    firetable._historyCache.forEach(function (data) { R.render(data); });
    R.filter();
    R.syncMore();
  };

  /** Wire Recent up (from room.js setupRoomEvents): its template, the room's plays, the filter, older plays. */
  R.init = function () {
    var list = byId("thehistory");
    var first = list.querySelector(".pvbar");
    if (first) R.template = first.parentNode.removeChild(first);
    firetable._historyCache = firetable._historyCache || [];
    R.hasOlder = firetable._historyHasOlder = true;
    // Only the latest plays load at first. Scrolling near the bottom of the
    // list loads the next page automatically (the button is a fallback), all
    // the way back through the stored history.
    R.observer = ("IntersectionObserver" in window) ? new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) R.loadOlder();
    }, { root: list, rootMargin: "0px 0px 600px 0px" }) : null;
    document.addEventListener("input", function (e) { if (e.target.id === "histFilter") R.filter(); });
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t.closest) return;
      var header = t.closest("#thehistory .hist-day-header");
      if (header) {
        var group = header.closest(".hist-day-group");
        group.classList.toggle("collapsed");
        header.setAttribute("aria-expanded", String(!group.classList.contains("collapsed")));
      } else if (t.closest("#histMore")) {
        R.loadOlder();
      }
    });
    var moreSoon = firetable.utilities.oncePerFrame(R.syncMore);
    ftapi.events.on("newHistory", function (data) {
      firetable._historyCache.push(data);
      R.render(data);
      R.filter();
      moreSoon();
      firetable.ui.markSaved();
    });
    ftapi.events.on("loggedIn", R.redraw);
    ftapi.events.on("editedHistory", R.edited);
    R.initMenu();
  };

  return R;
})();
