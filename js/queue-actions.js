/**
 * queue-actions.js — what a playlist row's buttons do, and the playlist's
 * small confirmations.
 *
 * - A row's buttons: preview, Top, Bottom, unflag, Delete, tags, Add to
 *   playlist, Swap and ⋮
 * - Each row's ⋮ menu (#trackMenuPopover; its items are firetable.songMenu's)
 * - Drag to reorder (mouse, touch: hold a row, keyboard: Alt+↑/↓)
 * - Delete a song (#deleteSongPopover) and Shuffle (#shuffleQueuePopover):
 *   one more press to be sure
 *
 * firetable.trackMenuRow is the row the ⋮ menu is open on (an Element;
 * js/set-end.js reads it), and firetable.deletingPvbar the row being deleted.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), playlist.js
 *   (bumpSongInQueue, deleteSong, deleteSongAndSearch, shuffleQueue,
 *   updateQueue, menuArrows), tag-editor.js, track-swaps.js (swapPrompt),
 *   steal-picker.js (openStealPicker), ui.js (positionPopover), helpers.js
 *   (dragSort)
 */

firetable.actions = firetable.actions || {};
firetable.ui = firetable.ui || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var trackMenuEl = null;

  /** A row's "Artist - Title": its tags, else the words shown. */
  function rowTags(row) {
    var words = row.querySelector('.listwords');
    return row.getAttribute('data-tags') || (words ? words.textContent : '');
  }

  /** Track info used by the "add to playlist" picker for a playlist row. */
  function rowTarget(row) {
    var track = (firetable.queue && firetable.queue[row.getAttribute('data-key')]) || {};
    return { cid: row.getAttribute('data-cid'), type: row.getAttribute('data-type'), title: rowTags(row), img: track.img || '', url: track.url || '' };
  }

  /** Open a popover beside `anchor`, its main button focused once it's placed. */
  function openBeside(pop, anchor, arrowId, focusSel) {
    pop.style.visibility = 'hidden';
    pop.showPopover();
    firetable.ui.positionPopover(anchor, pop, byId(arrowId), 'bottom').then(function () {
      var primary = pop.querySelector(focusSel);
      if (primary) primary.focus();
    });
  }

  /**
   * Show the delete-track confirmation popover.
   * @param {string} songid   - Track key
   * @param {string} tags     - Track tags
   * @param {number|string} type - MEDIA_YOUTUBE or MEDIA_SOUNDCLOUD
   * @param {HTMLElement} anchorEl - Element to anchor the popover to
   */
  firetable.actions.deleteSongPrompt = function (songid, tags, type, anchorEl) {
    var pop = byId('deleteSongPopover');
    if (!pop) return firetable.actions.deleteSong(songid);
    if (pop.matches(':popover-open')) pop.hidePopover();
    document.querySelectorAll('.pvbar.deleting').forEach(function (r) { r.classList.remove('deleting'); });
    var row = Array.prototype.find.call(document.querySelectorAll('.pvbar'), function (r) { return r.getAttribute('data-key') === songid; }) || null;
    if (row) row.classList.add('deleting');
    firetable.deletingPvbar = row;
    pop._ftSong = { songid: songid, tags: tags || '', type: type };
    openBeside(pop, anchorEl || (row && row.querySelector('.deletesong')), 'deleteSongArrow', '.deleteSongConfirm');
  };

  /**
   * Show the shuffle confirmation popover.
   * @param {HTMLElement} anchorEl - Element to anchor the popover to
   */
  firetable.actions.shuffleQueuePrompt = function (anchorEl) {
    var pop = byId('shuffleQueuePopover');
    if (!pop) return firetable.actions.shuffleQueue();
    if (pop.matches(':popover-open')) return pop.hidePopover();
    var btn = byId('shuffleQueue');
    if (btn) btn.classList.add('on');
    openBeside(pop, anchorEl || btn, 'shuffleQueueArrow', '.shuffleQueueConfirm');
  };

  /** Send a row's song to the bottom (the preview follows it to its new key). */
  function toBottom(row) {
    var oldID = row.getAttribute('data-key');
    ftapi.actions.moveTrackToBottom(oldID, function (newID) {
      if (firetable.preview && firetable.preview === oldID) {
        firetable.preview = newID;
        firetable.ui.previewIcon('pv' + newID, true);
      }
    }, row.getAttribute('data-cid'));
  }

  /** Delete, or close the delete popover when it's already open on this row. */
  function deleteRow(row, btn) {
    var pop = byId('deleteSongPopover');
    if (pop && pop.matches(':popover-open') && firetable.deletingPvbar === row) return pop.hidePopover();
    firetable.actions.deleteSongPrompt(row.getAttribute('data-key'), rowTags(row), row.getAttribute('data-type'), btn);
  }

  /** The tags editor, or close it when it's already open on this row. */
  function editRow(row, btn) {
    var pop = byId('tagEditorPopover');
    if (pop.matches(':popover-open') && firetable.editingPvbar === row) return pop.hidePopover();
    firetable.actions.editTagsPrompt(row.getAttribute('data-key'), rowTags(row), btn);
  }

  // what each of a row's buttons does, by its class
  var ROW_BUTTONS = {
    previewicon: function (row) { firetable.actions.pview(row.getAttribute('data-key'), false, row.getAttribute('data-type')); },
    bumpsongs: function (row) { firetable.actions.bumpSongInQueue(row.getAttribute('data-key'), row.getAttribute('data-cid')); },
    bottomsongs: toBottom,
    'track-warning': function (row, btn) {
      ftapi.actions.unflagTrack(row.getAttribute('data-key'));
      row.setAttribute('data-broken', '0');
      btn.outerHTML = '<span class="track-warning"></span>';
    },
    deletesong: deleteRow,
    edittags: editRow,
    closeeditor: function () { byId('tagEditorPopover').hidePopover(); },
    histeal: function (row, btn) { firetable.actions.openStealPicker(btn, rowTarget(row)); },
    swapsong: function (row, btn) { firetable.actions.swapPrompt(row.getAttribute('data-key'), btn); },
    'row-more': function (row, btn) { openTrackMenu(btn); }
  };
  var ROW_SEL = Object.keys(ROW_BUTTONS).map(function (c) { return '.' + c; }).join(', ');

  function bindRowButtons(list) {
    list.addEventListener('click', function (e) {
      var btn = e.target.closest(ROW_SEL);
      var row = btn && list.contains(btn) && btn.closest('.pvbar');
      if (!row) return;
      for (var cls in ROW_BUTTONS) {
        if (btn.classList.contains(cls)) return ROW_BUTTONS[cls](row, btn);
      }
    });
  }

  /** Each row's ⋮ menu: what it offers depends on the row (Swap, Swap the tags, Copy link). */
  function openTrackMenu(btn) {
    var row = btn.closest('.pvbar');
    if (trackMenuEl.matches(':popover-open')) {
      var sameRow = firetable.trackMenuRow === row;
      trackMenuEl.hidePopover();
      if (sameRow) return;
    }
    firetable.trackMenuRow = row;
    firetable.trackMenuBtn = btn;
    var link = row.querySelector('.tracklink-btn');
    var href = (link && link.getAttribute('href')) || '';
    var item = function (act) { return trackMenuEl.querySelector('[data-act="' + act + '"]') || {}; };
    if (item('open').setAttribute) item('open').setAttribute('href', href || '#');
    var label = trackMenuEl.querySelector('.ft-menu-open-label');
    if (label) label.textContent = (link && link.getAttribute('title')) || 'Open track';
    item('swap').hidden = !row.classList.contains('has-swap');
    item('swaptags').hidden = String(row.getAttribute('data-tags') || '').indexOf(' - ') < 1;
    item('copy').hidden = !/^https?:/.test(href);
    btn.classList.add('on');
    btn.setAttribute('aria-expanded', 'true');
    trackMenuEl.style.visibility = 'hidden';
    trackMenuEl.showPopover();
    firetable.ui.positionPopover(btn, trackMenuEl, byId('trackMenuArrow'), 'bottom-end').then(function () {
      var first = trackMenuEl.querySelector('[role="menuitem"]');
      if (first) first.focus();
    });
  }

  // what each of the ⋮ menu's items does, with the row it's open on
  var MENU_ACTS = {
    bottom: function (row) { toBottom(row); },
    add: function (row, btn) { firetable.actions.openStealPicker(btn, rowTarget(row)); },
    'delete': function (row, btn) { firetable.actions.deleteSongPrompt(row.getAttribute('data-key'), rowTags(row), row.getAttribute('data-type'), btn); },
    swap: function (row, btn) { firetable.actions.swapPrompt(row.getAttribute('data-key'), btn); },
    tags: function (row, btn) { firetable.actions.editTagsPrompt(row.getAttribute('data-key'), rowTags(row), btn); },
    swaptags: function (row) { firetable.actions.swapTrackTags(row); },
    copy: function (row) { firetable.songMenu.copyLink(row.querySelector('.tracklink-btn').getAttribute('href')); },
    sheet: function (row) {
      var t = rowTarget(row);
      firetable.songMenu.sheet(t.cid, t.type, t.title, t.url, t.img);
    },
    delsearch: function (row) { firetable.actions.deleteSongAndSearch(row.getAttribute('data-key'), row.getAttribute('data-tags') || '', row.getAttribute('data-type')); }
  };

  function bindTrackMenu() {
    trackMenuEl = byId('trackMenuPopover');
    // its items come from the one song menu (firetable.songMenu, 2.8)
    trackMenuEl.querySelector('.ft-menu').innerHTML = firetable.songMenu.html(
      ['sheet', 'add', 'open', 'copy', 'tags', 'swaptags', 'swap', 'bottom', 'delsearch', 'delete']);
    trackMenuEl.addEventListener('toggle', function (e) {
      var btn = firetable.trackMenuBtn;
      if (e.newState !== 'closed' || !btn) return;
      btn.classList.remove('on');
      btn.setAttribute('aria-expanded', 'false');
    });
    trackMenuEl.addEventListener('click', function (e) {
      var item = e.target.closest('[data-act]');
      if (!item || !trackMenuEl.contains(item)) return;
      var act = item.getAttribute('data-act'), row = firetable.trackMenuRow;
      trackMenuEl.hidePopover();
      if (!row || act === 'open') return; // the link opens the track itself
      e.preventDefault();
      if (MENU_ACTS[act]) MENU_ACTS[act](row, firetable.trackMenuBtn);
    });
    firetable.ui.menuArrows(trackMenuEl, '[role="menuitem"]:not([hidden])');
  }

  /** Drag to reorder: rows sit in blocks (.pvchunk), and a row can be dropped into any block. */
  function bindDrag(list) {
    firetable.utilities.dragSort(list, {
      items: '.pvbar',
      cancel: 'button, a, input, textarea, select, label, [contenteditable], .edittags',
      keys: true,
      // off while the list is sorted for viewing (a drop there has no play-order meaning), and while selecting
      disabled: function () {
        return (firetable.queueSort && firetable.queueSort !== "order") || list.classList.contains('cr-selecting');
      },
      onStart: function (row) {
        var block = row.closest('.pvchunk');
        if (block) block.classList.add('sort-src');
      },
      onEnd: function () {
        list.querySelectorAll(':scope > .pvchunk.sort-src').forEach(function (b) { b.classList.remove('sort-src'); });
      },
      onUpdate: function () { firetable.actions.updateQueue(); }
    });
  }

  /** A confirmation popover: its buttons, Escape to close and Enter to confirm. */
  function confirmPopover(id, acts, onClose) {
    var pop = byId(id);
    if (!pop) return;
    pop.addEventListener('click', function (e) {
      for (var sel in acts) {
        if (e.target.closest(sel)) { acts[sel](pop); pop.hidePopover(); return; }
      }
    });
    pop.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      if (e.key === 'Escape') return pop.hidePopover();
      var yes = pop.querySelector(Object.keys(acts)[0]);
      if (yes) yes.click();
    });
    pop.addEventListener('toggle', function (e) { if (e.newState === 'closed') onClose(); });
  }

  function bindConfirmations() {
    confirmPopover('deleteSongPopover', {
      '.deleteSongConfirm': function (pop) { if (pop._ftSong) firetable.actions.deleteSong(pop._ftSong.songid); },
      '.deleteSongAndSearch': function (pop) {
        var s = pop._ftSong;
        if (s) firetable.actions.deleteSongAndSearch(s.songid, s.tags, s.type);
      },
      '.deleteSongCancel': function () {}
    }, function () {
      if (firetable.deletingPvbar) firetable.deletingPvbar.classList.remove('deleting');
      firetable.deletingPvbar = null;
    });
    confirmPopover('shuffleQueuePopover', {
      '.shuffleQueueConfirm': function () { firetable.actions.shuffleQueue(); },
      '.shuffleQueueCancel': function () {}
    }, function () {
      var btn = byId('shuffleQueue');
      if (btn) btn.classList.remove('on');
    });
    var shuffle = byId('shuffleQueue');
    if (shuffle) shuffle.addEventListener('click', function () { firetable.actions.shuffleQueuePrompt(this); });
  }

  /** Bind the playlist's rows, their ⋮ menu, dragging and the confirmations (once, from setupPlaylistEvents). */
  firetable.ui.setupQueueActions = function () {
    var list = byId('mainqueue');
    bindDrag(list);
    bindRowButtons(list);
    bindTrackMenu();
    bindConfirmations();
  };
})();
