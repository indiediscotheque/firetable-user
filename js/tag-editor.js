/**
 * tag-editor.js — fixing a song's tags ("Artist - Song Title") in the tag
 * editor (#tagEditorPopover; ui.js opens it, firetable.ui.openTagEditor).
 *
 * Saved where the song is: a track in your playlist is renamed (with Undo),
 * a play in Recent is corrected in the history, the song playing now goes to
 * the bot (!fixtags), and a song from elsewhere (Discover) is saved by
 * whatever opened the editor (firetable.tagEditTarget).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js
 *   (openTagEditor, toast), helpers.js (apTitleCase)
 */

firetable.actions = firetable.actions || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };

  /**
   * Rename a track in the playlist on show, with Undo.
   * @param {Element} row - its row in #mainqueue
   * @param {string} name - "Artist - Title"
   */
  firetable.actions.renameQueueTrack = function (row, name) {
    var key = row.getAttribute('data-key');
    var cid = row.getAttribute('data-cid');
    ftapi.actions.renameTrack(key, name, cid).then(function (old) {
      if (old === null) {
        firetable.ui.toast("That track has moved or gone. Nothing changed.", "error");
        return;
      }
      firetable.ui.toast("Renamed: " + name, "success", { action: { label: "Undo", fn: function () {
        ftapi.actions.renameTrack(key, old, cid);
      } } });
    }, function () {});
  };

  /** "Title - Artist" (how many uploads are named) → "Artist - Title". */
  function swapped(tag) {
    var sep = tag.indexOf(' - ');
    return sep < 1 ? null : tag.slice(sep + 3).trim() + ' - ' + tag.slice(0, sep).trim();
  }

  /**
   * Swap a playlist row's tags around ("Title - Artist" → "Artist - Title").
   * @param {Element} row - its row in #mainqueue
   */
  firetable.actions.swapTrackTags = function (row) {
    var tag = swapped(String(row.getAttribute('data-tags') || ''));
    if (tag) firetable.actions.renameQueueTrack(row, tag);
  };

  /**
   * Show the tag editor on a row (in your playlist or in Recent).
   * @param {string} songid - data-key of the row
   * @param {string} tag    - Current "Artist - Title" string
   * @param {Element} [anchorEl] - what it opens beside (its own row first: the same track can be in Recent more than once)
   */
  firetable.actions.editTagsPrompt = function (songid, tag, anchorEl) {
    var pop = byId('tagEditorPopover');
    if (pop.matches(':popover-open')) pop.hidePopover();
    firetable.tagEditNowPlaying = null;
    firetable.tagEditTarget = null;
    document.querySelectorAll('.pvbar.editing').forEach(function (r) { r.classList.remove('editing'); });
    var row = anchorEl ? anchorEl.closest('.pvbar') : null;
    if (!row) row = Array.prototype.find.call(document.querySelectorAll('.pvbar'), function (r) { return r.getAttribute('data-key') === songid; }) || null;
    if (row) row.classList.add('editing');
    firetable.editingPvbar = row; // the row being edited (an Element), or null
    firetable.ui.openTagEditor(anchorEl || (row && row.querySelector('.edittags')), tag, 'bottom');
  };

  /** Tag from the editor, or null (with a hint) when it isn't "Artist - Song Title". */
  function readTag(input) {
    var tag = String(input.value || "").replace(/\s+/g, " ").trim();
    var sep = tag.indexOf(" - ");
    var ok = sep > 0 && tag.slice(sep + 3).trim().length > 0;
    input.toggleAttribute("aria-invalid", !ok);
    if (!ok) {
      firetable.ui.toast("Check yr tags: use Artist - Song Title.", "error");
      input.focus();
      return null;
    }
    return tag;
  }

  /** The song playing now: the bot fixes it, if it's still playing. */
  function saveNowPlaying(np, tag) {
    if (firetable.song && String(firetable.song.cid) === String(np.cid)) {
      ftapi.actions.sendBotCommand("!fixtags " + tag);
      firetable.ui.toast("Tags sent: " + tag, "success");
    } else {
      firetable.ui.toast("That song has ended. Fix it from Recent instead.", "error");
    }
  }

  /**
   * A row: in your playlist, the track's name, before it's played (the hostbot
   * plays it under that name, and its first play here saves those tags); in
   * Recent, the play's tags in the history.
   */
  function saveRow(row, tag) {
    if (row.closest('#mainqueue')) {
      if (tag !== row.getAttribute('data-tags')) firetable.actions.renameQueueTrack(row, tag);
      return;
    }
    if (tag === row.getAttribute('data-tag')) return;
    ftapi.actions.editTag(row.getAttribute('data-type'), row.getAttribute('data-cid'), tag,
      row.getAttribute('data-histid'), row.getAttribute('data-list'), function (error) {
        if (error) firetable.ui.toast("Couldn't save those tags. Please try again.", "error");
      });
    row.setAttribute('data-tag', tag);
  }

  /** Save (or Enter, or the keyboard's Done key) in the editor. */
  function save(form) {
    var pop = byId('tagEditorPopover');
    var tag = readTag(form.querySelector(".tagMachine"));
    if (!tag) return;
    // a song from elsewhere (Discover): its opener saves it
    var target = firetable.tagEditTarget, np = firetable.tagEditNowPlaying, row = firetable.editingPvbar;
    pop.hidePopover();
    if (target) target.save(tag);
    else if (np) saveNowPlaying(np, tag);
    else if (row) saveRow(row, tag);
  }

  /** The editor's own buttons: Cancel, swap Artist and Title, and title case. */
  function editorButton(btn) {
    var input = byId("tagMachine");
    if (btn.classList.contains("tagCancel")) return byId('tagEditorPopover').hidePopover();
    // "Song Title - Artist" (how many uploads are named) → "Artist - Song Title"
    if (btn.classList.contains("tagSwap")) input.value = swapped(String(input.value || "")) || input.value;
    // "the cure - friday i'm in love" → "The Cure - Friday I'm in Love" (AP)
    else if (btn.classList.contains("tagCase")) input.value = firetable.utilities.apTitleCase(input.value);
    else return;
    input.removeAttribute("aria-invalid");
    input.focus();
  }

  /** Bind the tag editor (once, from setupPlaylistEvents). */
  firetable.ui.setupTagEditor = function () {
    var form = byId("tagEditorForm"), pop = byId('tagEditorPopover');
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        save(this);
      });
      form.addEventListener("input", function (e) {
        if (e.target.classList.contains("tagMachine")) e.target.removeAttribute("aria-invalid");
      });
      form.addEventListener("click", function (e) {
        var btn = e.target.closest(".tagCancel, .tagSwap, .tagCase");
        if (btn) editorButton(btn);
      });
    }
    // closed (saved, cancelled or dismissed): it's done with what it was editing
    pop.addEventListener('toggle', function (e) {
      if (e.newState !== 'closed') return;
      firetable.tagEditNowPlaying = firetable.tagEditTarget = null;
      if (firetable.editingPvbar) firetable.editingPvbar.classList.remove('editing');
      firetable.editingPvbar = null;
    });
  };
})();
