/**
 * ttpicker.js — the Turntable theme's avatar picker: a tab for each tier that
 * can be worn now (js/ttavatars.js: the seasonal ones in their months,
 * Supermod for supermods), every avatar of it in one wall that scrolls, and
 * the Make a cat tab, deepcut's cat maker, for DJs with the plays (js/ttcat.js).
 *
 * Picking one only tries it on: it dances at the top (at the side on a wide
 * screen) until "Wear this one" puts it on. On a wide screen the picker keeps
 * to the right of the video, so it isn't covered.
 *
 * The wall's pictures come 16 in one (img/tt/pick/, tools/tt-avatars.py), each
 * as it scrolls into view: Specials is 452 avatars, and none is loaded unseen.
 *
 * The theme (js/ttskin.js) hands it what it needs: create(deps) returns
 * build(), open(required), render() and isOpen().
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttPicker = (function () {
  "use strict";

  var SHEET = 16; // avatars in one picture
  var CAT_TAB = { id: "cat", label: "Make a cat" };

  // from create(), once everything is loaded (js/lazy.js loads these side by side): who wears
  // what (js/ttavatars.js), the cat (js/ttcat.js), and the theme's state (byId, tiers, pick) and helpers
  var AV = null, CAT = null, d = null, S = null, $id = null, ms = null;
  var seen = null; // loads the wall's pictures as they come into view

  function build() {
    var dlg = document.createElement("dialog");
    dlg.id = "tt-picker";
    dlg.setAttribute("aria-labelledby", "tt-pickTitle");
    dlg.innerHTML = '<div class="tt-modal tt-pickModal">' +
      '<div class="tt-pickHead"><h2 id="tt-pickTitle">Choose your avatar</h2>' +
        '<button type="button" class="tt-pickClose" id="tt-pickClose" aria-label="Close">' + ms("close") + "</button></div>" +
      '<div class="tt-pickBody">' +
        '<div class="tt-look" id="tt-look" aria-hidden="true"></div>' +
        '<p class="tt-pickHello" id="tt-pickHello"></p>' +
        '<div class="tt-pickTiers" id="tt-pickTiers" role="tablist" aria-label="Avatars"></div>' +
        '<div class="tt-pickGrid" id="tt-pickGrid" role="listbox" aria-label="Avatars"></div>' +
        '<div class="tt-pickCat" id="tt-pickCat" hidden></div>' +
        '<div class="tt-pickFoot"><button type="button" class="tt-ghost" id="tt-pickLeave">' + ms("logout") + "Back to Live</button>" +
          '<button type="button" class="tt-ghost" id="tt-pickRandom">' + ms("casino") + "Surprise me</button>" +
          '<button type="button" class="tt-yellow" id="tt-pickWear">Wear this one</button></div>' +
      "</div></div>";
    document.body.appendChild(dlg);
    bind(dlg);
  }

  function me() { return ftapi.uid && ftapi.users && ftapi.users[ftapi.uid]; }
  /** The cat's tab: for a member with the plays. */
  function catOpen() {
    var u = me();
    return !!ftapi.uid && CAT.ready() && CAT.eligible(ftapi.uid, u && u.username) === true;
  }
  function tiers() { return AV.openTiers(d.amSupermod()).concat(catOpen() ? [CAT_TAB] : []); }
  function tierOpen(id) { return tiers().some(function (t) { return t.id === id; }); }

  /** Opens on what you wear; someone who hasn't picked (or whose pick is resting) on what they stand as. */
  function open(required) {
    var dlg = $id("tt-picker"), mine = d.myAvatar();
    var a = S.byId[mine] && d.wearable(mine, d.amSupermod()) ? S.byId[mine] : S.byId[d.standing()];
    if (mine === CAT.ID && catOpen()) S.pick.tier = "cat";
    else if (a) S.pick.tier = a.t;
    else if (!tierOpen(S.pick.tier)) S.pick.tier = "classic";
    S.pick.id = a ? a.id : S.tiers.classic[0];
    S.pick.wall = null;
    S.pick.catDrawn = false;
    dlg.classList.toggle("tt-required", !!required);
    $id("tt-pickClose").hidden = !!required;
    clearOfVideo();
    if (!dlg.open) dlg.showModal();
    render();
    var sel = dlg.querySelector(".tt-pickCell[tabindex='0']") || dlg.querySelector(".tt-pickCell, .tt-catArrow");
    if (sel) sel.focus();
  }

  /** Where the video ends, for css/ttskin.css to keep the picker beside it; 0 when there's no room for both. */
  function clearOfVideo() {
    var end = $id("screenBox") ? $id("screenBox").getBoundingClientRect().right : 0;
    $id("tt-picker").style.setProperty("--tt-video", (window.innerWidth - end >= 700 ? Math.max(0, end) : 0).toFixed(0) + "px");
  }

  function hello() {
    var u = me(), mine = d.myAvatar();
    var resting = mine && mine !== CAT.ID && !d.wearable(mine, d.amSupermod()) && AV.season(S.byId[mine].t);
    var cat = S.pick.tier === "cat";
    var html = (u && u.username ? "<b>" + d.esc(u.username) + "</b>, " + (cat ? "build" : "pick") : (cat ? "Build" : "Pick")) +
      (cat ? " your own cat: more than " + CAT.PLAYS.toLocaleString() + " plays here unlocked it." : " the avatar you'll stand on the floor as.") +
      (resting ? " Yours comes back in " + d.esc(resting) + "; until then you stand as a classic." : "") +
      (ftapi.uid ? "" : " Log in and the room sees it too.");
    if ($id("tt-pickHello").innerHTML !== html) $id("tt-pickHello").innerHTML = html;
  }

  /** Drawn again when the room changes too, so only what changed is touched (the wall stays where it's scrolled). */
  function render() {
    if (!tierOpen(S.pick.tier)) S.pick.tier = "classic";
    hello();
    // the tabs that can be picked from now
    var tabs = tiers().map(function (t) {
      var on = t.id === S.pick.tier;
      return '<button type="button" role="tab" class="tt-pickTier' + (on ? " on" : "") + '" data-tier="' + t.id + '" aria-selected="' + on + '">' + t.label + "</button>";
    }).join("");
    if ($id("tt-pickTiers").innerHTML !== tabs) $id("tt-pickTiers").innerHTML = tabs;
    var cat = S.pick.tier === "cat";
    $id("tt-pickGrid").hidden = cat;
    $id("tt-pickCat").hidden = !cat;
    if (cat) renderCat(); else { S.pick.catDrawn = false; renderWall(); }
    look();
  }

  /** The cat maker: built once a visit to the tab (the draft is kept while it's open). */
  function renderCat() {
    if (S.pick.catDrawn) return;
    S.pick.catDrawn = true;
    $id("tt-pickCat").innerHTML = CAT.makerHtml();
    var box = $id("tt-look");
    box.dataset.av = "maker";
    box.replaceChildren(CAT.makerFigure());
    scaleLook(box.firstChild);
    CAT.drawMaker();
  }

  /** The one being tried on, dancing, and whether there's anything to put on. */
  function look() {
    var box = $id("tt-look"), id = S.pick.id;
    if (S.pick.tier !== "cat" && box.dataset.av !== id) {
      box.dataset.av = id;
      box.replaceChildren(d.figure(id, "f"));
      scaleLook(box.firstChild);
    }
    $id("tt-pickWear").disabled = S.pick.tier === "cat"
      ? d.myAvatar() === CAT.ID && !!CAT.mine() && CAT.draft() === CAT.stringify(CAT.mine())
      : d.myAvatar() === id;
  }
  /** As big as its box takes, with room for the bob. */
  function scaleLook(fig) {
    var box = $id("tt-look");
    var w = parseFloat(fig.style.getPropertyValue("--w")), h = parseFloat(fig.style.getPropertyValue("--h"));
    fig.style.setProperty("--k", Math.min(1.25, 212 / w, (box.clientHeight - 12) / h).toFixed(3));
  }

  function renderWall() {
    var grid = $id("tt-pickGrid"), ids = S.tiers[S.pick.tier] || [];
    if (S.pick.wall !== S.pick.tier) {
      S.pick.wall = S.pick.tier;
      grid.innerHTML = ids.map(function (id, k) {
        return '<button type="button" role="option" class="tt-pickCell" data-av="' + id + '" data-k="' + k + '" aria-label="Avatar ' + (k + 1) + '"><span class="tt-pickFig"></span></button>';
      }).join("");
      grid.scrollTop = 0;
      loadAsSeen(grid);
    }
    var at = ids.indexOf(S.pick.id);
    Array.prototype.forEach.call(grid.children, function (c, k) {
      c.setAttribute("aria-selected", k === at ? "true" : "false");
      if (!grid.contains(document.activeElement)) c.tabIndex = k === Math.max(0, at) ? 0 : -1;
    });
    if (S.pick.show !== false && at > 0) grid.children[at].scrollIntoView({ block: "nearest" });
    S.pick.show = false;
  }

  /** Each picture of 16 when the first of its avatars comes near (one asked for shows in all of its cells). */
  function loadAsSeen(grid) {
    if (seen) seen.disconnect();
    var tier = S.pick.tier, asked = {};
    seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var n = Math.floor(+e.target.dataset.k / SHEET);
        if (!e.isIntersecting || asked[n]) return;
        asked[n] = true;
        for (var k = n * SHEET; k < (n + 1) * SHEET && grid.children[k]; k++) {
          seen.unobserve(grid.children[k]);
          var st = grid.children[k].firstChild.style;
          st.backgroundImage = "url(img/tt/pick/" + tier + "-" + n + ".webp" + d.listVersion() + ")";
          st.backgroundPosition = ((k % SHEET) * 100 / (SHEET - 1)).toFixed(4) + "% 0";
        }
      });
    }, { root: grid, rootMargin: "240px 0px" });
    Array.prototype.forEach.call(grid.children, function (c) { seen.observe(c); });
  }

  function goTo(tier) {
    S.pick.tier = tier;
    S.pick.show = true; // the one tried on, if it's in there
    render();
  }

  function tryOn(id) {
    S.pick.id = id;
    render();
  }

  /** Wear this one: saved, and you're on the floor as it. */
  function wear() {
    var cat = S.pick.tier === "cat", id = cat ? CAT.ID : S.pick.id;
    if (!cat && !d.wearable(id, d.amSupermod())) return;
    if (cat) CAT.save();
    d.saveAvatar(id);
    var dlg = $id("tt-picker");
    if (dlg.open) dlg.close();
    firetable.ui.toast(cat ? "Your cat is on the floor. Hit Awesome when you like a song!" : "You're on the floor. Hit Awesome when you like a song!", "success");
  }

  /** Any avatar that can be worn now (or any cat), tried on: again for another. */
  function surprise() {
    if (S.pick.tier === "cat") { CAT.shuffle(); return look(); }
    var all = [].concat.apply([], AV.openTiers(d.amSupermod()).map(function (t) { return S.tiers[t.id] || []; }));
    S.pick.id = all[Math.floor(Math.random() * all.length)];
    goTo(S.byId[S.pick.id].t);
  }

  function bind(dlg) {
    dlg.addEventListener("click", function (e) {
      var t = e.target, b;
      if (t === dlg) { if (!dlg.classList.contains("tt-required") || d.myAvatar()) dlg.close(); return; }
      if ((b = t.closest(".tt-pickCell"))) return tryOn(b.dataset.av);
      if ((b = t.closest(".tt-pickTier"))) return goTo(b.dataset.tier);
      if ((b = t.closest(".tt-catArrow"))) { CAT.step(b.dataset.cat, +b.dataset.step); return look(); }
      if (t.closest("#tt-pickWear")) return wear();
      if (t.closest("#tt-pickClose")) return dlg.close();
      if (t.closest("#tt-pickLeave")) { dlg.close(); return d.leave(); }
      if (t.closest("#tt-pickRandom")) return surprise();
    });
    dlg.addEventListener("keydown", walk);
    // the first time, there's no leaving without an avatar (or leaving the theme)
    dlg.addEventListener("cancel", function (e) {
      if (dlg.classList.contains("tt-required") && !d.myAvatar()) e.preventDefault();
    });
    window.addEventListener("resize", function () { if (dlg.open) clearOfVideo(); });
  }

  // arrows walk the wall (as many across as fit), Home and End go to its ends, Enter tries one on
  function walk(e) {
    var cell = e.target.closest && e.target.closest(".tt-pickCell");
    if (!cell) return;
    var cells = cell.parentNode.children, i = +cell.dataset.k, across = 1;
    while (cells[across] && cells[across].offsetTop === cells[0].offsetTop) across++;
    var to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + across, ArrowUp: i - across, Home: 0, End: cells.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (!cells[to]) return;
    cell.tabIndex = -1;
    cells[to].tabIndex = 0;
    cells[to].focus();
  }

  /**
   * @param {object} deps - from the theme: S (its state: byId, tiers, pick), $id, esc, ms, figure,
   *   standing (the avatar you stand as now), listVersion, myAvatar, wearable, amSupermod, saveAvatar, leave
   */
  function create(deps) {
    AV = firetable.ttAvatars; CAT = firetable.ttCat;
    d = deps; S = d.S; $id = d.$id; ms = d.ms;
    return {
      build: build, open: open, render: render,
      isOpen: function () { var dlg = $id("tt-picker"); return !!(dlg && dlg.open); }
    };
  }

  return { create: create };
})();
