/**
 * queue-select.js — the playlist's Sort and Select several.
 *
 * - Sort (#cr-sort): view only. The list is shown by artist or title; the
 *   play order isn't touched, and dragging is off until it's back.
 * - Select several (#cr-select): tick songs (Shift takes the rows between),
 *   then Top, Bottom, Copy to… or Delete them together (#cr-bulk). Dragging
 *   is off meanwhile; Escape ends it.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), queue-rows.js
 *   (renderQueue), steal-picker.js (openStealPicker), ui.js
 *   (positionPopover, toast)
 */

firetable.actions = firetable.actions || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var list = function () { return byId("mainqueue"); };
  var shownRows = function () { return Array.prototype.slice.call(document.querySelectorAll("#mainqueue .pvbar:not(.ft-filtered)")); };
  var SORT_NAMES = { order: "Your order", artist: "Artist", title: "Title" };
  var lastPicked = null;

  /** Show the list in play order, or by artist or title (view only). */
  function setSort(by) {
    by = SORT_NAMES[by] ? by : "order";
    var changed = by !== firetable.queueSort, sorted = by !== "order";
    firetable.queueSort = by;
    var radio = document.querySelector('input[name="cr-sortBy"][value="' + by + '"]');
    if (radio) radio.checked = true;
    if (list()) list().classList.toggle("cr-sorted", sorted);
    var bar = byId("cr-sortBar"), text = byId("cr-sortBarText"), btn = byId("cr-sort"), tip = byId("tip-cr-sort");
    if (bar) bar.hidden = !sorted;
    if (text) text.textContent = sorted ? "Showing by " + SORT_NAMES[by].toLowerCase() + ". Your play order hasn't changed." : "";
    if (btn) {
      btn.classList.toggle("is-on", sorted);
      btn.setAttribute("aria-label", "Sort: " + SORT_NAMES[by]);
    }
    if (tip) tip.textContent = sorted ? "Sort: " + SORT_NAMES[by] : "Sort";
    if (changed && firetable.queue) {
      firetable._queueShownList = null; // draw it fresh, from the top
      var scroller = byId("queuelist");
      if (scroller) scroller.scrollTop = 0;
      firetable.ui.renderQueue(firetable.queue, firetable._queueList);
    }
  }
  firetable.actions.setQueueSort = setSort;

  function bindSort() {
    var menu = byId("cr-sortMenu"), btn = byId("cr-sort"), back = byId("cr-sortBack");
    document.addEventListener("change", function (e) {
      if (!e.target.matches || !e.target.matches('input[name="cr-sortBy"]')) return;
      setSort(e.target.value);
      if (menu && menu.matches(":popover-open")) menu.hidePopover();
    });
    if (back) {
      back.addEventListener("click", function () {
        setSort("order");
        if (btn) btn.focus();
      });
    }
    if (!menu || !btn) return;
    menu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      btn.classList.toggle("on", open);
      btn.setAttribute("aria-expanded", String(open));
      if (!open) return;
      menu.style.visibility = "hidden";
      firetable.ui.positionPopover(btn, menu, byId("cr-sortArrow"), "bottom-end").then(function () {
        var on = menu.querySelector("input:checked") || menu.querySelector("input");
        if (on) on.focus();
      });
    });
  }

  // ── Select several ──

  /** The ticked songs' keys, in play order. */
  function pickedKeys() {
    var sel = firetable.queueSel || {};
    return Object.keys(firetable.queue || {}).filter(function (k) { return sel[k]; });
  }
  function resetDelete() {
    var b = byId("cr-bulkDelete");
    if (!b) return;
    b.classList.remove("confirming");
    var words = b.querySelector("span");
    if (words) words.textContent = "Delete";
  }
  /** The bar: how many are ticked, Select all's box, and the buttons on or off. */
  function renderBulk() {
    var n = pickedKeys().length, shown = shownRows().length;
    var count = byId("cr-bulkCount"), all = byId("cr-bulkAll");
    if (count) count.textContent = n + " selected";
    if (all) {
      all.checked = n > 0 && n >= shown;
      all.indeterminate = n > 0 && n < shown;
    }
    ["cr-bulkTop", "cr-bulkBottom", "cr-bulkCopy", "cr-bulkDelete"].forEach(function (id) { var b = byId(id); if (b) b.disabled = !n; });
    resetDelete();
  }
  function setPicked(row, on) {
    var key = row.getAttribute("data-key");
    firetable.queueSel = firetable.queueSel || {};
    if (on) firetable.queueSel[key] = true; else delete firetable.queueSel[key];
    row.classList.toggle("is-picked", on);
    var box = row.querySelector(".q-check");
    if (box) box.checked = on;
  }
  function setSelecting(on) {
    var bulk = byId("cr-bulk"), btn = byId("cr-select");
    if (list()) list().classList.toggle("cr-selecting", on);
    if (bulk) bulk.hidden = !on;
    if (btn) {
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
    if (!on) {
      firetable.queueSel = {};
      document.querySelectorAll("#mainqueue .pvbar.is-picked").forEach(function (r) { setPicked(r, false); });
    }
    lastPicked = null;
    renderBulk();
  }
  firetable.actions.clearQueueSelection = function () { setSelecting(false); };
  firetable.actions.setQueueSelecting = setSelecting;

  /** A tick, or a tap on the row anywhere but a button; Shift takes the rows between. */
  function pickRow(e) {
    var row = e.target.closest(".pvbar");
    if (!row || !list().classList.contains("cr-selecting")) return;
    var onBox = e.target.matches(".q-check");
    if (!onBox && e.target.closest("button, a, input, label")) return;
    var on = onBox ? e.target.checked : !row.classList.contains("is-picked");
    if (e.shiftKey && lastPicked && lastPicked.isConnected) {
      var rows = shownRows();
      var a = rows.indexOf(lastPicked), b = rows.indexOf(row);
      if (a > -1 && b > -1) rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (r) { setPicked(r, on); });
    }
    setPicked(row, on);
    lastPicked = row;
    renderBulk();
  }

  /** Move the ticked songs to the top or the bottom; they stay ticked, under their new keys. */
  function bulkMove(where) {
    var keys = pickedKeys();
    if (!keys.length) return;
    ftapi.actions.moveTracks(keys, where, firetable.preview, function (changePV) {
      if (changePV) firetable.preview = changePV;
    }, function (err, moves) {
      if (err || !moves) return;
      var next = {};
      keys.forEach(function (k) { if (moves[k]) next[moves[k]] = true; });
      firetable.queueSel = next;
      document.querySelectorAll("#mainqueue .pvbar").forEach(function (r) { setPicked(r, !!next[r.getAttribute("data-key")]); });
      renderBulk(); // no toast: the rows move in view, and a toast would cover this bar
    });
  }

  /** Copy the ticked songs to another playlist (the add-to-playlist picker). */
  function bulkCopy(btn) {
    var tracks = firetable.queue || {};
    var many = pickedKeys().map(function (k) {
      var t = tracks[k];
      return { cid: t.cid, type: t.type, title: firetable.utilities.decodeEntities(t.name || ""), img: t.img || "", url: t.url || "" };
    });
    if (many.length) firetable.actions.openStealPicker(btn, { many: many }, "top");
  }

  /** Delete the ticked songs: the first press asks, the second deletes (with Undo). */
  function bulkDelete(btn) {
    var keys = pickedKeys();
    if (!keys.length) return;
    if (!btn.classList.contains("confirming")) {
      btn.classList.add("confirming");
      btn.querySelector("span").textContent = "Delete " + keys.length + (keys.length === 1 ? " song?" : " songs?");
      return;
    }
    resetDelete();
    var ref = ftapi.queueRef;
    ftapi.actions.removeTracks(keys).then(function (gone) {
      firetable.queueSel = {};
      renderBulk();
      if (!gone.length) return;
      firetable.ui.toast("Deleted " + gone.length + (gone.length === 1 ? " song." : " songs."), "success", { action: { label: "Undo", fn: function () {
        ftapi.actions.restoreTracks(ref, gone, function (err) {
          if (err) firetable.ui.toast("Couldn't put them back. Try again in a moment.", "error");
        });
      } } });
    }, function (err) {
      console.error("[firetable] deleting songs failed:", err);
      firetable.ui.toast("Couldn't delete those songs. Try again in a moment.", "error");
    });
  }

  /** Escape ends selecting, from the list or its bar (not from a menu or dialog). */
  function escapeEnds(e) {
    if (e.key !== "Escape" || !list() || !list().classList.contains("cr-selecting")) return;
    if (document.querySelector(":popover-open, dialog[open]")) return;
    var t = e.target;
    if (t === document.body || (t.closest && t.closest("#queuelist, #queueControls, #cr-bulk"))) setSelecting(false);
  }

  function bindSelect() {
    var on = function (id, fn) { var el = byId(id); if (el) el.addEventListener("click", function () { fn(this); }); };
    on("cr-select", function () { setSelecting(!list().classList.contains("cr-selecting")); });
    on("cr-bulkDone", function () {
      setSelecting(false);
      var btn = byId("cr-select");
      if (btn) btn.focus();
    });
    list().addEventListener("click", pickRow);
    var all = byId("cr-bulkAll");
    if (all) {
      all.addEventListener("change", function () {
        var checked = this.checked;
        shownRows().forEach(function (r) { setPicked(r, checked); });
        renderBulk();
      });
    }
    on("cr-bulkTop", function () { bulkMove("top"); });
    on("cr-bulkBottom", function () { bulkMove("bottom"); });
    on("cr-bulkCopy", bulkCopy);
    on("cr-bulkDelete", bulkDelete);
    var bulk = byId("cr-bulk");
    // any other button takes back Delete's "are you sure"
    if (bulk) bulk.addEventListener("click", function (e) { if (e.target.closest("button:not(#cr-bulkDelete)")) resetDelete(); });
    document.addEventListener("keydown", escapeEnds);
  }

  /** Bind Sort and Select several (once, from setupPlaylistEvents). */
  firetable.ui.setupQueueSelect = function () {
    bindSort();
    setSort("order");
    bindSelect();
    setSelecting(false);
  };
})();
