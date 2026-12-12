/**
 * playlist-index.js — All Playlists (#plIndexBox): every list in your
 * order, to rename, reorder (drag the handle, or Alt + arrow keys), set the
 * default (★), choose the one you DJ from (headphones), choose what it's
 * kept to, open, find by name, check for broken tracks or share it (a row's
 * ⋮; a shared list says so under its name), and
 * delete one or several at once (the second press deletes, the names listed
 * first). New lists are made at the top of the dialog.
 *
 * Loaded the first time it opens (js/lazy.js, from playlists.js
 * openPlaylistIndex), and wires the dialog up then.
 *
 * Depends on: state.js (firetable), helpers.js (dragSort), playlists.js
 *   (plPrefs, sortedLists, listStats, renameList, deleteLists, LIST_FORMATS),
 *   list-pickers.js (setListCount, fillPlaylistPickers), broken-check.js,
 *   dj-switch.js (djFrom), ui.js (toast, positionPopover), firetable.js (ftapi)
 */

firetable.plIndex = { lists: [], selected: {}, stats: {} };

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var listEl = function () { return byId("plIndexList"); };
  /** A row's list id. */
  var rowId = function (el) { var row = el.closest(".plx-row"); return row ? row.getAttribute("data-id") : null; };
  var rowOf = function (id) { return listEl().querySelector('.plx-row[data-id="' + CSS.escape(String(id)) + '"]'); };
  /** A new element with attributes (and its text). */
  var make = function (tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] != null) el.setAttribute(k, attrs[k]); });
    if (text != null) el.textContent = text;
    return el;
  };
  /** A row's icon button. */
  var iconButton = function (cls, icon, attrs) {
    var btn = make("button", Object.assign({ type: "button", "class": "plx-icon " + cls }, attrs));
    btn.innerHTML = '<i class="material-symbols-outlined" aria-hidden="true">' + icon + '</i>';
    return btn;
  };

  /**
   * Each list counted without downloading it (ftapi.lookup.listCount: its
   * track keys and its flagged tracks only), a few at a time, its row's line
   * updated as it's counted. Downloading every list whole for the counts cost
   * a member with big lists a megabyte or more each time the dialog opened.
   */
  firetable.plIndex.count = function () {
    var uid = ftapi.uid, ids = ["0"].concat(Object.keys(firetable.allPlaylists || {})), next = 0;
    var worker = function () {
      if (next >= ids.length || ftapi.uid !== uid) return Promise.resolve();
      var id = ids[next++];
      return ftapi.lookup.listCount(id).then(function (s) {
        firetable.plIndex.stats[id] = s;
        firetable.ui.setListCount(id, s);
        var row = rowOf(id);
        if (!row) return;
        firetable.ui.playlistIndexMeta(row.querySelector(".plx-meta"), s, row.classList.contains("is-viewing"));
        var more = row.querySelector(".plx-more");
        if (more && s.n) more.removeAttribute("data-empty");
        else if (more) more.setAttribute("data-empty", "1");
      }, function (err) { console.warn("[firetable] couldn't count the tracks in list " + id + ":", err && err.message); }).then(worker);
    };
    var workers = [];
    for (var i = 0; i < Math.min(4, ids.length); i++) workers.push(worker());
    return Promise.all(workers);
  };

  /** Open All Playlists, every list's name and count read afresh. */
  firetable.plIndex.open = function () {
    var dlg = byId("plIndexBox");
    firetable.plIndex.selected = {};
    byId("cr-plFilter").value = "";
    byId("cr-plNone").hidden = true;
    var list = listEl();
    list.classList.remove("is-filtered");
    list.innerHTML = '<li class="plx-empty">Loading your playlists…</li>';
    if (!dlg.open) dlg.showModal();
    // (which lists are shared: none said when it can't be read, the rules not yet published)
    var shared = ftapi.db().ref("sharedLists/" + ftapi.uid).once("value").then(function (snap) { return snap.val() || {}; }, function () { return {}; });
    Promise.all([firetable.actions.loadPlaylistPrefs(), shared]).then(function (res) {
      ftapi.lookup.listNames(function (all) {
        firetable.allPlaylists = all || {};
        firetable.plIndex.shared = res[1];
        firetable.ui.renderPlaylistIndex(); // with the counts this device knows, then each counted afresh
        firetable.plIndex.count();
      });
    });
  };

  /** The line under a list's name: its tracks, flagged ones and swaps ready. */
  firetable.ui.playlistIndexMeta = function (meta, s, viewing) {
    meta.replaceChildren(make("span", { "class": "plx-n" }, s.n.toLocaleString() + (s.n === 1 ? " track" : " tracks")));
    if (s.broken) meta.appendChild(make("span", { "class": "plx-flagged", title: "Tracks that didn't play: check them, or swap them from the list" }, s.broken.toLocaleString() + " flagged"));
    if (s.swaps) meta.appendChild(make("span", { "class": "plx-swaps" }, s.swaps.toLocaleString() + (s.swaps === 1 ? " swap" : " swaps") + " ready"));
    if (viewing) meta.appendChild(make("span", { "class": "plx-tag" }, "Open now"));
  };

  /** What a list is kept to (and whether its broken tracks get YouTube Music swaps). */
  var formatPicker = function (l) {
    var fmt = firetable.utilities.listFormat(l.id);
    var sel = make("select", { "class": "plx-format", "aria-label": "What " + l.name + " is kept to",
      title: fmt ? firetable.utilities.LIST_FORMATS[fmt].help : "Any source. Broken tracks get YouTube Music audio tracks as swaps." });
    sel.classList.toggle("is-set", !!fmt);
    sel.appendChild(new Option("Any source", ""));
    Object.keys(firetable.utilities.LIST_FORMATS).forEach(function (k) {
      sel.appendChild(new Option(firetable.utilities.LIST_FORMATS[k].name, k));
    });
    sel.value = fmt || "";
    return sel;
  };

  /** A shared list's mark (js/playlist-share.js): anyone with its link can see it. */
  var sharedMark = function () {
    var mark = make("span", { "class": "plx-shared", title: "Shared: anyone with the link can see its tracks. ⋮ → Share… to stop." });
    mark.innerHTML = '<i class="material-symbols-outlined" aria-hidden="true">public</i>Shared';
    return mark;
  };

  /** One list's row: handle, tick, name and its line, format, ★, headphones, open, ⋮. */
  var indexRow = function (l, s, st) {
    var row = make("li", { "class": "plx-row", role: "listitem", "data-id": l.id });
    row.classList.toggle("is-default", st.isDefault);
    row.classList.toggle("is-dj", st.isDj);
    row.classList.toggle("is-viewing", st.viewing);
    row.appendChild(make("button", { type: "button", "class": "plx-handle material-symbols-outlined", "aria-label": "Move " + l.name + " (Alt + arrow keys)", title: "Drag to reorder" }, "drag_indicator"));
    var check = make("input", { type: "checkbox", "class": "plx-check", "aria-label": "Select " + l.name });
    if (l.builtIn) { check.disabled = true; check.title = "This list can't be deleted"; }
    check.checked = !!firetable.plIndex.selected[l.id];
    row.appendChild(check);
    var main = row.appendChild(make("div", { "class": "plx-main" }));
    var name = make("input", { type: "text", "class": "plx-name", maxlength: "80", spellcheck: "false", enterkeyhint: "done", "aria-label": "Name of " + l.name, title: "Click to rename" });
    name.value = l.name;
    main.appendChild(name);
    firetable.ui.playlistIndexMeta(main.appendChild(make("div", { "class": "plx-meta" })), s, st.viewing);
    if ((firetable.plIndex.shared || {})[l.id]) main.appendChild(sharedMark());
    row.appendChild(formatPicker(l));
    row.appendChild(iconButton("plx-star", "star", { "aria-pressed": String(st.isDefault),
      "aria-label": st.isDefault ? l.name + " is your default" : "Make " + l.name + " your default", title: st.isDefault ? "Your default: it opens first" : "Make this your default" }));
    row.appendChild(iconButton("plx-dj", "headphones", { "aria-pressed": String(st.isDj), "aria-label": "DJ from " + l.name, title: st.isDj ? "You DJ from this list" : "DJ from this list" }));
    row.appendChild(iconButton("plx-open", "arrow_forward", { "aria-label": "Open " + l.name, title: "Open" }));
    row.appendChild(iconButton("plx-more", "more_vert", { "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": "More for " + l.name,
      title: "Rename, check for broken tracks, share, delete", "data-empty": s.n ? null : "1" }));
    return row;
  };

  firetable.ui.renderPlaylistIndex = function () {
    var lists = firetable.plIndex.lists = firetable.utilities.sortedLists(firetable.allPlaylists);
    var djList = String((ftapi.users[ftapi.uid] && ftapi.users[ftapi.uid].selectedList) || ftapi.selectedListThing || "0");
    var viewing = String(firetable.viewListID || firetable.ui.shownList() || "0");
    listEl().replaceChildren.apply(listEl(), lists.map(function (l) {
      var s = firetable.plIndex.stats[l.id] || Object.assign({ n: 0, broken: 0, swaps: 0 }, firetable.listCounts[l.id]);
      return indexRow(l, s, { isDefault: firetable.utilities.isDefaultList(l.id), isDj: l.id === djList, viewing: l.id === viewing });
    }));
    byId("cr-plTotal").textContent = lists.length;
    firetable.ui.filterPlaylistIndex();
    firetable.ui.updatePlaylistIndexBulk();
  };

  /** Show only the lists whose name has what's typed in Find a playlist. */
  firetable.ui.filterPlaylistIndex = function () {
    var fold = function (t) { return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); };
    var q = fold(byId("cr-plFilter").value || "").trim();
    var shown = 0;
    listEl().querySelectorAll(".plx-row").forEach(function (row) {
      var match = !q || fold(row.querySelector(".plx-name").value).indexOf(q) !== -1;
      row.hidden = !match;
      if (match) shown++;
    });
    // reordering a filtered list would scramble the hidden ones: only when all show
    listEl().classList.toggle("is-filtered", !!q);
    byId("cr-plNone").hidden = shown > 0 || !q;
    byId("cr-plTotal").textContent = q ? shown + " of " + firetable.plIndex.lists.length : firetable.plIndex.lists.length;
  };

  /** The ticks shown that can be ticked (not the built-in list). */
  var shownChecks = function () {
    return Array.prototype.slice.call(listEl().querySelectorAll(".plx-row:not([hidden]) .plx-check:not(:disabled)"));
  };

  firetable.ui.updatePlaylistIndexBulk = function () {
    var ids = Object.keys(firetable.plIndex.selected).filter(function (k) { return firetable.plIndex.selected[k]; });
    byId("plIndexBulk").hidden = !ids.length;
    document.querySelectorAll("#plIndexBox .plx-new").forEach(function (el) { el.hidden = !!ids.length; });
    var del = byId("plIndexDelete");
    del.textContent = ids.length === 1 ? "Delete 1 playlist" : "Delete " + ids.length + " playlists";
    del.classList.remove("confirming");
    byId("plIndexCount").textContent = ids.length + " selected";
    var boxes = shownChecks();
    var on = boxes.filter(function (b) { return b.checked; }).length;
    Object.assign(byId("cr-plSelectAll"), { checked: !!boxes.length && on === boxes.length, indeterminate: on > 0 && on < boxes.length, disabled: !boxes.length });
  };

  /** Save the order shown in the dialog. */
  firetable.actions.savePlaylistOrder = function () {
    var changes = {};
    listEl().querySelectorAll(".plx-row").forEach(function (row, i) { changes["order/" + row.getAttribute("data-id")] = i; });
    firetable.actions.savePlaylistPrefs(changes);
    firetable.ui.fillPlaylistPickers(firetable.allPlaylists);
  };

  // ─── The rows: reorder, tick, rename, ★, format, headphones, open, ⋮ ──────

  /** Alt + ↑/↓ on a handle moves its row (not while filtered). */
  var onHandleKey = function (e, handle) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || listEl().classList.contains("is-filtered")) return;
    e.preventDefault();
    var row = handle.closest(".plx-row");
    if (e.key === "ArrowUp" && row.previousElementSibling) row.previousElementSibling.before(row);
    else if (e.key === "ArrowDown" && row.nextElementSibling) row.nextElementSibling.after(row);
    handle.focus();
    firetable.actions.savePlaylistOrder();
  };

  /** Enter keeps a new name; Escape puts the old one back. */
  var onNameKey = function (e, input) {
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      var id = rowId(input);
      var l = firetable.plIndex.lists.filter(function (x) { return x.id === id; })[0];
      if (l) input.value = l.name;
      input.blur();
    }
  };

  /** Leaving a name saves it (an empty one goes back to what it was). */
  var onNameBlur = function (input) {
    var row = input.closest(".plx-row"), id = row.getAttribute("data-id");
    var val = input.value.trim();
    if (!val) { input.value = id === "0" ? firetable.utilities.defaultListName() : (firetable.plIndex.lists.filter(function (x) { return x.id === id; })[0] || {}).name || ""; return; }
    firetable.actions.renameList(id, val);
    firetable.plIndex.lists.forEach(function (x) { if (x.id === id) x.name = val; });
    row.querySelector(".plx-check").setAttribute("aria-label", "Select " + val);
  };

  /** A list's format changed: save it, and tidy what depends on it. */
  var onFormat = function (sel) {
    var id = rowId(sel), val = sel.value, change = {};
    change["format/" + id] = val || null;
    firetable.actions.savePlaylistPrefs(change);
    sel.title = val ? firetable.utilities.LIST_FORMATS[val].help : "Any source. Broken tracks get YouTube Music audio tracks as swaps.";
    sel.classList.toggle("is-set", !!val);
    var onScreen = String(id) === String(firetable.viewListID || firetable.ui.shownList());
    if (onScreen) firetable.ui.matchSearchSource(id);
    // suggestions that don't fit the new format go (the bot finds ones that do)
    firetable.actions.clearMisfitSwaps(id).then(function () {
      if (onScreen && firetable.queue) firetable.ui.renderSwapBar(firetable.queue);
    }, function () {});
    firetable.ui.toast(val ? "“" + firetable.utilities.listName(id) + "”: " + firetable.utilities.LIST_FORMATS[val].help : "“" + firetable.utilities.listName(id) + "” takes any source.", "notice");
  };

  /** ★ makes a list the default; headphones DJ from it; → opens it. */
  var onRowClick = function (e, dlg, openRowMenu) {
    var t = e.target, btn;
    if ((btn = t.closest(".plx-star"))) {
      var id = rowId(btn);
      if (firetable.utilities.isDefaultList(id)) return;
      firetable.actions.savePlaylistPrefs({ defaultList: id === "0" ? null : id });
      firetable.ui.fillPlaylistPickers(firetable.allPlaylists);
      firetable.ui.renderPlaylistIndex();
      rowOf(id).querySelector(".plx-star").focus();
    } else if ((btn = t.closest(".plx-dj"))) {
      if (btn.getAttribute("aria-pressed") === "true") return; // already the one: as the crate's switch, nothing to do
      var djId = rowId(btn);
      firetable.actions.djFrom(djId); // as the stage's picker and the crate's DJ switch do (js/dj-switch.js)
      firetable.ui.renderPlaylistIndex();
      var again = rowOf(djId);
      if (again) again.querySelector(".plx-dj").focus();
    } else if ((btn = t.closest(".plx-more"))) {
      openRowMenu(btn);
    } else if ((btn = t.closest(".plx-open"))) {
      var openId = rowId(btn);
      dlg.close();
      if (firetable.nav.view !== "playlists" || firetable.nav.mobileSection !== "view") firetable.nav.setView("playlists");
      firetable.ui.pickList(openId);
    }
  };

  /** Everything on the rows, delegated to the list (it's drawn again often). */
  var bindRows = function (list, dlg, openRowMenu) {
    firetable.utilities.dragSort(list, {
      items: ".plx-row",
      handle: ".plx-handle",
      disabled: function () { return list.classList.contains("is-filtered"); },
      onUpdate: function () { firetable.actions.savePlaylistOrder(); },
      onEnd: function (row) { var h = row.querySelector(".plx-handle"); if (h) h.focus(); }
    });
    list.addEventListener("keydown", function (e) {
      var t = e.target;
      if (t.matches(".plx-handle")) onHandleKey(e, t);
      else if (t.matches(".plx-name")) onNameKey(e, t);
    });
    list.addEventListener("change", function (e) {
      var t = e.target;
      if (t.matches(".plx-check")) {
        firetable.plIndex.selected[rowId(t)] = t.checked;
        firetable.ui.updatePlaylistIndexBulk();
      } else if (t.matches(".plx-format")) {
        onFormat(t);
      }
    });
    // blur doesn't bubble: listen as it goes down
    list.addEventListener("blur", function (e) { if (e.target.matches(".plx-name")) onNameBlur(e.target); }, true);
    list.addEventListener("click", function (e) { onRowClick(e, dlg, openRowMenu); });
  };

  // ─── Delete, the selection, a new list, Find a playlist ──────────────────

  /** Delete: the first press names the lists, the second deletes them. */
  var onDelete = function () {
    var ids = Object.keys(firetable.plIndex.selected).filter(function (k) { return firetable.plIndex.selected[k]; });
    if (!ids.length) return;
    var btn = byId("plIndexDelete");
    if (!btn.classList.contains("confirming")) {
      // second click deletes: the names are listed so nothing goes by surprise
      var names = firetable.plIndex.lists.filter(function (l) { return ids.indexOf(l.id) !== -1; }).map(function (l) { return l.name; });
      btn.classList.add("confirming");
      btn.textContent = "Yes, delete for good";
      byId("plIndexCount").textContent = "Delete " + names.join(", ") + "? This can't be undone.";
      return;
    }
    firetable.actions.deleteLists(ids);
    firetable.plIndex.selected = {};
    firetable.ui.renderPlaylistIndex();
  };

  /** A new playlist: its name, then Enter or Create; it shows in the list for a moment. */
  var createList = function () {
    var input = byId("plIndexNew");
    var val = input.value.trim();
    if (!val) return;
    var id = ftapi.actions.createList(val);
    firetable.allPlaylists[id] = { name: val, list: {} };
    firetable.utilities.addPlaylistToPickers(id, val);
    input.value = "";
    byId("cr-plCreate").disabled = true;
    byId("cr-plFilter").value = "";
    firetable.ui.renderPlaylistIndex();
    var row = rowOf(id);
    if (row) {
      row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      row.classList.add("is-new");
      setTimeout(function () { row.classList.remove("is-new"); }, 1600);
    }
    firetable.ui.toast("Made “" + val + "”.", "notice");
  };

  var bindTools = function () {
    byId("plIndexDelete").addEventListener("click", onDelete);
    byId("plIndexClearSel").addEventListener("click", function () {
      firetable.plIndex.selected = {};
      listEl().querySelectorAll(".plx-check").forEach(function (c) { c.checked = false; });
      firetable.ui.updatePlaylistIndexBulk();
    });
    var input = byId("plIndexNew");
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); createList(); } });
    input.addEventListener("input", function () { byId("cr-plCreate").disabled = !this.value.trim(); });
    byId("cr-plCreate").addEventListener("click", createList);
    var filter = byId("cr-plFilter");
    filter.addEventListener("input", function () {
      firetable.ui.filterPlaylistIndex();
      firetable.ui.updatePlaylistIndexBulk();
    });
    filter.addEventListener("keydown", function (e) {
      // Escape clears the box first, then closes the dialog
      if (e.key === "Escape" && this.value) {
        e.preventDefault(); e.stopPropagation();
        this.value = "";
        this.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    // Select every list shown (not the built-in one)
    byId("cr-plSelectAll").addEventListener("change", function () {
      var on = this.checked;
      shownChecks().forEach(function (c) {
        c.checked = on;
        firetable.plIndex.selected[rowId(c)] = on;
      });
      firetable.ui.updatePlaylistIndexBulk();
    });
  };

  // ─── A row's ⋮ menu: Rename, Check for broken tracks, Delete ─────────────

  /** Check a list for broken tracks, its line saying how far along it is. */
  var checkList = function (id) {
    var row = rowOf(id);
    if (!row) return;
    var meta = row.querySelector(".plx-meta"), more = row.querySelector(".plx-more");
    var say = function (t) { meta.textContent = t; };
    more.disabled = true;
    more.classList.add("is-busy");
    row.classList.add("is-checking");
    say("Checking for broken tracks…");
    firetable.actions.checkBrokenTracks(id, {
      onProgress: function (done, total) { say("Checking… " + done.toLocaleString() + " of " + total.toLocaleString()); }
    }).then(function (r) {
      say(firetable.utilities.brokenSummary(r));
    }, function (err) {
      say((err && err.message) || "The check didn't finish.");
    }).finally(function () {
      more.disabled = false;
      more.classList.remove("is-busy");
      row.classList.remove("is-checking");
    });
  };

  /** What the menu's items do, for the row it opened on. */
  var menuAct = function (act, id) {
    if (act === "rename") {
      var name = rowOf(id).querySelector(".plx-name");
      name.focus();
      name.select();
    } else if (act === "check") {
      checkList(id);
    } else if (act === "share") {
      firetable.actions.shareList(id, rowOf(id).querySelector(".plx-name").value);
    } else if (act === "delete" && id !== "0") {
      // just this one: the bulk bar asks to confirm, naming it
      firetable.plIndex.selected = {};
      firetable.plIndex.selected[id] = true;
      listEl().querySelectorAll(".plx-check").forEach(function (c) { c.checked = rowId(c) === id; });
      firetable.ui.updatePlaylistIndexBulk();
      var del = byId("plIndexDelete");
      del.click();
      del.focus();
    }
  };

  /** The ⋮ menu: opens beside its button (the same button closes it), ↑/↓ move through it. */
  var rowMenu = function () {
    var menu = byId("cr-plRowMenu");
    var menuBtn = null;
    var open = function (btn) {
      if (menu.matches(":popover-open")) {
        var same = menuBtn === btn;
        menu.hidePopover();
        if (same) return;
      }
      menuBtn = btn;
      var id = rowId(btn);
      var del = menu.querySelector('[data-act="delete"]');
      del.disabled = id === "0";
      if (id === "0") del.title = "This list can't be deleted"; else del.removeAttribute("title");
      menu.querySelector('[data-act="check"]').disabled = !!btn.getAttribute("data-empty");
      btn.classList.add("on");
      btn.setAttribute("aria-expanded", "true");
      menu.style.visibility = "hidden";
      menu.showPopover();
      firetable.ui.positionPopover(btn, menu, byId("cr-plRowMenuArrow"), "bottom-end").then(function () {
        var first = menu.querySelector('[role="menuitem"]:not(:disabled)');
        if (first) first.focus();
      });
    };
    menu.addEventListener("toggle", function (e) {
      if (e.newState !== "closed" || !menuBtn) return;
      menuBtn.classList.remove("on");
      menuBtn.setAttribute("aria-expanded", "false");
    });
    menu.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      var items = Array.prototype.slice.call(menu.querySelectorAll('[role="menuitem"]:not(:disabled)'));
      var i = items.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1);
      items[(i + items.length) % items.length].focus();
    });
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-act]");
      if (!item) return;
      var id = menuBtn ? rowId(menuBtn) : null;
      menu.hidePopover();
      if (id) menuAct(item.getAttribute("data-act"), id);
    });
    return open;
  };

  // Wire the dialog up, now that it's here
  var dlg = byId("plIndexBox");
  bindRows(listEl(), dlg, rowMenu());
  bindTools();
  ftapi.events.on("loggedOut", function () { if (dlg.open) dlg.close(); });
})();
