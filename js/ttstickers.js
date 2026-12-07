/**
 * ttstickers.js — the Turntable theme's laptop sticker builder: the lid's
 * colour, and up to MAX_STICKERS stickers (the room's art and emoji, js/ttlaptop.js)
 * dragged about the lid, turned by their gold corner, sized and stacked, from
 * the mouse, a finger or the keyboard. Saved at users/<uid>/ttLaptop (and on
 * this device), so the room sees them on your laptop.
 *
 * The theme (js/ttskin.js) hands it what it needs: create(deps) returns
 * build() (the dialog), bind() (its events) and open().
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttStickers = (function () {
  "use strict";

  // from create(): the theme's helpers, and the laptops' format (js/ttlaptop.js, loaded first)
  var $id = null, ms = null, store = null, hash = null, laptopOf = null, stickersHtml = null, stickerStyle = null, render = null;
  var STICKERS = null, EMOJI = null, LIDS = null, MAX_STICKERS = 0, keepOn = null, stringifyLaptop = null;

  /** The dialog, added to the page once (hidden until it's opened). */
  function build() {
    var lap = document.createElement("dialog");
    lap.id = "tt-laptopEdit";
    lap.setAttribute("aria-labelledby", "tt-lapTitle");
    lap.innerHTML = '<div class="tt-modal tt-lapModal">' +
      '<div class="tt-pickHead"><h2 id="tt-lapTitle">Laptop stickers</h2>' +
        '<button type="button" class="tt-pickClose" data-lap="cancel" aria-label="Close">' + ms("close") + "</button></div>" +
      '<div class="tt-lapBody">' +
        '<div class="tt-lapStage">' +
          // the stickers faintly past the lid's edge too (here only: the room sees them cut off), behind the lid
          '<div class="tt-laptop tt-lapBig" id="tt-lapBig"><div class="tt-lapGhost" id="tt-lapGhost" aria-hidden="true"></div><div class="tt-lid" id="tt-lapLid" role="group" aria-label="Your laptop\'s lid"></div>' +
            // the picked sticker's corner: drag it round to turn the sticker (outside the lid, so it's never cut off)
            '<span class="tt-lapTurn" id="tt-lapTurn" title="Drag to turn (Shift: in steps)" aria-hidden="true" hidden>' + ms("rotate_right") + "</span></div>" +
          '<div class="tt-lapTools" id="tt-lapTools" role="toolbar" aria-label="The sticker you picked">' +
            '<button type="button" data-lap="smaller" aria-label="Smaller" title="Smaller (-)">' + ms("remove") + "</button>" +
            '<button type="button" data-lap="bigger" aria-label="Bigger" title="Bigger (+)">' + ms("add") + "</button>" +
            '<button type="button" data-lap="front" aria-label="To the front" title="To the front">' + ms("flip_to_front") + "</button>" +
            '<button type="button" data-lap="remove" aria-label="Peel it off" title="Peel it off (Delete)">' + ms("delete") + "</button>" +
          "</div>" +
          '<p class="tt-lapHint" id="tt-lapHint">Drag stickers around the lid; drag the gold corner to turn one. Arrow keys move the one you picked, [ and ] turn it.</p>' +
        "</div>" +
        '<div class="tt-lapSide">' +
          '<h3>Lid</h3><div class="tt-lids" role="radiogroup" aria-label="Lid colour">' +
            LIDS.map(function (c) { return '<button type="button" role="radio" class="tt-lidPick" data-lid="' + c + '" aria-checked="false" aria-label="' + c + '" title="' + c + '"></button>'; }).join("") + "</div>" +
          '<h3>Stickers <span id="tt-lapCount"></span></h3>' +
          '<div class="tt-palette" role="group" aria-label="Add a sticker">' +
            STICKERS.map(function (id) { return '<button type="button" class="tt-palItem" data-add="' + id + '" aria-label="' + id + ' sticker"><span style="' + stickerStyle(id) + '"></span></button>'; }).join("") +
            EMOJI.map(function (e) { return '<button type="button" class="tt-palItem" data-add="e' + e + '" aria-label="Emoji sticker"><span style="' + stickerStyle("e" + e) + '"></span></button>'; }).join("") +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="tt-lapFoot"><button type="button" class="tt-ghost" data-lap="clear">' + ms("layers_clear") + "Peel them all off</button>" +
        '<span class="flexpacer"></span><button type="button" class="tt-ghost" data-lap="cancel">Cancel</button>' +
        '<button type="button" class="tt-yellow" data-lap="save">Save</button></div></div>';
    document.body.appendChild(lap);
  }

  var L = { draft: null, sel: -1, drag: null };

  function open() {
    L.draft = laptopOf(ftapi.uid);
    L.sel = -1;
    renderLaptop();
    var dlg = $id("tt-laptopEdit");
    if (!dlg.open) dlg.showModal();
  }

  function renderLaptop(focusSel) {
    var d = L.draft;
    $id("tt-lapBig").setAttribute("data-lid", d.lid);
    $id("tt-lapLid").innerHTML = stickersHtml(d, true);
    $id("tt-lapGhost").innerHTML = stickersHtml(d, false);
    document.querySelectorAll("#tt-laptopEdit .tt-lidPick").forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.lid === d.lid ? "true" : "false");
    });
    var sel = L.sel >= 0 ? $id("tt-lapLid").querySelector('[data-n="' + L.sel + '"]') : null;
    if (sel) sel.classList.add("on");
    $id("tt-lapTools").classList.toggle("tt-off", !sel);
    $id("tt-lapTools").querySelectorAll("button").forEach(function (b) { b.disabled = !sel; });
    $id("tt-lapCount").textContent = d.items.length + " of " + MAX_STICKERS;
    placeTurn();
    if (sel && focusSel) sel.focus();
  }

  /** The turning handle, at the picked sticker's top-right corner as it's turned. */
  function placeTurn() {
    var h = $id("tt-lapTurn"), it = L.draft && L.draft.items[L.sel], lid = $id("tt-lapLid");
    h.hidden = !it;
    if (!it) return;
    var w = lid.clientWidth, ht = lid.clientHeight;
    var half = w * 0.3 * (it.s / 100) / 2 + 4; // the sticker is 30% of the lid wide, square; past its outline
    var a = it.r * Math.PI / 180;
    // (half, -half) turned by r
    h.style.left = (lid.offsetLeft + it.x / 100 * w + half * Math.cos(a) + half * Math.sin(a)) + "px";
    h.style.top = (lid.offsetTop + it.y / 100 * ht + half * Math.sin(a) - half * Math.cos(a)) + "px";
  }

  function lapAct(what) {
    var d = L.draft, i = d.items[L.sel];
    if (what === "clear") { d.items = []; L.sel = -1; return renderLaptop(); }
    if (!i) return;
    if (what === "left") i.r = turnTo(i.r - 15);
    else if (what === "right") i.r = turnTo(i.r + 15);
    else if (what === "smaller") keepOn(Object.assign(i, { s: Math.max(40, i.s - 15) }));
    else if (what === "bigger") keepOn(Object.assign(i, { s: Math.min(160, i.s + 15) }));
    else if (what === "front") { d.items.splice(L.sel, 1); d.items.push(i); L.sel = d.items.length - 1; }
    else if (what === "remove") { d.items.splice(L.sel, 1); L.sel = -1; }
    renderLaptop(true);
  }

  /** An angle kept within -180..180 degrees (one turn either way). */
  function turnTo(r) { r = ((r + 180) % 360 + 360) % 360 - 180; return r; }

  function saveLaptop() {
    var str = stringifyLaptop(L.draft);
    store.set(STORAGE.ttLaptop, str);
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    if (me) me.ttLaptop = str;
    $id("tt-laptopEdit").close();
    render();
    if (!ftapi.uid) return;
    ftapi.db().ref("users/" + ftapi.uid + "/ttLaptop").set(str).then(function () {
      firetable.ui.toast("Your laptop's looking good.", "success");
    }).catch(function () {
      firetable.ui.toast("Your stickers show on this device. The room will see them once the site's database is updated.");
    });
  }

  function bind() {
    var dlg = $id("tt-laptopEdit"), lid = $id("tt-lapLid");
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) return dlg.close();
      var b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.add) {
        if (L.draft.items.length >= MAX_STICKERS) { firetable.ui.toast("That's a full lid: peel one off first."); return; }
        var n = L.draft.items.length;
        L.draft.items.push({ id: b.dataset.add, x: 30 + (hash(b.dataset.add + n) % 40), y: 30 + ((hash(b.dataset.add + n) >>> 6) % 40), r: (hash(b.dataset.add + n) >>> 12) % 31 - 15, s: 100 });
        L.sel = n;
        return renderLaptop();
      }
      if (b.dataset.lid) { L.draft.lid = b.dataset.lid; return renderLaptop(); }
      if (b.classList.contains("tt-sticker")) { L.sel = +b.dataset.n; return renderLaptop(true); }
      var a = b.dataset.lap;
      if (a === "save") return saveLaptop();
      if (a === "cancel") return dlg.close();
      if (a) lapAct(a);
    });
    bindDrag(lid);
    bindTurn(lid);
    bindKeys(lid);
  }

  /** Drag a sticker about the lid. */
  function bindDrag(lid) {
    lid.addEventListener("pointerdown", function (e) {
      var s = e.target.closest(".tt-sticker");
      if (!s) return;
      L.sel = +s.dataset.n;
      var r = lid.getBoundingClientRect(), it = L.draft.items[L.sel];
      L.drag = { id: e.pointerId, r: r, dx: e.clientX - (r.left + it.x / 100 * r.width), dy: e.clientY - (r.top + it.y / 100 * r.height), el: s };
      try { s.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that's already gone: the lid still gets the moves */ }
      lid.querySelectorAll(".tt-sticker.on").forEach(function (o) { o.classList.remove("on"); });
      s.classList.add("on");
      $id("tt-lapTools").classList.remove("tt-off");
      $id("tt-lapTools").querySelectorAll("button").forEach(function (b) { b.disabled = false; });
      placeTurn();
      e.preventDefault();
    });
    lid.addEventListener("pointermove", function (e) {
      if (!L.drag || e.pointerId !== L.drag.id) return;
      var r = L.drag.r, it = L.draft.items[L.sel];
      it.x = (e.clientX - L.drag.dx - r.left) / r.width * 100;
      it.y = (e.clientY - L.drag.dy - r.top) / r.height * 100;
      keepOn(it); // off the edge if you like, so long as some of it stays on
      [L.drag.el, $id("tt-lapGhost").children[L.sel]].forEach(function (el) {
        if (el) { el.style.left = it.x + "%"; el.style.top = it.y + "%"; }
      });
      placeTurn();
    });
    var drop = function () { if (L.drag) { L.drag = null; renderLaptop(true); } };
    lid.addEventListener("pointerup", drop);
    lid.addEventListener("pointercancel", drop);
  }

  /** Turn the picked sticker by its corner: the angle the pointer moves round its middle. */
  function bindTurn(lid) {
    var turn = $id("tt-lapTurn"), T = null;
    var angle = function (e) { return Math.atan2(e.clientY - T.cy, e.clientX - T.cx) * 180 / Math.PI; };
    turn.addEventListener("pointerdown", function (e) {
      var it = L.draft.items[L.sel];
      if (!it) return;
      var r = lid.getBoundingClientRect();
      T = { id: e.pointerId, cx: r.left + it.x / 100 * r.width, cy: r.top + it.y / 100 * r.height, r0: it.r };
      T.a0 = angle(e);
      try { turn.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that's already gone: the moves still come here */ }
      turn.classList.add("on");
      e.preventDefault();
    });
    turn.addEventListener("pointermove", function (e) {
      if (!T || e.pointerId !== T.id) return;
      var it = L.draft.items[L.sel], r = T.r0 + angle(e) - T.a0;
      it.r = turnTo(e.shiftKey ? Math.round(r / 15) * 15 : Math.round(r));
      [lid.querySelector('[data-n="' + L.sel + '"]'), $id("tt-lapGhost").children[L.sel]].forEach(function (el) {
        if (el) el.style.setProperty("--r", it.r + "deg");
      });
      placeTurn();
    });
    var stopTurn = function () { if (T) { T = null; turn.classList.remove("on"); renderLaptop(true); } };
    turn.addEventListener("pointerup", stopTurn);
    turn.addEventListener("pointercancel", stopTurn);
  }

  /** The picked sticker from the keyboard: arrows move it, [ ] turn it, - + size it, Delete peels it off. */
  function bindKeys(lid) {
    lid.addEventListener("keydown", function (e) {
      if (!e.target.closest(".tt-sticker") || L.sel < 0) return;
      var it = L.draft.items[L.sel], step = e.shiftKey ? 8 : 2, k = e.key;
      if (k === "ArrowLeft") keepOn(Object.assign(it, { x: it.x - step }));
      else if (k === "ArrowRight") keepOn(Object.assign(it, { x: it.x + step }));
      else if (k === "ArrowUp") keepOn(Object.assign(it, { y: it.y - step }));
      else if (k === "ArrowDown") keepOn(Object.assign(it, { y: it.y + step }));
      else if (k === "[") return lapAct("left");
      else if (k === "]") return lapAct("right");
      else if (k === "-" || k === "_") return lapAct("smaller");
      else if (k === "+" || k === "=") return lapAct("bigger");
      else if (k === "Delete" || k === "Backspace") { e.preventDefault(); return lapAct("remove"); }
      else return;
      e.preventDefault();
      renderLaptop(true);
    });
  }

  /**
   * @param {Object} deps - from the theme: $id, ms, store, hash, laptopOf,
   *   stickersHtml, stickerStyle, render (the room, drawn again)
   */
  function create(deps) {
    $id = deps.$id; ms = deps.ms; store = deps.store; hash = deps.hash;
    laptopOf = deps.laptopOf; stickersHtml = deps.stickersHtml; stickerStyle = deps.stickerStyle; render = deps.render;
    var LAP = firetable.ttLaptop;
    STICKERS = LAP.STICKERS; EMOJI = LAP.EMOJI; LIDS = LAP.LIDS; MAX_STICKERS = LAP.MAX_STICKERS;
    keepOn = LAP.keepOn; stringifyLaptop = LAP.stringify;
    return { build: build, bind: bind, open: open };
  }

  return { create: create };
})();
