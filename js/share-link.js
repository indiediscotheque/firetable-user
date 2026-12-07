/**
 * share-link.js — a shared playlist's link, and where its parts are in the
 * database. A link is <site>/?list=<uid>.<listId> (js/lazy.js turns it into
 * #discover/list/<uid>.<listId> as the page opens). listId "0" is the
 * Default list (queues/<uid>); any other is playlists/<uid>/<listId>. The
 * owner shares it by writing sharedLists/<uid>/<listId> (the time); while
 * that's there anyone, signed in or not, can read that one list (the
 * hostbot's firebase-rules.json). Loaded on first use by js/playlist-share.js
 * and js/discover-list.js.
 */
firetable.shareLink = (function () {
  "use strict";
  var UID = /^[A-Za-z0-9_-]{1,128}$/;
  var LIST = /^[A-Za-z0-9_-]{1,40}$/; // the rules' own test for a shared list's id

  /**
   * "<uid>.<listId>" as its parts; null when it isn't one.
   * @param {string} words
   * @returns {{uid: string, listId: string}|null}
   */
  function parse(words) {
    var s = String(words == null ? "" : words).trim();
    var dot = s.lastIndexOf(".");
    if (dot < 1) return null;
    var uid = s.slice(0, dot), listId = s.slice(dot + 1);
    return UID.test(uid) && LIST.test(listId) ? { uid: uid, listId: listId } : null;
  }

  /**
   * The link to share: <site>/?list=<uid>.<listId>.
   * @param {string} uid
   * @param {string} listId
   * @param {string} [site] - the site's address (default: this page's folder)
   * @returns {string|null} null for ids that can't be shared
   */
  function build(uid, listId, site) {
    uid = String(uid || "");
    listId = String(listId == null ? "" : listId);
    if (!UID.test(uid) || !LIST.test(listId)) return null;
    var base = site || new URL(".", document.baseURI).href;
    return base.replace(/[?#].*$/, "").replace(/\/?$/, "/") + "?list=" + uid + "." + listId;
  }

  /**
   * Where a shared list's parts are.
   * @returns {{tracks: string, name: (string|null), shared: string}}
   */
  function paths(uid, listId) {
    var builtIn = String(listId) === "0";
    return {
      tracks: builtIn ? "queues/" + uid : "playlists/" + uid + "/" + listId + "/list",
      name: builtIn ? null : "playlists/" + uid + "/" + listId + "/name",
      shared: "sharedLists/" + uid + "/" + listId
    };
  }

  /**
   * A stored playlist as Discover's songs, in play order: {type, cid, a, t, img, url}.
   * @param {Object} list - key -> {type, cid, name: "Artist - Title", img?, url?}
   * @param {function(string, string): number} [compare] - the keys' order (ftapi.utilities.compareKeys)
   * @returns {Array<Object>}
   */
  function tracks(list, compare) {
    list = list && typeof list === "object" ? list : {};
    return Object.keys(list).sort(compare).map(function (k) {
      var q = list[k] || {};
      var name = String(q.name || "");
      var sep = name.indexOf(" - ");
      return {
        type: Number(q.type || 1), cid: q.cid,
        a: sep > 0 ? name.slice(0, sep).trim() : "", t: sep > 0 ? name.slice(sep + 3).trim() : name,
        img: q.img || null, url: q.url || null
      };
    }).filter(function (t) { return t.cid != null && t.cid !== ""; });
  }

  return { parse: parse, build: build, paths: paths, tracks: tracks };
})();
