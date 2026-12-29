/**
 * list-tools.js — what you do with a whole playlist, from Your playlists'
 * toolbar and its ⋮ menu (#cr-listMenu).
 *
 * - New playlist (type its name, Enter), and the + menu (#plAddPopover):
 *   New or Import
 * - Delete (type the list's name to confirm), Rename and Export
 * - Merge one list into another, or into a new copy (#mergeContain)
 * - The ⋮ menu: everything about the list on screen, one button in place of
 *   six (each item does what its old button did)
 * - An empty list's two ways to fill it, Find tracks and its Done
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), playlist.js
 *   (mergeLists, showQueuePanel, showSearchPanel, menuArrows), import.js
 *   (importer), list-pickers.js (pickList, fillPlaylistSelect), ui.js
 *   (positionPopover, toast), broken-check.js, playlist-index.js
 */

firetable.actions = firetable.actions || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var shown = function (el) { return !!el && el.getClientRects().length > 0; };
  /** Show or hide by inline display (`display`: what it shows as when the stylesheet hides it). */
  var show = function (id, on, display) { var el = byId(id); if (el) el.style.display = on ? (display || "") : "none"; };
  var onClick = function (id, fn) { var el = byId(id); if (el) el.addEventListener("click", fn); };
  var picked = function () { var p = byId("listpicker"); return p ? p.value : ""; };
  var pickedName = function () {
    var p = byId("listpicker"), o = p && p.options[p.selectedIndex];
    return o ? o.getAttribute("data-name") : null;
  };

  // ── New playlist ──

  /** The + button's words and icon: New / Import, or Cancel while naming a new list. */
  function addLabel(creating) {
    var btn = byId("plAddLauncher");
    if (!btn) return;
    var tip = btn.nextElementSibling;
    if (tip && tip.classList.contains("ft-tip")) tip.textContent = creating ? "Cancel Create Playlist" : "New / Import playlist";
    var icon = btn.querySelector("i");
    if (icon) icon.textContent = creating ? "close" : "add";
  }

  function enterCreateMode() {
    show("listpicker", false);
    show("plmanager", true, "flex");
    byId("queueControls").classList.add("cr-creating"); // the toolbar gives way to Cancel (CSS)
    addLabel(true);
    show("mainqueuestuff", false);
    show("filterMachine", false);
    byId("plmaker").focus();
  }

  function exitCreateMode() {
    show("plmanager", false);
    show("listpicker", true);
    byId("queueControls").classList.remove("cr-creating");
    addLabel(false);
    show("mainqueuestuff", true, "block");
    show("filterMachine", true, "block");
  }

  function bindCreate() {
    var maker = byId("plmaker");
    if (!maker) return;
    maker.addEventListener("keyup", function (e) {
      if (e.key === "Escape") {
        this.value = "";
        return exitCreateMode();
      }
      if (e.key !== "Enter" || !this.value) return;
      var name = this.value;
      var listid = ftapi.actions.createList(name);
      firetable.utilities.addPlaylistToPickers(listid, name);
      firetable.ui.pickList(listid);
      firetable.actions.djFrom(listid); // a new list is the one you DJ from, as it always was, and the toast says so now
      this.value = "";
      exitCreateMode();
    });
  }

  // ── The + menu: New or Import ──

  function openAddMenu() {
    var pop = byId("plAddPopover"), btn = byId("plAddLauncher");
    pop.classList.add("show");
    btn.setAttribute("aria-expanded", "true");
    // placed in the page (it's absolutely positioned), under the button's right edge
    var r = btn.getBoundingClientRect();
    pop.style.top = (r.bottom + window.scrollY + 4) + "px";
    pop.style.left = (r.right + window.scrollX - pop.offsetWidth) + "px";
    var first = pop.querySelector("[role=menuitem]");
    if (first) first.focus();
  }

  function closeAddMenu(returnFocus) {
    var pop = byId("plAddPopover"), btn = byId("plAddLauncher");
    if (pop) pop.classList.remove("show");
    if (!btn) return;
    btn.setAttribute("aria-expanded", "false");
    if (returnFocus) btn.focus();
  }

  function bindAddMenu() {
    var pop = byId("plAddPopover");
    onClick("plAddLauncher", function (e) {
      e.stopPropagation();
      // naming a new list: this button is Cancel
      if (shown(byId("plmanager"))) {
        byId("plmaker").value = "";
        return exitCreateMode();
      }
      if (pop.classList.contains("show")) closeAddMenu(true);
      else openAddMenu();
    });
    firetable.ui.menuArrows(pop, "[role=menuitem]");
    pop.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAddMenu(true);
      } else if (e.key === "Tab") {
        closeAddMenu(false);
      }
    });
    // a click anywhere else closes it
    document.addEventListener("click", function () { closeAddMenu(false); });
    pop.addEventListener("click", function (e) { e.stopPropagation(); });
    onClick("plAddCreate", function () {
      closeAddMenu(false);
      enterCreateMode();
    });
    onClick("plAddImport", function () {
      closeAddMenu(false);
      firetable.importer.open();
    });
  }

  // ── Delete ──

  /** Delete this playlist (its button, and the playlist's ⋮): you type the list's name to confirm. */
  function openDeletePrompt() {
    var pick = byId("listpicker");
    if (!pick.value || pick.value === "0") return; // nothing to delete
    // its name alone (the option's data-name): the option's words add its count
    byId("deleteConfirmTarget").textContent = pickedName();
    byId("deleteConfirmInput").value = "";
    byId("pldeleteButton").disabled = true;
    byId("deletePromptBox").showModal();
  }

  function bindDelete() {
    onClick("plDeleteLauncher", openDeletePrompt);
    onClick("pldeleteButton", function () {
      var val = picked();
      if (!val || val === "0") return;
      firetable.actions.deleteLists([val]);
      byId("deletePromptBox").close();
      byId("deleteConfirmInput").value = "";
      this.disabled = true;
    });
    var input = byId("deleteConfirmInput");
    if (input) {
      input.addEventListener("input", function () {
        byId("pldeleteButton").disabled = this.value !== byId("deleteConfirmTarget").textContent;
      });
    }
  }

  // ── Merge ──

  function closeMergeContain() {
    show("mergeSetup", true);
    show("mergeCompleted", false);
    show("mergeHappening", false);
    show("mergeContain", false);
    ["mergeLists", "cr-listBtn"].forEach(function (id) { var b = byId(id); if (b) b.classList.remove("on"); });
  }

  /** Point the box's arrow at the button it opened from, wherever that sits in the toolbar. */
  function pointMergeArrow(anchorEl) {
    var box = byId("mergeContain").getBoundingClientRect();
    var btn = anchorEl.getBoundingClientRect();
    var arrow = byId("mergeArrow");
    var half = parseFloat(getComputedStyle(arrow).borderLeftWidth) || 16;
    arrow.style.right = Math.max(0, box.right - (btn.left + btn.width / 2) - half) + "px";
  }

  /** Open the merge box: from the playlist on screen (not the one the DJ plays from) into a new copy. */
  function openMerge(anchorEl) {
    ftapi.lookup.listNames(function (allPlaylists) {
      var src = byId("mergepicker"), dest = byId("mergepicker2");
      firetable.ui.fillPlaylistSelect(src, allPlaylists);
      firetable.ui.fillPlaylistSelect(dest, allPlaylists, [{ value: "-1", text: "Create New Copy" }]);
      var has = function (id) { return Array.prototype.some.call(src.options, function (o) { return o.value === String(id); }); };
      var me = ftapi.users[ftapi.uid];
      var source = [String(firetable.viewListID || firetable.ui.shownList() || ""), me && me.selectedList].filter(function (id) {
        return id != null && id !== "" && has(id);
      })[0];
      if (source != null) src.value = String(source);
      dest.value = "-1";
      show("mergeContain", true, "block");
      anchorEl.classList.add("on");
      pointMergeArrow(anchorEl);
    });
  }

  function toggleMerge(anchorEl) {
    if (shown(byId("mergeContain"))) closeMergeContain();
    else openMerge(anchorEl);
  }

  function bindMerge() {
    onClick("mergeLists", function () { toggleMerge(this); });
    onClick("startMerge", function () {
      var src = byId("mergepicker"), opt = src.options[src.selectedIndex];
      show("mergeSetup", false);
      show("mergeHappening", true, "block");
      firetable.actions.mergeLists(src.value, byId("mergepicker2").value, opt ? opt.getAttribute("data-name") : undefined);
    });
    onClick("mergeOK", closeMergeContain);
    // a click outside it, or Escape, closes it
    document.addEventListener("click", function (e) {
      // (by its own style, which show() sets: measuring it laid the whole page out on every click anywhere)
      if ((byId("mergeContain") || { style: {} }).style.display !== "block") return;
      if (e.target.closest && e.target.closest("#mergeContain, #mergeLists, #cr-listMenu")) return;
      closeMergeContain();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && shown(byId("mergeContain"))) closeMergeContain();
    });
  }

  // ── The playlist's ⋮ menu ──

  function removeDupes(id) {
    ftapi.actions.removeDuplicatesFromList(id, function (err, removed) {
      if (err) return firetable.ui.toast("Couldn't remove the duplicates. Try again in a moment.", "error");
      firetable.ui.toast(removed ? "Removed " + firetable.utilities.pluralize(removed, "duplicate", "duplicates") : "No duplicates in this playlist", "success");
    });
  }

  function checkBroken(id) {
    firetable.ui.toast("Checking " + (pickedName() || "the playlist") + " for broken tracks…", "notice");
    firetable.actions.checkBrokenTracks(id).then(function (r) {
      firetable.ui.toast(firetable.utilities.brokenSummary(r), "success");
    }, function (err) {
      firetable.ui.toast((err && err.message) || "The check didn't finish.", "error");
    });
  }

  var LIST_ACTS = {
    all: function () { firetable.actions.openPlaylistIndex(); },
    "new": enterCreateMode,
    "import": function () { firetable.importer.open(); },
    shuffle: function (id, btn) { firetable.actions.shuffleQueuePrompt(btn); },
    merge: function (id, btn) { toggleMerge(btn); },
    "delete": openDeletePrompt,
    rename: function (id) { firetable.actions.openRenameList(id); },
    dupes: removeDupes,
    "export": function (id) { firetable.actions.exportList(id, pickedName()); },
    check: checkBroken,
    share: function (id) { firetable.actions.shareList(id, pickedName()); }
  };

  function bindListMenu() {
    var menu = byId("cr-listMenu"), btn = byId("cr-listBtn");
    if (!menu || !btn) return;
    menu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      btn.classList.toggle("on", open);
      btn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      var builtIn = !picked() || picked() === "0";
      var del = menu.querySelector('[data-act="delete"]');
      if (del) {
        del.disabled = builtIn;
        if (builtIn) del.setAttribute("title", "This list can't be deleted"); else del.removeAttribute("title");
      }
      menu.style.visibility = "hidden";
      firetable.ui.positionPopover(btn, menu, byId("cr-listMenuArrow"), "bottom-end").then(function () {
        var first = menu.querySelector('[role="menuitem"]:not(:disabled)');
        if (first) first.focus();
      });
    });
    firetable.ui.menuArrows(menu, '[role="menuitem"]:not(:disabled), input');
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-act]");
      if (!item || !menu.contains(item)) return;
      var act = item.getAttribute("data-act");
      menu.hidePopover();
      if (LIST_ACTS[act]) LIST_ACTS[act](picked(), btn);
    });
  }

  // ── Find tracks, its Done, an empty list's buttons, and Rename's form ──

  function bindFind() {
    onClick("addToQueueBttn", firetable.ui.showSearchPanel);
    onClick("cancelqsearch", function () {
      firetable.ui.showQueuePanel();
      firetable.utilities.cancelSearchPreview();
    });
    byId("mainqueue").addEventListener("click", function (e) {
      if (e.target.closest(".q-emptyImport")) firetable.importer.open();
      else if (e.target.closest(".q-emptyFind")) byId("addToQueueBttn").click();
    });
    var rename = byId("cr-renameForm");
    if (!rename) return;
    rename.addEventListener("submit", function (e) {
      e.preventDefault();
      var box = byId("cr-renameBox"), input = byId("cr-renameInput");
      var name = input.value.trim();
      if (!name) return input.focus();
      box.close();
      Promise.resolve(firetable.actions.renameList(box.getAttribute("data-list"), name)).then(function () {
        firetable.ui.toast("Renamed to " + name, "success");
      }, function () {
        firetable.ui.toast("Couldn't rename the playlist. Try again in a moment.", "error");
      });
    });
  }

  /** Bind the playlist's own tools (once, from setupPlaylistEvents). */
  firetable.ui.setupListTools = function () {
    bindFind();
    bindCreate();
    bindDelete();
    bindAddMenu();
    bindMerge();
    bindListMenu();
  };
})();
