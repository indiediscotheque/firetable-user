/**
 * discover-list.js — someone's shared playlist, as a page of Discover
 * (#discover/list/<uid>.<listId>; its link, <site>/?list=<uid>.<listId>, opens
 * here: js/lazy.js). For everyone, signed in or not: its name, whose it is,
 * how many songs, and the songs, to play one or Play all in Discover's player,
 * save one, or Save a copy (a new playlist for members, the crate for
 * visitors: discover.js saveAll). A list that isn't shared any more, or isn't
 * there, says so with a way back; one that couldn't be read says what failed,
 * with Try again.
 *
 * Loaded the first time one's opened (js/discover.js sharedList), with
 * js/share-link.js (the link's parts, where they're kept).
 *
 * @param {Object} deps - discover.js's helpers: row, loading, emptyNote,
 *   failNote, setList, playAllButton, factChips, esc, ms, hrefTo, capped,
 *   state() (its D), render() (draw the page again)
 * @returns {{page: function(string): string, title: function(): string}}
 */
firetable.discoverList = function (deps) {
  "use strict";
  var esc = deps.esc;
  var LIST = "shared";
  var at = null; // { sub, state: "loading"|"ready"|"gone"|"bad"|"failed", name, owner, tracks }

  var denied = function (err) { return /permission/i.test(String((err && (err.code || err.message)) || "")); };
  var read = function (path) { return ftapi.db().ref(path).once("value").then(function (snap) { return snap.val(); }); };

  /** Read the list the link names; draws the page again once it's known. */
  function load(sub) {
    var mine = at = { sub: sub, state: "loading" };
    var done = function (patch) {
      if (at !== mine) return; // another list was opened meanwhile
      Object.assign(mine, patch);
      var D = deps.state();
      if (D.view === "list" && D.sub === sub) deps.render();
    };
    ftLazy.own("share-link-js", "js/share-link.js").then(function () {
      var link = firetable.shareLink.parse(sub);
      if (!link) return done({ state: "bad" });
      var p = firetable.shareLink.paths(link.uid, link.listId);
      return read(p.shared).then(function (shared) {
        if (!shared) return done({ state: "gone" });
        var owner = read("users/" + link.uid + "/username").catch(function () { return null; });
        return Promise.all([read(p.tracks), p.name ? read(p.name) : Promise.resolve("Default"), owner]).then(function (r) {
          // a list deleted while still shared has no name and no songs
          if (p.name && r[0] == null && r[1] == null) return done({ state: "gone" });
          done({ state: "ready", name: String(r[1] || "A playlist").slice(0, 120), owner: r[2] ? String(r[2]) : null,
            tracks: firetable.shareLink.tracks(r[0], ftapi.utilities.compareKeys), uid: link.uid });
        });
      });
    }).catch(function (err) {
      if (denied(err)) return done({ state: "gone" }); // its sharing stopped between the reads
      firetable.debug && console.log("[discover] shared playlist:", err && err.message);
      done({ state: "failed", why: err && /load/.test(err.message) ? "Couldn't load the shared playlist's page." : "Couldn't read the shared playlist." });
    });
  }

  function head(title) { return '<div class="d-headrow"><h2>' + esc(title) + "</h2></div>"; }

  /** Not shared any more, not there, or the link isn't one. */
  function gone(bad) {
    return head("Shared playlist") +
      '<div class="d-empty d-listgone"><p>' + (bad ? "This link isn't one to a shared playlist: part of it may be missing." :
        "This playlist isn't shared any more, or it's gone. Its owner can share it again from the playlist's menu.") + "</p>" +
      '<p><a class="butt graybutt" href="' + deps.hrefTo("discover") + '">' + deps.ms("arrow_back") + "<span>Go to Discover</span></a></p></div>";
  }

  function ready() {
    var tracks = at.tracks;
    deps.setList(LIST, at.name, tracks);
    var mine = window.ftapi && ftapi.uid && ftapi.uid === at.uid;
    var facts = [(at.owner ? "A playlist by " + at.owner : "A shared playlist"), firetable.utilities.pluralize(tracks.length, "song", "songs")];
    if (mine) facts.push("Yours");
    var h = head(at.name) + deps.factChips(facts) +
      '<p class="d-fact">' + deps.ms("public") + " Shared: anyone with the link can see these songs." + (mine ? " Stop sharing from the playlist's ⋮ menu." : "") + "</p>";
    if (!tracks.length) return h + deps.emptyNote("There are no songs in it yet.");
    h += '<div class="d-actions">' + deps.playAllButton(LIST, "Play all", "Play every song, from the top", "Save a copy") + "</div>";
    var rows = tracks.map(function (t, i) { return deps.row(t, LIST, i, { stamp: String(i + 1), rank: true }); }).join("");
    return h + (deps.capped ? deps.capped(LIST, tracks.length, rows) : '<div class="ft-rows d-rowlist">' + rows + "</div>");
  }

  /** The page for "<uid>.<listId>". */
  function page(sub) {
    if (!at || at.sub !== sub) load(sub);
    if (at.state === "loading") return head("Shared playlist") + deps.loading();
    if (at.state === "gone" || at.state === "bad") return gone(at.state === "bad");
    if (at.state === "failed") {
      var why = at.why;
      at = null; // Try again (the next draw) reads it again
      return head("Shared playlist") + deps.failNote(why + " Check your connection.");
    }
    return ready();
  }

  /** The page's name, for the tab's title. */
  function title() { return at && at.state === "ready" ? at.name : "Shared playlist"; }

  return { page: page, title: title };
};
