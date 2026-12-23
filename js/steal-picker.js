/**
 * steal-picker.js — the add-to-playlist picker ("Where to?", #stealContain).
 *
 * One picker, shared by Grab on the stage and a song's Add (or ⋮ → Add) in
 * Your playlists, Recent, Fresh, search results and Discover
 * (firetable.actions.openStealPicker). Grab (1.6) adds the room's song in one
 * tap to the playlist you grabbed to last, with Undo and Change; the first
 * grab, or the ▾ beside it (#st-grabPick), opens the picker
 * (firetable.actions.openGrabPicker).
 *
 * Choosing a playlist adds the song: the room's song to the bottom, any other
 * to the top, added and moved in one step. Select several's Copy to… hands it
 * several songs at once ({ many }), which go to the top in their order. A
 * playlist kept to one source refuses the other's songs, and says so.
 *
 * What opened it (Grab, or a row's button) is marked (.on) while it's open: a
 * playlist row keeps its actions up while one is marked (looks.css). It closes
 * on a choice, on a click outside it, or on the same button again.
 *
 * State: firetable.stealSourceBtn (the row button it points at, an Element,
 * or null for Grab) and firetable.stealTarget (the song a row offered).
 *
 * Depends on: state.js (firetable), helpers.js (firetable.utilities),
 *   playlists.js (firetable.ui.fillPlaylistSelect), ui.js
 *   (firetable.ui.positionPopover, savedToast, toast; firetable.actions
 *   grabTo, lastGrabList, rememberGrabList, recordGrab), firetable.js (ftapi)
 */

firetable.actions = firetable.actions || {};

firetable.stealPicker = (function () {
  var S = {};
  var byId = function (id) { return document.getElementById(id); };

  /** Whether the picker is showing (it has a box on the page). */
  S.isOpen = function () {
    var box = byId("stealContain");
    // (closed, nothing's measured: Discover asks on every draw, and measuring lays the page out)
    return !!(box && box.style.display === "block" && (box.offsetWidth || box.offsetHeight || box.getClientRects().length));
  };

  /** The button the picker points at (a row's, or Grab); null while it's closed. */
  S.anchor = function () {
    if (!S.isOpen()) return null;
    var grab = byId("grab");
    return firetable.stealSourceBtn || (grab && grab.classList.contains("on") ? grab : null);
  };

  /** Whether the picker is open on the button with this id ("grab"). */
  S.pointsAt = function (id) {
    var at = S.anchor();
    return !!at && at.id === id;
  };

  /** Hide the picker (whoever calls it takes the marks off). */
  var hide = function () {
    var box = byId("stealContain");
    if (box) box.style.display = "none";
  };

  /** Show the picker beside `btn`: placed while hidden, so it never flashes in the corner. */
  var showBeside = function (btn, placement) {
    var box = byId("stealContain");
    if (!box) return;
    box.style.visibility = "hidden";
    box.style.display = "block"; // the stylesheet hides it (looks.css #stealContain)
    firetable.ui.positionPopover(btn, box, byId("stealArrow"), placement);
  };

  /** Take the mark off the row button the picker points at, and forget it. */
  var unmarkSource = function () {
    if (firetable.stealSourceBtn) firetable.stealSourceBtn.classList.remove("on");
    firetable.stealSourceBtn = null;
  };

  var unmarkGrab = function () {
    var grab = byId("grab");
    if (grab) grab.classList.remove("on");
  };

  /** Close the picker; what opened it (Grab, or a row's Add or ⋮) loses its mark. */
  S.close = function () {
    unmarkSource();
    firetable.stealTarget = null;
    unmarkGrab();
    hide();
  };

  /** Fill "Where to?" with the user's playlists. */
  S.fill = function (allPlaylists) {
    var picker = byId("stealpicker");
    if (!picker) return;
    firetable.ui.fillPlaylistSelect(picker, allPlaylists, [{ value: "-1", text: "Where to?" }]);
    picker.value = "-1";
  };

  /**
   * Open the picker next to a row's button. The same button again closes it.
   * @param {Element} btn - the button the picker points at
   * @param {{cid:string, type:number|string, title:string, img:string, url?:string, djid?:string, from?:string}|{many:Array}} target - the song (or songs) to add
   * @param {string} [placement="left"]
   */
  S.open = function (btn, target, placement) {
    if (!btn) return;
    if (firetable.stealSourceBtn === btn && S.isOpen()) {
      unmarkSource();
      firetable.stealTarget = null;
      hide();
      return;
    }
    ftapi.lookup.listNames(function (allPlaylists) {
      S.fill(allPlaylists);
      unmarkSource();
      unmarkGrab();
      firetable.stealSourceBtn = btn;
      firetable.stealTarget = target;
      btn.classList.add("on");
      showBeside(btn, placement || "left");
    });
  };

  /**
   * Open the picker for the room's song, above Grab. Grab toggles it; the ▾
   * and Change only ever open it (keepOpen).
   * @param {boolean} [keepOpen]
   */
  S.openGrab = function (keepOpen) {
    if (S.isOpen()) {
      if (keepOpen !== true) S.close();
      return;
    }
    ftapi.lookup.listNames(function (allPlaylists) {
      S.fill(allPlaylists);
      unmarkSource();
      firetable.stealTarget = null;
      var grab = byId("grab");
      if (grab) grab.classList.add("on");
      // above Grab: it sits in the player along the bottom, so beside it the
      // picker would cover the song (and on a phone, the tap that opens the player)
      showBeside(grab, "top");
    });
  };

  /** The song a choice adds: the one a row offered, else the room's song (none for the bot's cid 0). */
  var chosenSong = function () {
    if (firetable.stealTarget) return firetable.stealTarget;
    var song = firetable.song;
    if (!song || song.cid == 0) return null;
    return {
      cid: song.cid,
      type: song.type,
      title: firetable.utilities.decodeEntities(song.artist + " - " + song.title),
      img: (firetable.imgCache && firetable.imgCache[song.cid]) || "",
      url: song.url || ""
    };
  };

  /** Back to "Where to?", so choosing the same playlist next time is a change too. */
  var resetChoice = function () {
    var picker = byId("stealpicker");
    if (picker) picker.value = "-1";
  };

  /** Several songs at once (Select several's Copy to…): to the top, in their order. */
  var copyMany = function (dest, many) {
    var fits = many.filter(function (t) { return !firetable.utilities.formatRefusal(dest, t.type); });
    var skipped = many.length - fits.length;
    unmarkSource();
    firetable.stealTarget = null;
    hide();
    resetChoice();
    if (!fits.length) {
      firetable.ui.toast(firetable.utilities.formatRefusal(dest, many[0].type), "error");
      return;
    }
    var name = firetable.utilities.listName(dest);
    ftapi.actions.addTracksToTop(ftapi.lookup.listRef(dest), fits.map(function (t) {
      return { type: t.type, name: t.title, cid: t.cid, img: t.img, url: firetable.utilities.soundCloudPageUrl(t.url) };
    }), null, null, function (err) {
      if (err) return;
      firetable.ui.toast("Copied " + fits.length + (fits.length === 1 ? " song" : " songs") + " to " + name + "." +
        (skipped ? " " + skipped + " left out: that playlist takes only one kind." : ""), "success");
    });
  };

  /** A search result's row says "added" for a moment. */
  var showAdded = function (btn) {
    var row = btn.closest(".pvbar");
    var note = row && row.querySelector(".search-feedback");
    if (!note) return;
    note.textContent = "added";
    note.classList.add("visible");
    setTimeout(function () { note.classList.remove("visible"); }, 2000);
  };

  /**
   * One song into `dest`: the room's song to the bottom, any other (Recent,
   * Discover, search) to the top. Credits the DJ who played it (privately,
   * firetable.actions.recordGrab).
   */
  var addOne = function (dest, src) {
    var sourceBtn = firetable.stealSourceBtn;
    if (sourceBtn) {
      unmarkSource();
    } else {
      unmarkGrab();
      firetable.actions.rememberGrabList(dest); // the next Grab goes straight there
    }
    var song = firetable.song;
    var isNowPlaying = !!(song && song.cid != 0 && String(src.cid) === String(song.cid) && String(src.type) === String(song.type));
    firetable.stealTarget = null;
    firetable.actions.recordGrab(src.djid || (isNowPlaying && song.djid), src.type, src.cid);
    var destRef = ftapi.lookup.listRef(dest);
    var destName = firetable.utilities.listName(dest);
    var url = firetable.utilities.soundCloudPageUrl(src.url);
    if (isNowPlaying) {
      var addedKey = ftapi.actions.addToList(src.type, src.title, src.cid, dest, null, src.img, url);
      firetable.ui.savedToast(destRef, addedKey, src, destName);
    } else {
      ftapi.actions.addTrackToTop(destRef,
        { type: src.type, name: src.title, cid: src.cid, img: src.img, url: url, from: src.from },
        firetable.preview, function (changePV) { if (changePV) firetable.preview = changePV; },
        function (err, key) { if (!err) firetable.ui.savedToast(destRef, key, src, destName); });
    }
    hide();
    if (sourceBtn) showAdded(sourceBtn);
  };

  /** A playlist chosen in "Where to?". */
  var choose = function () {
    var dest = this.value;
    if (dest == "-1") return;
    var src = chosenSong();
    if (src && src.many) return copyMany(dest, src.many);
    // a list kept to one source takes only that source's songs
    var refusal = src ? firetable.utilities.formatRefusal(dest, src.type) : "";
    if (refusal) {
      firetable.ui.toast(refusal, "error");
      resetChoice();
      return;
    }
    if (src) addOne(dest, src);
  };

  /** Grab, its ▾, the choice, and closing on a click outside. */
  S.init = function () {
    var grab = byId("grab");
    if (grab) grab.addEventListener("click", function () {
      var last = firetable.actions.lastGrabList();
      if (!S.isOpen() && last != null && firetable.actions.grabTo(last)) return;
      S.openGrab();
    });
    var grabPick = byId("st-grabPick");
    if (grabPick) grabPick.addEventListener("click", function () { S.openGrab(true); });
    var picker = byId("stealpicker");
    if (picker) picker.addEventListener("change", choose);
    document.addEventListener("click", function (e) {
      if (!S.isOpen()) return;
      var t = e.target;
      if (!(t && t.closest && t.closest("#stealContain, .histeal, .queuetrack, #grab, #st-grabPick"))) S.close();
    });
  };

  return S;
})();

// The names the rest of the site calls them by
firetable.actions.openStealPicker = firetable.stealPicker.open;
firetable.actions.openGrabPicker = firetable.stealPicker.openGrab;
