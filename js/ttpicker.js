/**
 * ttpicker.js — the Turntable theme's avatar picker: a tab for each tier that
 * can be worn now (js/ttavatars.js: the seasonal ones in their months,
 * Supermod for supermods), pages of 16 (one picture a page, img/tt/pick/,
 * tools/tt-avatars.py), and the Cat tab, deepcut's cat maker, for DJs with
 * the plays (js/ttcat.js).
 *
 * The theme (js/ttskin.js) hands it what it needs: create(deps) returns
 * build(), open(required), render() and isOpen().
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttPicker = (function () {
  "use strict";

  var PAGE = 16;
  var CAT_TAB = { id: "cat", label: "Cat" };

  // from create(), once everything is loaded (js/lazy.js loads these side by side): who wears
  // what (js/ttavatars.js), the cat (js/ttcat.js), and the theme's state (byId, tiers, pick) and helpers
  var AV = null, CAT = null, d = null, S = null, $id = null, ms = null;

  function build() {
    var dlg = document.createElement("dialog");
    dlg.id = "tt-picker";
    dlg.setAttribute("aria-labelledby", "tt-pickTitle");
    dlg.innerHTML = '<div class="tt-modal tt-pickModal">' +
      '<div class="tt-pickHead"><h2 id="tt-pickTitle">Choose your avatar</h2>' +
        '<button type="button" class="tt-pickClose" id="tt-pickClose" aria-label="Close">' + ms("close") + "</button></div>" +
      '<div class="tt-pickBody">' +
        '<p class="tt-pickHello" id="tt-pickHello"></p>' +
        '<div class="tt-pickTiers" id="tt-pickTiers" role="tablist" aria-label="Avatars"></div>' +
        '<div class="tt-pickGrid" id="tt-pickGrid" role="listbox" aria-label="Avatars"></div>' +
        '<div class="tt-pickCat" id="tt-pickCat" hidden></div>' +
        '<div class="tt-pickNav" id="tt-pickNav">' +
          '<button type="button" class="tt-pickArrow" id="tt-pickPrev" aria-label="Previous page">' + ms("chevron_left") + "</button>" +
          '<div class="tt-pickDots" id="tt-pickDots"></div>' +
          '<button type="button" class="tt-pickArrow" id="tt-pickNext" aria-label="Next page">' + ms("chevron_right") + "</button>" +
        "</div>" +
        '<div class="tt-pickFoot"><button type="button" class="tt-ghost" id="tt-pickLeave">' + ms("logout") + "Back to Live</button>" +
          '<button type="button" class="tt-ghost" id="tt-pickRandom">' + ms("casino") + "Surprise me</button></div>" +
      "</div></div>";
    document.body.appendChild(dlg);
    bind(dlg);
  }

  function me() { return ftapi.uid && ftapi.users && ftapi.users[ftapi.uid]; }
  /** The Cat tab: for a member with the plays. */
  function catOpen() {
    var u = me();
    return !!ftapi.uid && CAT.ready() && CAT.eligible(ftapi.uid, u && u.username) === true;
  }
  function tiers() { return AV.openTiers(d.amSupermod()).concat(catOpen() ? [CAT_TAB] : []); }
  function tierOpen(id) { return tiers().some(function (t) { return t.id === id; }); }

  function open(required) {
    var dlg = $id("tt-picker");
    var mine = d.myAvatar();
    var a = mine && S.byId[mine];
    if (mine === CAT.ID && catOpen()) S.pick.tier = "cat";
    else if (a && d.wearable(mine, d.amSupermod())) { S.pick.tier = a.t; S.pick.page = Math.floor(S.tiers[a.t].indexOf(mine) / PAGE); }
    else if (!tierOpen(S.pick.tier)) { S.pick.tier = "classic"; S.pick.page = 0; }
    S.pick.catDrawn = false;
    dlg.classList.toggle("tt-required", !!required);
    $id("tt-pickClose").hidden = !!required;
    render();
    if (!dlg.open) dlg.showModal();
    var sel = dlg.querySelector(".tt-pickCell[aria-selected=true]") || dlg.querySelector(".tt-pickCell, .tt-catArrow");
    if (sel) sel.focus();
  }

  function hello() {
    var u = me(), mine = d.myAvatar();
    var resting = mine && mine !== CAT.ID && !d.wearable(mine, d.amSupermod()) && AV.season(S.byId[mine].t);
    var cat = S.pick.tier === "cat";
    $id("tt-pickHello").innerHTML = (u && u.username ? "<b>" + d.esc(u.username) + "</b>, " + (cat ? "build" : "pick") : (cat ? "Build" : "Pick")) +
      (cat ? " your own cat: more than " + CAT.PLAYS.toLocaleString() + " plays here unlocked it." : " the avatar you'll stand on the floor as.") +
      (resting ? " Yours comes back in " + d.esc(resting) + "; until then you stand as a classic." : "") +
      (ftapi.uid ? "" : " Log in and the room sees it too.");
  }

  function render() {
    if (S.pick.tier === "cat" && !catOpen()) S.pick.tier = "classic";
    hello();
    // the tabs that can be picked from now
    var tabs = tiers().map(function (t) {
      var on = t.id === S.pick.tier;
      return '<button type="button" role="tab" class="tt-pickTier' + (on ? " on" : "") + '" data-tier="' + t.id + '" aria-selected="' + on + '">' + t.label + "</button>";
    }).join("");
    if ($id("tt-pickTiers").innerHTML !== tabs) $id("tt-pickTiers").innerHTML = tabs;
    var cat = S.pick.tier === "cat";
    $id("tt-pickGrid").hidden = $id("tt-pickNav").hidden = cat;
    $id("tt-pickCat").hidden = !cat;
    if (cat) return renderCat();
    S.pick.catDrawn = false;
    renderGrid();
  }

  /** The cat maker: built once a visit to the tab (the draft is kept while it's open). */
  function renderCat() {
    if (S.pick.catDrawn) return;
    S.pick.catDrawn = true;
    $id("tt-pickCat").innerHTML = CAT.makerHtml();
    CAT.drawMaker();
  }

  function renderGrid() {
    var ids = S.tiers[S.pick.tier] || [], mine = d.myAvatar();
    var pages = Math.max(1, Math.ceil(ids.length / PAGE));
    S.pick.page = Math.max(0, Math.min(pages - 1, S.pick.page));
    var start = S.pick.page * PAGE;
    var atlas = "img/tt/pick/" + S.pick.tier + "-" + S.pick.page + ".webp" + d.listVersion();
    $id("tt-pickGrid").innerHTML = ids.slice(start, start + PAGE).map(function (id, k) {
      return '<button type="button" role="option" class="tt-pickCell" data-av="' + id + '" aria-selected="' + (id === mine) + '" aria-label="Avatar ' + (start + k + 1) + '" tabindex="' + (id === mine || (!mine && k === 0) ? 0 : -1) + '">' +
        '<span class="tt-pickFig" style="background-image:url(' + atlas + ");background-position:" + (k * 100 / (PAGE - 1)).toFixed(4) + '% 0"></span></button>';
    }).join("");
    // the next page is ready before it's asked for
    if (S.pick.page + 1 < pages) new Image().src = "img/tt/pick/" + S.pick.tier + "-" + (S.pick.page + 1) + ".webp" + d.listVersion();
    var dots = "";
    for (var p = 0; p < pages; p++) dots += '<button type="button" class="tt-dot' + (p === S.pick.page ? " on" : "") + '" data-page="' + p + '" aria-label="Page ' + (p + 1) + '"' + (p === S.pick.page ? ' aria-current="page"' : "") + "></button>";
    $id("tt-pickDots").innerHTML = dots;
    $id("tt-pickPrev").disabled = S.pick.page === 0;
    $id("tt-pickNext").disabled = S.pick.page >= pages - 1;
  }

  function choose(id) {
    if (id !== CAT.ID && !d.wearable(id, d.amSupermod())) return;
    d.saveAvatar(id);
    var dlg = $id("tt-picker");
    if (dlg.open) dlg.close();
    firetable.ui.toast(id === CAT.ID ? "Your cat is on the floor. Hit Awesome when you like a song!" : "You're on the floor. Hit Awesome when you like a song!", "success");
  }

  function surprise() {
    if (S.pick.tier === "cat") return CAT.shuffle();
    var all = [].concat.apply([], AV.openTiers(d.amSupermod()).map(function (t) { return S.tiers[t.id] || []; }));
    choose(all[Math.floor(Math.random() * all.length)]);
  }

  function bind(dlg) {
    dlg.addEventListener("click", function (e) {
      var t = e.target, b;
      if (t === dlg) { if (!dlg.classList.contains("tt-required") || d.myAvatar()) dlg.close(); return; }
      if ((b = t.closest(".tt-pickCell"))) return choose(b.dataset.av);
      if ((b = t.closest(".tt-pickTier"))) { S.pick.tier = b.dataset.tier; S.pick.page = 0; render(); return; }
      if ((b = t.closest(".tt-dot"))) { S.pick.page = +b.dataset.page; render(); return; }
      if ((b = t.closest(".tt-catArrow"))) return CAT.step(b.dataset.cat, +b.dataset.step);
      if (t.closest("#tt-catSave")) { CAT.save(); return choose(CAT.ID); }
      if (t.closest("#tt-pickPrev")) { S.pick.page--; render(); return; }
      if (t.closest("#tt-pickNext")) { S.pick.page++; render(); return; }
      if (t.closest("#tt-pickClose")) return dlg.close();
      if (t.closest("#tt-pickLeave")) { dlg.close(); return d.leave(); }
      if (t.closest("#tt-pickRandom")) return surprise();
    });
    dlg.addEventListener("keydown", walk);
    // the first time, there's no leaving without an avatar (or leaving the theme)
    dlg.addEventListener("cancel", function (e) {
      if (dlg.classList.contains("tt-required") && !d.myAvatar()) e.preventDefault();
    });
  }

  // arrows walk the grid (and turn the page at its edges), Enter picks
  function walk(e) {
    var dlg = $id("tt-picker");
    var cell = e.target.closest && e.target.closest(".tt-pickCell");
    if (!cell) return;
    var cells = Array.prototype.slice.call(dlg.querySelectorAll(".tt-pickCell"));
    var i = cells.indexOf(cell), to = null;
    if (e.key === "ArrowRight") to = i + 1;
    else if (e.key === "ArrowLeft") to = i - 1;
    else if (e.key === "ArrowDown") to = i + 4;
    else if (e.key === "ArrowUp") to = i - 4;
    else return;
    e.preventDefault();
    if (to >= cells.length || to < 0) {
      var pages = Math.ceil((S.tiers[S.pick.tier] || []).length / PAGE);
      var np = S.pick.page + (to < 0 ? -1 : 1);
      if (np < 0 || np >= pages) return;
      S.pick.page = np;
      render();
      cells = dlg.querySelectorAll(".tt-pickCell");
      to = to < 0 ? cells.length - 1 : 0;
    }
    cells.forEach(function (c, k) { c.tabIndex = k === to ? 0 : -1; });
    cells[to].focus();
  }

  /**
   * @param {object} deps - from the theme: S (its state: byId, tiers, pick), $id, esc, ms,
   *   listVersion, myAvatar, wearable, amSupermod, saveAvatar, leave
   */
  function create(deps) {
    AV = firetable.ttAvatars; CAT = firetable.ttCat;
    d = deps; S = d.S; $id = d.$id; ms = d.ms;
    return {
      build: build, open: open, render: render,
      isOpen: function () { var dlg = $id("tt-picker"); return !!(dlg && dlg.open); }
    };
  }

  return { create: create, PAGE: PAGE };
})();
