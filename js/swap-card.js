/**
 * swap-card.js — a swap suggestion's card (#swapPopover: Swap, Preview, Not
 * this one), and Swap all.
 *
 * Loaded the first time either is used (js/track-swaps.js; firetable.ui
 * .loadSwapCard), or as soon as the list on screen has a suggestion. Binds
 * its card as it loads.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), track-swaps.js,
 *   constants.js (MEDIA_YOUTUBE, MEDIA_SOUNDCLOUD), player.js (pview), ui.js
 *   (positionPopover, toast)
 */

/** Show the swap card for a track. */
firetable.actions.swapPrompt = function (key, anchorEl) {
  var popoverEl = document.getElementById("swapPopover");
  var track = firetable.queue && firetable.queue[key];
  var sw = firetable.utilities.activeSwap(track);
  if (!popoverEl || !sw) return;
  if (popoverEl.matches(":popover-open")) {
    var same = firetable.swapping && firetable.swapping.key === key;
    popoverEl.hidePopover();
    if (same) return;
  }
  var kind = firetable.utilities.swapKind(sw);
  var sc = kind === "soundcloud";
  firetable.swapping = { key: key, cid: String(track.cid), swapCid: sw.cid, name: track.name, sc: sc };
  var label = firetable.utilities.swapLabel(sw);
  var part = function (cls) { return popoverEl.querySelector("." + cls); };
  var art = sc ? (/^https:\/\//.test(sw.img || "") ? sw.img : "") : "https://i.ytimg.com/vi/" + encodeURIComponent(sw.cid) + "/mqdefault.jpg";
  part("swapArt").style.backgroundImage = art ? "url(" + art + ")" : "none";
  part("swapName").textContent = label.name;
  // what the list is kept to decides what's suggested: the artist's video,
  // a SoundCloud upload, or (any other list) the YouTube Music audio track
  var video = kind === "video";
  var fixes = sw.why === "format" && !track.flagged;
  part("swapHead").textContent = ((fixes ? (video ? "Official video on YouTube" : "Fits this list") : "Working copy") + " on " + (sc ? "SoundCloud" : video ? "YouTube" : "YouTube Music"));
  part("swapKind").innerHTML = ('<i class="material-symbols-outlined" aria-hidden="true">' + (sc ? "cloud" : video ? "live_tv" : "graphic_eq") + "</i> " +
    (sc ? "SoundCloud upload" : video ? "The artist's video" : "Audio track, not a video"));
  part("swapMeta").textContent = label.meta || (sc ? "SoundCloud" : video ? "YouTube" : "YouTube Music");
  part("swapWas").textContent = ("Replaces: " + firetable.utilities.decodeEntities(track.name || "") + (fixes ? " (it plays, but isn't what this list is kept to)" : "") + ". Your tags stay as they are.");
  var open = sc ? (/^https:\/\/soundcloud\.com\//.test(sw.url || "") ? sw.url : "https://soundcloud.com/")
    : (video ? "https://www.youtube.com/watch?v=" : "https://music.youtube.com/watch?v=") + encodeURIComponent(sw.cid);
  part("swapOpen").setAttribute("href", open);
  firetable.ui.swapPreviewLabel();
  document.querySelectorAll(".pvbar.swapping").forEach(function (r) { r.classList.remove("swapping"); });
  document.querySelectorAll(".pvbar").forEach(function (r) { if (r.getAttribute("data-key") === key) r.classList.add("swapping"); });
  popoverEl.style.visibility = "hidden";
  popoverEl.showPopover();
  firetable.ui.positionPopover(anchorEl, popoverEl, document.getElementById("swapArrow"), "bottom-end").then(function () {
    var primary = popoverEl.querySelector(".swapConfirm");
    if (primary) primary.focus();
  });
};

/** The preview key and source of the suggestion on screen. */
var swapPreviewOf = function (s) {
  return { key: (s.sc ? "sccid" : "ytcid") + s.swapCid, type: s.sc ? MEDIA_SOUNDCLOUD : MEDIA_YOUTUBE };
};

firetable.ui.swapPreviewLabel = function () {
  var s = firetable.swapping;
  var on = !!(s && firetable.preview === swapPreviewOf(s).key);
  document.querySelectorAll("#swapPopover .swapPreview").forEach(function (b) {
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.innerHTML = '<i class="material-symbols-outlined" aria-hidden="true">' + (on ? "stop" : "play_arrow") + "</i> " + (on ? "Stop" : "Preview");
  });
};

/** Swap one track; a toast offers Undo. */
firetable.actions.swapOne = function (key, cid) {
  var ref = ftapi.queueRef;
  var sw = firetable.utilities.activeSwap(firetable.queue && firetable.queue[key]);
  if (!ref || !sw) return;
  ftapi.actions.swapTrack(ref, key, cid).then(function (before) {
    if (!before) { firetable.ui.toast("That track changed meanwhile, so nothing was swapped.", "error"); return; }
    firetable.ui.toast("Swapped in " + firetable.utilities.swapWhat(sw) + ".", "success", {
      duration: 8000,
      action: { label: "Undo", fn: function () { ftapi.actions.unswapTrack(ref, key, before, sw.cid); } }
    });
  }, function (err) {
    firetable.ui.toast("Couldn't swap that track (" + ((err && err.message) || "error") + ").", "error");
  });
};

/** Swap every track in the list on screen that has a suggestion. */
firetable.actions.swapAll = function () {
  var ref = ftapi.queueRef;
  var tracks = firetable.queue || {};
  var keys = firetable.utilities.swapKeys(tracks);
  if (!ref || !keys.length) return;
  var btn = document.getElementById("swapAllBtn");
  btn.disabled = true;
  btn.textContent = "Swapping…";
  var done = [];
  // one track at a time: each is its own small write, safe if the list changes meanwhile
  keys.reduce(function (p, key) {
    return p.then(function () {
      var cid = String(tracks[key].cid), swapCid = tracks[key].swap.cid;
      return ftapi.actions.swapTrack(ref, key, cid).then(function (before) {
        if (before) done.push({ key: key, before: before, swapCid: swapCid });
      }, function () { /* skip this one */ });
    });
  }, Promise.resolve()).then(function () {
    var n = done.length, missed = keys.length - n;
    firetable.ui.renderSwapBar(firetable.queue);
    if (!n) { firetable.ui.toast("Nothing was swapped; the list changed meanwhile.", "error"); return; }
    var lf = firetable.utilities.listFormat(firetable.viewListID || "0");
    firetable.ui.toast("Swapped " + n + (n === 1 ? " track" : " tracks") + (lf === "video" ? " for the artists' videos." : lf === "sc" ? " for SoundCloud uploads." : " for YouTube Music audio.") +
      (missed ? " " + missed + " changed meanwhile and " + (missed === 1 ? "was" : "were") + " left alone." : ""), "success", {
      duration: 10000,
      action: { label: "Undo", fn: function () {
        done.reduce(function (p, d) {
          return p.then(function () { return ftapi.actions.unswapTrack(ref, d.key, d.before, d.swapCid); });
        }, Promise.resolve());
      } }
    });
  });
};

/** Stop the suggestion's preview, if it's the one playing. */
function stopSwapPreview() {
  var s = firetable.swapping;
  if (s && firetable.preview === swapPreviewOf(s).key) firetable.actions.pview(swapPreviewOf(s).key, true, swapPreviewOf(s).type);
}

// what the swap card's buttons do (the card closes after all but Preview)
var SWAP_CARD = {
  swapConfirm: function (s) {
    stopSwapPreview();
    return s && function () { firetable.actions.swapOne(s.key, s.cid); };
  },
  swapPreview: function (s) {
    if (!s) return;
    firetable.actions.pview(swapPreviewOf(s).key, true, swapPreviewOf(s).type);
    firetable.ui.swapPreviewLabel();
    return "open";
  },
  swapDismiss: function (s) {
    stopSwapPreview();
    return s && ftapi.queueRef && function () {
      ftapi.actions.dismissSwap(ftapi.queueRef, s.key, s.cid).then(function () {
        firetable.ui.toast("Got it. That match won't be suggested again for this track.", "notice");
      });
    };
  },
  swapCancel: function () {}
};

/** Swap all: with more than one, the first press asks (for five seconds), the second swaps. */
function swapAllPressed(btn) {
  var n = firetable.utilities.swapKeys(firetable.queue).length;
  if (n > 1 && !btn.classList.contains("confirming")) {
    btn.classList.add("confirming");
    btn.textContent = "Yes, swap " + n.toLocaleString();
    setTimeout(function () {
      if (!btn.classList.contains("confirming")) return;
      btn.classList.remove("confirming");
      firetable.ui.renderSwapBar(firetable.queue);
    }, 5000);
    return;
  }
  btn.classList.remove("confirming");
  firetable.actions.swapAll();
}

/** Bind the card (once, as this loads). */
(function bindSwapCard() {
  var popoverEl = document.getElementById("swapPopover");
  if (!popoverEl) return;
  popoverEl.addEventListener("click", function (e) {
    for (var cls in SWAP_CARD) {
      if (!e.target.closest("." + cls)) continue;
      var then = SWAP_CARD[cls](firetable.swapping);
      if (then === "open") return;
      popoverEl.hidePopover();
      if (typeof then === "function") then();
      return;
    }
  });
  popoverEl.addEventListener("toggle", function (e) {
    if (e.newState !== "closed") return;
    document.querySelectorAll(".pvbar.swapping").forEach(function (r) { r.classList.remove("swapping"); });
    stopSwapPreview();
  });
})();

firetable.swapCard = { allPressed: swapAllPressed };
