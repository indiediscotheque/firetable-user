/**
 * playlist-share.js — Share… a playlist (the playlist's ⋮, All playlists'
 * row ⋮): a link anyone can open, signed in or not, to see its tracks, play
 * them and save a copy (js/discover-list.js). Sharing writes
 * sharedLists/<uid>/<listId> (the time; the hostbot's rules let anyone read
 * that one list while it's there); Stop sharing removes it and the link stops
 * working. The dialog shows the link with Copy, the device's own Share where
 * there is one, and Stop sharing.
 *
 * Loaded the first time Share is chosen (js/lazy.js's stand-in for
 * firetable.actions.shareList), with js/share-link.js.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js (toast,
 *   listName), share-link.js, playlist-index.js (its rows' Shared mark, when open)
 */
/** The sharing dialogs' stylesheet (css/share.css), once. */
firetable.shareCss = firetable.shareCss || function () {
  if (document.getElementById("share-css")) return;
  var meta = document.querySelector('meta[name="share-css"]');
  var link = document.createElement("link");
  link.id = "share-css";
  link.rel = "stylesheet";
  link.href = meta ? meta.content : "css/share.css";
  document.head.appendChild(link);
};

(function () {
  "use strict";
  var esc = function (s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); };
  var icon = function (name) { return '<i class="material-symbols-outlined" aria-hidden="true">' + name + "</i>"; };
  var dlg = null;
  var at = { id: null, name: "", shared: false, busy: false };

  function ref() { return ftapi.db().ref(firetable.shareLink.paths(ftapi.uid, at.id).shared); }
  function link() { return firetable.shareLink.build(ftapi.uid, at.id); }

  /** All playlists' rows say which lists are shared: kept up to date while it's open. */
  function marked(shared) {
    var ix = firetable.plIndex;
    if (!ix) return;
    ix.shared = ix.shared || {};
    if (shared) ix.shared[at.id] = true; else delete ix.shared[at.id];
    var box = document.getElementById("plIndexBox");
    if (box && box.open && firetable.ui.renderPlaylistIndex) firetable.ui.renderPlaylistIndex();
  }

  function build() {
    firetable.shareCss();
    dlg = document.createElement("dialog");
    dlg.id = "shareBox";
    dlg.setAttribute("aria-labelledby", "shareTitle");
    dlg.innerHTML = '<div class="modalBox"><div class="modalHeader"><h2 id="shareTitle">Share</h2>' +
      '<button type="button" class="butt graybutt iconbutt closeModal" title="Close" aria-label="Close">' + icon("close") + "</button></div>" +
      '<div class="modalContent share-body" id="shareBody" aria-live="polite"></div></div>';
    document.body.appendChild(dlg);
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg || e.target.closest(".closeModal")) return dlg.close();
      var b = e.target.closest("[data-share]");
      if (b && !b.disabled) ACTS[b.getAttribute("data-share")]();
    });
  }

  /** The dialog's body: checking, not shared (Share), shared (the link), or what failed. */
  function paint(state, why) {
    var body = document.getElementById("shareBody");
    document.getElementById("shareTitle").textContent = "Share " + (at.name || "this playlist");
    var h;
    if (state === "checking") {
      h = '<p class="share-note" role="status">Checking whether it\'s shared…</p>';
    } else if (state === "failed") {
      h = '<p class="share-note share-failed">' + esc(why) + "</p>" +
        '<div class="modal-actions"><button type="button" class="butt graybutt" data-share="retry">' + icon("refresh") + "Try again</button></div>";
    } else if (!at.shared) {
      h = '<p class="share-note">' + icon("public") + " Anyone with the link will see this playlist's tracks, signed in or not. " +
        "They can play them and save a copy; they can't change your playlist. Stop sharing any time and the link stops working.</p>" +
        '<div class="modal-actions"><button type="button" class="butt graybutt closeModal">Not now</button>' +
        '<button type="button" class="butt darkbutt" data-share="on"' + (at.busy ? " disabled" : "") + ">" + icon("share") + "Share it</button></div>";
    } else {
      h = '<p class="share-note">' + icon("public") + " Shared: anyone with this link can see its tracks.</p>" +
        '<label class="share-label" for="shareLink">Link</label>' +
        '<div class="share-linkrow"><input type="text" id="shareLink" readonly value="' + esc(link()) + '" />' +
        '<button type="button" class="butt darkbutt" data-share="copy">' + icon("link") + "Copy</button></div>" +
        '<div class="modal-actions">' +
        (navigator.share ? '<button type="button" class="butt graybutt" data-share="send">' + icon("ios_share") + "Send…</button>" : "") +
        '<button type="button" class="butt redbutt" data-share="off"' + (at.busy ? " disabled" : "") + ">Stop sharing</button></div>";
    }
    body.innerHTML = h;
    var first = body.querySelector("#shareLink, [data-share]:not(:disabled)");
    if (first && dlg.open) first.focus();
  }

  /** Read whether it's shared, and show that. */
  function check() {
    paint("checking");
    return ref().once("value").then(function (snap) {
      at.shared = snap.exists();
      paint();
    }, function () {
      paint("failed", "Couldn't check whether this playlist is shared. Check your connection.");
    });
  }

  /** Share it (true) or stop sharing (false). */
  function setShared(want) {
    at.busy = true;
    paint();
    var write = want ? ref().set(firebase.database.ServerValue.TIMESTAMP) : ref().remove();
    return write.then(function () {
      at.busy = false;
      at.shared = want;
      marked(want);
      paint();
      firetable.ui.toast(want ? "Shared. Copy the link to send it." : "Stopped sharing. The link doesn't work any more.", "success");
    }, function () {
      at.busy = false;
      paint();
      firetable.ui.toast(want ? "Couldn't share the playlist. Try again in a moment." : "Couldn't stop sharing. Try again in a moment.", "error");
    });
  }

  var ACTS = {
    retry: check,
    on: function () { setShared(true); },
    off: function () { setShared(false); },
    copy: function () {
      var input = document.getElementById("shareLink");
      var done = function () { firetable.ui.toast("Link copied", "success"); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(input.value).then(done, function () { input.select(); firetable.ui.toast("Couldn't copy: the link is selected, copy it yourself.", "error"); });
      } else {
        input.select();
        firetable.ui.toast("The link is selected: copy it with your keyboard or menu.", "notice");
      }
    },
    send: function () {
      navigator.share({ title: at.name, text: at.name + " · a playlist on " + (ftconfigs.roomName || "firetable"), url: link() }).catch(function () { /* closed: nothing sent */ });
    }
  };

  /**
   * Open Share for one of your playlists.
   * @param {string} id - "0" for the Default list
   * @param {string} [name]
   */
  firetable.actions.shareList = function (id, name) {
    if (!window.ftapi || !ftapi.uid) return firetable.ui.toast("Sign in to share your playlists.", "notice");
    return ftLazy.own("share-link-js", "js/share-link.js").then(function () {
      at = { id: String(id || "0"), name: name || firetable.utilities.listName(String(id || "0")) || "this playlist", shared: false, busy: false };
      if (!dlg) build();
      if (!dlg.open) dlg.showModal();
      return check();
    }, function () {
      firetable.ui.toast("Couldn't load Share. Check your connection and try again.", "error");
    });
  };
})();
