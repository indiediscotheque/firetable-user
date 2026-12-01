/**
 * track-swaps.js — swap suggestions (#swap).
 *
 * Every night the hostbot looks for the flagged tracks in everyone's lists on
 * YouTube Music, among its audio tracks only (never music videos or "Official
 * Audio" uploads), checks the match plays here, and saves it with the track as
 * `swap`. Here that shows as a ⇄ button on the track (swap it, preview it, or
 * "not this one") and a bar over the list with "Swap all". Swapping keeps the
 * track's place and tags; Undo puts it back.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), constants.js
 *   (MEDIA_YOUTUBE, MEDIA_SOUNDCLOUD), playlist.js (formatTrackDuration),
 *   helpers.js (listFormat), lazy.js (ftLazy), ui.js (toast)
 *
 * The card itself (Swap, Preview, Not this one) and Swap all are
 * js/swap-card.js, loaded the first time they're needed.
 */

firetable.actions = firetable.actions || {};

/** What a suggestion is: "audio" (a YouTube Music audio track), "video" or "soundcloud". */
firetable.utilities.swapKind = function (sw) {
  return sw && (sw.kind === "video" || sw.kind === "soundcloud") ? sw.kind : "audio";
};

/**
 * Does a suggestion fit the list's format? A list kept to SoundCloud takes
 * SoundCloud tracks; one kept to videos the artist's videos; any other list
 * YouTube Music audio tracks. The bot saves which a suggestion is (`kind`);
 * one saved before that is taken as an audio track (all of them were) until
 * the bot checks it. A suggestion for a track that only didn't fit the list's
 * format (`why: "format"`) needs the list to still have a format.
 * @param {Object} sw - the track's swap
 * @param {string} [listID] - the list it's in (default: the list on screen)
 */
firetable.utilities.swapFits = function (sw, listID) {
  if (!sw) return false;
  var f = firetable.utilities.listFormat(listID == null ? (firetable.viewListID || "0") : listID);
  if (sw.why === "format" && !f) return false;
  var want = f === "sc" ? "soundcloud" : f === "video" ? "video" : "audio";
  return firetable.utilities.swapKind(sw) === want;
};

/**
 * The bot's suggestion for a track, if there's one to offer in that list
 * (default: the list on screen): for a broken (flagged) track, or one that
 * plays but doesn't fit the list's format (a video in a YouTube Music list,
 * a promoter's upload where the artist's official video exists, a YouTube
 * track in a SoundCloud list, ...).
 */
firetable.utilities.activeSwap = function (track, listID) {
  var sw = track && track.swap;
  if (!sw || !sw.cid || sw.dismissed || !(track.flagged || sw.why === "format")) return null;
  return firetable.utilities.swapFits(sw, listID) ? sw : null;
};

/** What a suggestion is called, for buttons and toasts. */
firetable.utilities.swapWhat = function (sw) {
  var k = firetable.utilities.swapKind(sw);
  return k === "video" ? "the artist's video" : k === "soundcloud" ? "the SoundCloud upload" : "the YouTube Music audio track";
};

/** Keys of the tracks in a list with a swap to offer, in list order. */
firetable.utilities.swapKeys = function (tracks, listID) {
  return Object.keys(tracks || {}).filter(function (k) { return firetable.utilities.activeSwap(tracks[k], listID); });
};

/**
 * Clear the suggestions in a list that don't fit its format (after the
 * format changes): the flagged tracks only, each its own small write that
 * leaves a track changed meanwhile alone. The bot finds ones that fit.
 * @returns {Promise<number>} how many were cleared
 */
firetable.actions.clearMisfitSwaps = function (listID) {
  if (!ftapi.uid) return Promise.resolve(0);
  var ref = ftapi.lookup.listRef(listID);
  // the whole list: suggestions for tracks that only didn't fit the format sit on unflagged tracks too
  return ref.once("value").then(function (snap) {
    var keys = [];
    snap.forEach(function (c) {
      var sw = c.val() && c.val().swap;
      if (sw && sw.cid && !sw.dismissed && !firetable.utilities.swapFits(sw, listID)) keys.push(c.key);
    });
    return Promise.all(keys.map(function (k) {
      return ref.child(k + "/swap").transaction(function (cur) {
        if (cur === null) return null;
        if (!cur.cid || cur.dismissed || firetable.utilities.swapFits(cur, listID)) return; // changed meanwhile
        return null;
      }).then(function (r) { return r.committed ? 1 : 0; }, function () { return 0; });
    })).then(function (done) { return done.reduce(function (a, b) { return a + b; }, 0); });
  });
};

/** "Artist - Title" of a suggestion, and its album and length. */
firetable.utilities.swapLabel = function (sw) {
  return { name: (sw.artist || "Unknown") + " - " + (sw.title || "Untitled"),
    meta: [sw.album, sw.dur ? firetable.actions.formatTrackDuration(sw.dur) : "", sw.explicit ? "Explicit" : ""].filter(Boolean).join(" · ") };
};

/** The bar over the list: how many swaps are ready, with "Swap all". */
firetable.ui.renderSwapBar = function (tracks) {
  var n = firetable.utilities.swapKeys(tracks).length;
  var bar = document.getElementById("swapBar");
  if (!bar) return;
  bar.hidden = !n;
  if (!n) return;
  firetable.ui.loadSwapCard().catch(function () { /* loads again when it's pressed */ });
  var f = firetable.utilities.listFormat(firetable.viewListID || "0");
  var where = f === "video" ? "the artist's video on YouTube" : f === "sc" ? "a copy on SoundCloud" : "a working copy on YouTube Music";
  var keys = firetable.utilities.swapKeys(tracks);
  var broken = keys.filter(function (k) { return tracks[k].flagged; }).length;
  // broken tracks, and tracks that play but don't fit the list's format
  var who = broken === n ? (n === 1 ? "1 broken track has " : n.toLocaleString() + " broken tracks have ")
    : !broken ? (n === 1 ? "1 track not in this list's format has " : n.toLocaleString() + " tracks not in this list's format have ")
    : n.toLocaleString() + " tracks (broken, or not in this list's format) have ";
  document.getElementById("swapBarText").textContent = who + where + ".";
  var all = document.getElementById("swapAllBtn");
  all.textContent = n === 1 ? "Swap it" : "Swap all " + n.toLocaleString();
  all.disabled = false;
};

/** The card and Swap all (js/swap-card.js), loaded on first use. */
firetable.ui.loadSwapCard = function () {
  return ftLazy.own("swapcard-js", "js/swap-card.js");
};

/** Show the swap card for a track (it loads first, the first time). */
firetable.actions.swapPrompt = (function () {
  var stub = function (key, anchorEl) {
    return firetable.ui.loadSwapCard().then(function () {
      if (firetable.actions.swapPrompt !== stub) firetable.actions.swapPrompt(key, anchorEl);
    }, function () {
      firetable.ui.toast("Couldn't load the swap card. Check your connection and try again.", "error");
    });
  };
  return stub;
})();

/** The bar's buttons: Swap all (the card's), and Show them (the list's broken tracks only, and back). */
firetable.ui.setupSwaps = function () {
  var all = document.getElementById("swapAllBtn"), showBtn = document.getElementById("swapShowBtn"), broken = document.getElementById("queueFilterBrokenOnly");
  if (all) {
    all.addEventListener("click", function () {
      var btn = this;
      firetable.ui.loadSwapCard().then(function () { firetable.swapCard.allPressed(btn); }, function () {
        firetable.ui.toast("Couldn't load Swap all. Check your connection and try again.", "error");
      });
    });
  }
  if (showBtn && broken) {
    showBtn.addEventListener("click", function () {
      broken.checked = !broken.checked;
      broken.dispatchEvent(new Event("change", { bubbles: true }));
    });
    broken.addEventListener("change", function () { showBtn.textContent = this.checked ? "Show all" : "Show them"; });
  }
};
