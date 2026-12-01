/**
 * tooltips.js — the room's small tooltips (Floating UI), one element
 * (#ft-tooltip) placed beside whatever the pointer is over:
 *
 * - Chat: what was playing when a message was posted (#139; a tap on touch
 *   screens, as a toast)
 * - The stage: a DJ's plays on their plaque, the faces in line with their
 *   name and plays, and the deck's buttons
 * - Titles in the theme box, the playlist, Recent and the people list: shown
 *   as this tooltip instead of the browser's (the title steps aside while it
 *   shows)
 * - A playlist row's full "Artist - Title" when its name is cut short
 *
 * A person's card (the user tip) is js/user-tip.js, loaded the first time a
 * face is pressed; the faces' clicks are here, and firetable.ui.tooltip.user
 * and refreshUserTip hand over to it.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), Floating UI
 *   (FloatingUIDOM), helpers.js (songPlayingAt), people.js (plays), ui.js
 *   (toast, strip)
 */

firetable.ui = firetable.ui || {};

firetable.ui.tooltip = (function () {
  var tipEl;
  var byId = function (id) { return document.getElementById(id); };

  // Touch screens fire a fake hover on tap, which would leave tips stuck open
  var noHover = window.matchMedia('(hover: none)');

  function show(anchor, text) {
    if (noHover.matches || !tipEl) return;
    tipEl.textContent = text;
    tipEl.style.visibility = 'hidden';
    tipEl.classList.add('is-visible');
    FloatingUIDOM.computePosition(anchor, tipEl, {
      placement: 'top',
      strategy: 'fixed',
      middleware: [
        FloatingUIDOM.offset(6),
        FloatingUIDOM.flip(),
        FloatingUIDOM.shift({ padding: 8 })
      ]
    }).then(function (pos) {
      tipEl.style.left = pos.x + 'px';
      tipEl.style.top  = pos.y + 'px';
      tipEl.style.visibility = 'visible';
    });
  }

  function hide() {
    if (tipEl) tipEl.classList.remove('is-visible');
  }

  /**
   * The pointer going into and out of elements that match, inside `root`
   * (mouseover and mouseout, as jQuery's hover delegation did: once as it
   * enters the element, not again as it crosses the element's children).
   * @param {Element|Document} root
   * @param {string} enterSel - what `enter` is for
   * @param {Function} enter - called with the element as `this`
   * @param {string} [leaveSel] - what `leave` is for (enterSel when not given)
   * @param {Function} [leave]
   */
  function hover(root, enterSel, enter, leaveSel, leave) {
    if (!root) return;
    var on = function (type, sel, fn) {
      root.addEventListener(type, function (e) {
        var rel = e.relatedTarget;
        for (var el = e.target; el && el !== root && el.matches; el = el.parentElement) {
          if (el.matches(sel) && !(rel && el.contains(rel))) fn.call(el, e);
        }
      });
    };
    on('mouseover', enterSel, enter);
    if (leave) on('mouseout', leaveSel || enterSel, leave);
  }

  /** A title shown as this tooltip: the title steps aside while it shows, and comes back after. */
  function titleTips(root) {
    hover(root, '[title]', function () {
      var text = this.getAttribute('title');
      this.setAttribute('data-ft-title', text);
      this.removeAttribute('title');
      show(this, text);
    }, '[data-ft-title]', function () {
      this.setAttribute('title', this.getAttribute('data-ft-title'));
      this.removeAttribute('data-ft-title');
      hide();
    });
  }

  // ── Chat: what was playing when a message was posted (#139) ──
  function playingText(el) {
    var song = firetable.utilities.songPlayingAt(el.getAttribute('data-time'));
    if (!song) return '';
    return '♪ ' + firetable.ui.strip(song.artist + ' - ' + song.title) + (song.dj ? ' · DJ ' + song.dj : '');
  }
  // A message from before this song needs Recent, which loads on first use
  function withPlays(el, done) {
    var time = Number(el.getAttribute('data-time'));
    var now = firetable.song;
    if (ftapi.feedStarted('history') || (now && now.cid != 0 && time >= Number(now.started))) return done();
    ftapi.watchFeed('history').then(done);
  }
  function bindChatTimes() {
    var chats = byId('chats');
    hover(chats, '.chatTime[data-time]', function () {
      var el = this;
      withPlays(el, function () {
        var text = playingText(el);
        if (text && el.matches(':hover')) show(el, text);
      });
    }, '.chatTime', hide);
    if (!chats) return;
    chats.addEventListener('click', function (e) {
      // touch screens have no hover: tap the time instead
      var el = e.target.closest('.chatTime[data-time]');
      if (!el || !noHover.matches) return;
      withPlays(el, function () {
        var text = playingText(el);
        if (text) firetable.ui.toast(text);
      });
    });
  }

  // ── The stage: a DJ's plays on their plaque, the faces in line ──
  function bindStage() {
    hover(document, '#deck .djname', function () {
      var plays = this.parentElement && this.parentElement.querySelector(':scope > .playcount');
      var text = plays ? plays.textContent.trim() : '';
      if (text) show(this, text);
    }, '#deck .djname', hide);
    var slot = '#deck .ondeck-slot:not(.empty), #ondeck .ondeck-slot:not(.empty)';
    hover(document, slot, function () {
      var name  = this.getAttribute('aria-label') || '';
      var plays = parseInt(this.getAttribute('data-plays'), 10);
      var text  = name + (plays ? ' · ' + firetable.people.plays(plays, firetable.playlimit).shown : ''); // the people list's words (it was "2/∞")
      if (text) show(this, text);
    }, slot, hide);
  }

  // ── Playlist: a row's whole name when it's cut short ──
  function bindQueueNames() {
    hover(byId('queuelist'), '.listwords', function () {
      // rows show Title · Artist; the tip gives the stored "Artist - Title"
      var name = this.querySelector('.q-name') || this;
      if (name.scrollWidth <= name.offsetWidth) return;
      var row = this.closest('.pvbar');
      show(this, (row && row.getAttribute('data-tags')) || this.textContent.trim());
    }, '.listwords', hide);
  }

  /** Listen on `root` for clicks on `sel` inside it: the person's id comes from `uidOf`. */
  function opener(root, sel, uidOf) {
    if (!root) return;
    root.addEventListener('click', function (e) {
      var el = e.target.closest(sel);
      if (!el || !root.contains(el)) return;
      var uid = uidOf(el);
      if (uid) firetable.userTip.open(el, uid);
    });
  }

  /** The faces that open a person's card (js/user-tip.js): the people list, the waitlist, the decks. */
  function bindCardOpeners() {
    var attrOf = function (rowSel, attr) { return function (el) { var row = el.closest(rowSel); return row && row.getAttribute(attr); }; };
    opener(byId('allUsersWrap'), '.prson .ft-avatar', attrOf('.prson', 'data-userid'));
    var waitlist = byId('usersWaitlist');
    opener(waitlist, '.waitlist-item[data-userid] .ft-avatar', attrOf('.waitlist-item', 'data-userid'));
    if (waitlist) {
      waitlist.addEventListener('keydown', function (e) {
        var face = e.target.closest('.waitlist-item[data-userid] .ft-avatar[role="button"]');
        if (!face || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        face.click();
      });
    }
    opener(document, '#deck .ondeck-slot:not(.empty), #ondeck .ondeck-slot:not(.empty)', function (el) { return el.getAttribute('data-djid'); });
    // their DJ page opens in Discover; the card's job is done
    document.addEventListener('click', function (e) {
      var tip = byId('ft-user-tip');
      if (e.target.closest && e.target.closest('.utt-djpage') && tip && tip.matches(':popover-open')) tip.hidePopover();
    });
  }

  function bind() {
    tipEl = byId('ft-tooltip');
    bindChatTimes();
    bindStage();
    bindQueueNames();
    ['deck', 'themebox', 'queuelist', 'thehistoryWrap', 'allUsersWrap'].forEach(function (id) { titleTips(byId(id)); });
    // Recent: a DJ's face says their name
    hover(byId('thehistoryWrap'), '.dj-avatar-tip[aria-label]', function () {
      var text = this.getAttribute('aria-label');
      if (text) show(this, text);
    }, '.dj-avatar-tip', hide);
    bindCardOpeners();
  }

  return {
    bind: bind, show: show, hide: hide, hover: hover,
    // Keep an open user card in step with the deck and waitlist
    refreshUserTip: function () { if (firetable.userTip) firetable.userTip.refresh(); },
    // a person's card beside `anchorEl`
    user: function (anchorEl, userid) { if (firetable.userTip) firetable.userTip.open(anchorEl, userid); }
  };
})();
