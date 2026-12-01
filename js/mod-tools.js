/**
 * mod-tools.js — the mods' tools on the stage and in Recent.
 *
 * - Flag a track (#125, #167): the song playing now (from the stage's mod
 *   menu) or a play in Recent (its flag, or its ⋮): a menu of reasons, sent
 *   to the bot (!flag, !flagplay), which flags it in the DJ's playlists.
 * - The stage's mod menu (#npModMenu): Skip (#233), Flag, Fix the tags
 *   (#136: the tag editor, saved with the bot's !fixtags), Remove the
 *   playing DJ, and Add someone to the decks (1.7) from a short, searchable
 *   list of the people here who aren't DJing or in line.
 *
 * Loaded once you turn out to be a mod (modCheck, room.js), through
 * js/lazy.js: nobody else downloads it. Its stand-in there opens the flag
 * menu after loading it, should a flag be pressed first.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js
 *   (positionPopover, toast, openTagEditor, djStatus), helpers.js
 */

firetable.ui = firetable.ui || {};

firetable.modTools = (function () {
  var M = {};
  var byId = function (id) { return document.getElementById(id); };
  var rankOf = function (u) { return !u ? 0 : u.supermod ? 2 : u.mod ? 1 : 0; };

  // ── Flag a track (mods): now playing (#125) or a play in Recent (#167) ──

  /**
   * Open the flag menu beside a button (the same button again closes it).
   * @param {Element} btn
   * @param {{histID?: string, started?: number, label: string}} target - a play in Recent, or the song playing now
   */
  firetable.ui.openFlagMenu = function (btn, target) {
    var menu = byId("flagMenuPopover");
    var same = firetable.flagTarget && firetable.flagBtn === btn;
    if (menu.matches(":popover-open")) menu.hidePopover();
    if (same) return;
    firetable.flagTarget = target;
    firetable.flagBtn = btn;
    byId("flagMenuTitle").textContent = 'Flag "' + firetable.ui.strip(target.label || "") + '" as';
    menu.style.visibility = "hidden";
    menu.showPopover();
    firetable.ui.positionPopover(btn, menu, byId("flagMenuArrow"), "bottom").then(function () {
      var first = menu.querySelector('[role="menuitem"]');
      if (first) first.focus();
    });
  };

  M.initFlag = function () {
    var menu = byId("flagMenuPopover");
    menu.addEventListener("toggle", function (e) {
      if (e.newState === "closed") { firetable.flagTarget = null; firetable.flagBtn = null; }
    });
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-flag]");
      if (!item) return;
      var t = firetable.flagTarget, reason = item.getAttribute("data-flag");
      menu.hidePopover();
      if (!t) return;
      if (t.histID) {
        ftapi.actions.sendBotCommand("!flagplay " + t.histID + " " + reason);
      } else if (firetable.song && firetable.song.started === t.started) {
        ftapi.actions.sendBotCommand("!flag " + reason);
      } else {
        firetable.ui.toast("That song has ended. Flag it from Recent instead.", "error");
      }
    });
    firetable.ui.menuArrows(menu);
  };

  // ── The stage's mod menu ──

  /** Fix the tags of the song playing now (#136): the same editor as Recent rows; saving sends !fixtags. */
  M.fixTagsNow = function () {
    byId("npModMenu").hidePopover();
    var editor = byId("tagEditorPopover");
    if (editor.matches(":popover-open") && firetable.tagEditNowPlaying) { editor.hidePopover(); return; }
    if (!firetable.song || firetable.song.cid == 0) return;
    document.querySelectorAll(".pvbar.editing").forEach(function (r) { r.classList.remove("editing"); });
    firetable.editingPvbar = null;
    firetable.tagEditTarget = null;
    firetable.tagEditNowPlaying = { cid: firetable.song.cid, type: firetable.song.type };
    firetable.ui.openTagEditor(byId("npModBtn"), firetable.ui.strip(firetable.song.artist + " - " + firetable.song.title));
  };

  /** The DJ playing now, if they're on the decks: their id, name and who they are here. */
  M.playingDj = function () {
    var id = firetable.displayedDjId || (firetable.song && firetable.song.djid);
    if (!id) return null;
    var st = firetable.ui.djStatus(id);
    if (st.where !== "deck") return null;
    var person = ftapi.users && ftapi.users[id];
    return { id: id, name: (person && person.username) || st.entry.name, person: person };
  };

  /** Remove the playing DJ: only another person (not the bot), and not someone who outranks you. */
  M.syncRemoveDj = function () {
    var dj = M.playingDj();
    var me = ftapi.users && ftapi.users[ftapi.uid];
    var can = !!(dj && dj.name && dj.id !== ftapi.uid && !(dj.person && dj.person.hostbot) && rankOf(dj.person) <= rankOf(me));
    var btn = byId("npRemoveDj"), text = byId("npRemoveDjText");
    btn.hidden = !can;
    btn.setAttribute("data-name", can ? dj.name : "");
    if (text) text.textContent = can ? "Remove " + dj.name + " from the decks" : "Remove from the decks";
  };

  M.initModMenu = function () {
    var menu = byId("npModMenu"), btn = byId("npModBtn");
    menu.addEventListener("toggle", function (e) {
      btn.classList.toggle("on", e.newState === "open");
      if (e.newState !== "open") return;
      menu.style.visibility = "hidden";
      firetable.ui.positionPopover(btn, menu, byId("npModArrow")).then(function () {
        var first = menu.querySelector('[role="menuitem"]');
        if (first) first.focus();
      });
    });
    menu.addEventListener("beforetoggle", function (e) { if (e.newState === "open") M.syncRemoveDj(); });
    firetable.ui.menuArrows(menu);
    var on = function (id, fn) { var el = byId(id); if (el) el.addEventListener("click", fn); };
    // Skip is a mod action (#233); the DJ playing now skips their own track with the stage's skip button instead
    on("npSkip", function () {
      menu.hidePopover();
      if (!firetable.song || firetable.song.cid == 0) return;
      ftapi.actions.sendBotCommand("!skip");
    });
    on("npFlag", function () {
      menu.hidePopover();
      if (!firetable.song || firetable.song.cid == 0) return;
      firetable.ui.openFlagMenu(btn, { started: firetable.song.started, label: firetable.song.artist + " - " + firetable.song.title });
    });
    on("npFixTags", M.fixTagsNow);
    on("npRemoveDj", function () {
      var name = this.getAttribute("data-name");
      menu.hidePopover();
      if (name) firetable.actions.removeDj(name);
    });
  };

  // ── Add someone to the decks (1.7) ──

  /** The decks are full (4 DJs): Add puts them in line instead. */
  M.deckFull = function () {
    var n = 0;
    for (var k in firetable.tableData || {}) if (firetable.tableData.hasOwnProperty(k) && firetable.tableData[k]) n++;
    return n >= 4;
  };

  /** Everyone here who isn't on the decks or in line, but you and the bot, by name. */
  firetable.ui.addableDjs = function () {
    var users = ftapi.users || {}, out = [];
    for (var uid in users) {
      if (!users.hasOwnProperty(uid)) continue;
      var u = users[uid];
      if (!u || !u.username || u.hostbot || uid === ftapi.uid) continue;
      if (firetable.ui.djStatus(uid).where) continue;
      out.push({ id: uid, name: u.username });
    }
    return out.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
  };

  /** The names that match what's typed, each with its face. */
  M.renderAddList = function () {
    var q = byId("npAddDjFind").value.trim().toLowerCase();
    var all = firetable.ui.addableDjs();
    var shown = all.filter(function (p) { return !q || p.name.toLowerCase().indexOf(q) !== -1; });
    var esc = firetable.utilities.htmlEscape;
    byId("npAddDjTitle").textContent = M.deckFull() ? "Add to the waitlist (the decks are full)" : "Add to the decks";
    byId("npAddDjList").innerHTML = shown.length ? shown.map(function (p) {
      return '<button type="button" class="butt graybutt np-adddj" data-name="' + esc(p.name) + '">' +
        '<span class="ft-avatar" aria-hidden="true" style="background-image:url(' + esc(firetable.utilities.avatarURL(p.id, p.name)) + ')"></span>' +
        '<span class="np-adddj-name">' + esc(p.name) + '</span></button>';
    }).join("") : '<p class="np-adddj-none">' + (all.length ? "No one here by that name." : "Everyone here is DJing or in line.") + "</p>";
  };

  /** Keys in the list: ↑ ↓ through the names (↑ from the first back to the search). */
  M.addListKey = function (e) {
    var item = e.target.closest(".np-adddj");
    if (!item || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    var items = Array.prototype.slice.call(byId("npAddDjList").querySelectorAll(".np-adddj"));
    var idx = items.indexOf(item);
    if (e.key === "ArrowDown") items[(idx + 1) % items.length].focus();
    else if (idx === 0) byId("npAddDjFind").focus();
    else items[idx - 1].focus();
  };

  M.initAddDj = function () {
    var menu = byId("npAddDjMenu"), modMenu = byId("npModMenu"), btn = byId("npModBtn");
    var find = byId("npAddDjFind"), list = byId("npAddDjList");
    byId("npAddDj").addEventListener("click", function () {
      modMenu.hidePopover();
      find.value = "";
      M.renderAddList();
      menu.style.visibility = "hidden";
      menu.showPopover();
      firetable.ui.positionPopover(btn, menu, byId("npAddDjArrow")).then(function () { find.focus(); });
    });
    menu.addEventListener("toggle", function (e) { btn.classList.toggle("on", e.newState === "open"); });
    ftapi.events.on("usersChanged", firetable.utilities.oncePerFrame(function () {
      if (menu.matches(":popover-open")) M.renderAddList();
    }));
    find.addEventListener("input", M.renderAddList);
    find.addEventListener("keydown", function (e) {
      var first = list.querySelector(".np-adddj");
      if (e.key === "Enter") { e.preventDefault(); if (first) first.click(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); if (first) first.focus(); }
    });
    list.addEventListener("click", function (e) {
      var item = e.target.closest(".np-adddj");
      if (!item) return;
      var name = item.getAttribute("data-name");
      menu.hidePopover();
      if (!name) return;
      firetable.actions.addDj(name);
      firetable.ui.toast("Adding " + name + (M.deckFull() ? " to the waitlist" : " to the decks") + "…");
    });
    list.addEventListener("keydown", M.addListKey);
  };

  /** Wire it all up (from room.js setupRoomEvents). */
  M.init = function () {
    M.initFlag();
    M.initModMenu();
    M.initAddDj();
  };

  return M;
})();
