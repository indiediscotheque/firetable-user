/**
 * discover-nights.js — Theme nights, two of Discover's pages: every night the
 * room played under a theme (#discover/themes, /music/themes/), and one
 * night's songs in the order they played (/music/themes/<id>/).
 *
 * The history job publishes them under discover/themes/ (index, night/<id>);
 * discover.js reads them (themes()) and keeps the parts Home and search use
 * too: the index newest first (nightIndex), a night's line (nightRow) and its
 * date (nightDate). This is only the two pages, moved out of discover.js
 * (December 2026) to make room there.
 *
 * discover.js loads this the first time a theme night page is drawn
 * (js/lazy.js, the nights-js meta in index.html) and makes the one there is
 * with firetable.discoverNights(deps): deps are its helpers, handed over as
 * functions.
 */
firetable.discoverNights = (function () {
  "use strict";

  function create(deps) {
    var esc = deps.esc;
    var u = firetable.utilities;

    /** Every theme night, newest first (#discover/themes). */
    function list() {
      var all = deps.themes("index");
      var h = '<div class="d-headrow"><h2>Theme nights</h2></div>';
      if (all === undefined) return h + deps.loading();
      var nights = deps.nightIndex();
      if (!nights.length) return h + deps.emptyNote("The room's theme is saved with every song from now on. Each night played under a theme shows up here, ready to play again.");
      return h + '<p class="d-fact">Every night the room played under a theme, newest first</p><div class="d-nights">' + nights.map(deps.nightRow).join("") + "</div>";
    }

    /** A clock time as the night's rows show it: "9:05pm". */
    function time(ms) { return new Date(ms).toLocaleString("en-US", { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase(); }

    /** One night: what it was, when, who played, and its songs in the order they played. */
    function night(id) {
      var n = deps.themes("night/" + id);
      var h = deps.back("discover/themes", "Theme nights");
      var wait = deps.libWaiting(n, "There's no theme night here.");
      if (wait) return h + wait;
      var rows = deps.withType(n.rows);
      deps.setList("night", n.theme + " · " + deps.nightDate(n), rows);
      var fires = rows.reduce(function (a, t) { return a + (t.f || 0); }, 0);
      h += '<div class="d-pagehead">' + deps.mosaic(rows.slice(0, 4).map(function (t) { return t.type + "_" + t.cid; }), true) +
        '<div class="d-pagetext"><h2>' + esc(n.theme) + '</h2><p class="d-fact">' + esc(deps.nightDate(n, true) + " · " + time(n.from) + " to " + time(n.to) + " · " + u.pluralize(n.n, "song", "songs") +
          (fires ? " · " + u.pluralize(fires, "fire", "fires") : "")) + "</p>" +
        ((n.djs || []).length ? '<p class="d-fact">' + n.djs.map(function (name) { return deps.nameLink({ uid: name, name: name }); }).join(", ") + "</p>" : "") +
        '<div class="d-actions">' + deps.playAllButton("night", "Play the night") + "</div></div></div>";
      h += '<section><div class="ft-rows d-rowlist">' + rows.map(function (t, i) {
        return deps.row(t, "night", i, { stamp: time(t.w), dj: deps.djShown(t.djid, t.dj), right: deps.fireBadge(t.f) });
      }).join("") + "</div></section>";
      return h;
    }

    /** The page for #discover/themes[/<id>]. */
    function page(id) { return id ? night(id) : list(); }

    return { page: page };
  }
  return create;
})();
