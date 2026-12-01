/**
 * user-tip.js — a person's card (#ft-user-tip): who they are, their role,
 * whether they're here, their cards and DJ page, and where they are on the
 * decks; with @ in chat, block, and the mods' deck actions.
 *
 * Opens from a face in the people list, the waitlist or the decks (and the
 * Turntable theme's floor, through firetable.ui.tooltip.user). The deck and
 * waitlist are redrawn whenever they change, which takes the card's anchor
 * away: an open card follows its person to wherever they show up now
 * (refresh, from js/people.js and js/stage-deck.js).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), people.js (status,
 *   plays, bus), room.js (djStatus), ui.js (addDj, removeDj, stepDown),
 *   tooltips.js (hover), bus-menu.js (busMenu), helpers.js
 */

firetable.userTip = (function () {
  var byId = function (id) { return document.getElementById(id); };
  var esc = function (s) { return firetable.utilities.htmlEscape(s); };
  var tipEl, tipTooltipEl;
  var cardCounts = {};
  var anchorEl = null; // what the card is anchored to now
  var bound = false;

  // Mods can act on someone of lower rank (#121); the bot checks rank too
  var rank = function (u) { return !u ? 0 : u.supermod ? 2 : u.mod ? 1 : 0; };

  /** Point the card's tail at what it's beside. */
  function setTailSide(anchor) {
    if (!anchor || !tipEl) return;
    var a = anchor.getBoundingClientRect(), p = tipEl.getBoundingClientRect();
    var dx = (p.left + p.width / 2) - (a.left + a.width / 2);
    var dy = (p.top + p.height / 2) - (a.top + a.height / 2);
    var side = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom');
    tipEl.classList.remove('tail-left', 'tail-right', 'tail-top', 'tail-bottom');
    tipEl.classList.add('tail-' + side);
  }

  /** Whether you can block them, and the block button's words. */
  function blockState(user, uid) {
    if (ftapi.blockedUsers && ftapi.blockedUsers[uid]) return { canToggle: true, title: 'Unblock' };
    if (uid === ftapi.uid) return { canToggle: false, title: 'You cannot block yourself.' };
    if (user.hostbot) return { canToggle: false, title: 'You cannot block the room bot.' };
    if (user.supermod) return { canToggle: false, title: 'You cannot block a supermod.' };
    if (user.mod) return { canToggle: false, title: 'You cannot block a moderator.' };
    return { canToggle: true, title: 'Block' };
  }

  /** Where they DJ: on the deck (playing now or not, this turn's plays) or in line. */
  function djFacts(uid, dj) {
    var facts = [];
    if (dj.where === 'deck') {
      var playingNow = !!(firetable.song && firetable.song.djid === uid);
      facts.push({ label: 'DJ', val: playingNow ? 'Playing now' : 'On deck' });
      facts.push({ label: 'This turn', val: esc(firetable.people.plays(dj.entry.plays || 0, firetable.playlimit).shown) });
    } else if (dj.where === 'waitlist') {
      facts.push({ label: 'DJ', val: 'Waitlist, ' + dj.pos + ' of ' + dj.count });
    }
    return facts;
  }

  /** The card's lines, as HTML (every value escaped or the card's own). */
  function factsHtml(uid, user, dj, leaving) {
    var role = user.hostbot ? 'Bot' : user.supermod ? 'Supermod' : user.mod ? 'Mod' : 'Member';
    var facts = [{ label: 'Name', val: esc(user.username || '') }];
    if (user.joined) facts.push({ label: 'Joined', val: firetable.utilities.format_date(user.joined) });
    facts.push({ label: 'Role', val: role });
    // Here or away, and for how long (js/people.js: the same rule as the members' list)
    if (!user.hostbot && firetable.people) facts.push({ label: 'Status', val: firetable.people.status(uid).label });
    facts.push({ label: 'Cards', val: '<span class="utt-cards-val">…</span>' }); // counted below
    // Their Discover page: what they play most, their sound, similar DJs
    var djPage = firetable.discover && firetable.discover.djPage && firetable.discover.djPage(uid, user.username);
    if (djPage) facts.push({ label: 'Plays', val: '<a class="utt-djpage" href="' + esc(djPage) + '">Their DJ page</a>' });
    // DJ status last: the same card for the deck and the waitlist (#259)
    facts = facts.concat(djFacts(uid, dj));
    if (leaving) facts.push({ label: 'Leaving', val: esc(leaving.charAt(0).toUpperCase() + leaving.slice(1)) });
    return facts.map(function (f) {
      return '<div class="utt-fact"><span class="utt-label">' + f.label + '</span><span class="utt-val">' + f.val + '</span></div>';
    }).join('');
  }

  /** A button on the card: its title, and whether it's off. */
  function button(sel, title, disabled) {
    tipEl.querySelectorAll(sel).forEach(function (b) {
      if (disabled != null) {
        b.classList.toggle('is-disabled', disabled);
        b.setAttribute('aria-disabled', disabled ? 'true' : 'false');
      }
      if (title != null) b.setAttribute('title', title);
    });
  }

  /** @ and block: off for someone you've blocked, and for yourself. */
  function setChatButtons(uid, user) {
    var isBlocked = !!(ftapi.blockedUsers && ftapi.blockedUsers[uid]);
    var isSelf = uid === ftapi.uid;
    var block = blockState(user, uid);
    tipEl.classList.toggle('is-blocked', isBlocked);
    tipEl.classList.toggle('is-self', isSelf);
    tipEl.classList.toggle('can-block', !isSelf);
    button('.utt-at-btn', isBlocked ? 'Cannot @ mention blocked users. Unblock them first.' : '@ in chat', isBlocked);
    button('.utt-block-btn', block.title, !block.canToggle);
  }

  /**
   * The mods' and your own deck actions. Deck and waitlist DJs get the same
   * ones (#259): the bot's !remove, !removeme and bus commands cover both.
   */
  function setDeckButtons(uid, user, dj, leaving) {
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    var isMod = !!(me && (me.mod || me.supermod));
    var isSelf = uid === ftapi.uid, isDj = !!dj.where, onWaitlist = dj.where === 'waitlist';
    var name = user.username || 'them';
    tipEl.classList.toggle('can-add-to-deck', isMod && !isSelf && !isDj);
    tipEl.classList.toggle('can-remove-from-deck', isMod && !isSelf && isDj && rank(user) <= rank(me));
    tipEl.classList.toggle('can-step-down', isSelf && isDj);
    tipEl.classList.toggle('can-bus-other', isMod && !isSelf && isDj && rank(user) < rank(me));
    tipEl.classList.toggle('departure-on', !!leaving);
    button('.utt-remove-deck-btn', onWaitlist ? 'Remove from waitlist' : 'Remove from deck');
    button('.utt-stepdown-btn', onWaitlist ? 'Leave the waitlist' : 'Step down from deck');
    button('.utt-bus-btn', isSelf
      ? (leaving ? "You're stepping down " + leaving + ': change or stay' : 'Catch the bus: after this song, a few more, or in a while')
      : (leaving ? name + ' steps down ' + leaving + ': change or let them stay' : 'Send ' + name + ' home: after a song or more, or in a while'));
    button('.utt-deck-btn', 'Add to deck', false);
  }

  /** How many cards they have (counted once, then kept). */
  function fillCardCount(uid) {
    var put = function (n) {
      if (tipEl.getAttribute('data-for') !== uid) return;
      tipEl.querySelectorAll('.utt-cards-val').forEach(function (v) { v.textContent = n; });
    };
    if (cardCounts.hasOwnProperty(uid)) return put(cardCounts[uid]);
    ftapi.db().ref('cards').orderByChild('owner').equalTo(uid).once('value').then(function (snap) {
      cardCounts[uid] = snap.numChildren();
      put(cardCounts[uid]);
    });
  }

  /** Open (or refresh) the card for `uid`, beside `anchor`. */
  function open(anchor, uid) {
    var user = ftapi.users && ftapi.users[uid];
    if (!user || !tipEl) return;
    var dj = firetable.ui.djStatus(uid);
    var leaving = firetable.people.bus(dj.entry, dj.where === 'deck' && !!firetable.song && firetable.song.djid === uid);
    var facts = tipEl.querySelector('.utt-facts');
    if (facts) facts.innerHTML = factsHtml(uid, user, dj, leaving);
    tipEl.setAttribute('data-for', uid);
    // CSS anchor positioning: the card sits beside what was pressed
    if (anchorEl && anchorEl !== anchor) anchorEl.style.removeProperty('anchor-name');
    anchorEl = anchor;
    anchor.style.setProperty('anchor-name', '--ft-user-anchor');
    if (!tipEl.matches(':popover-open')) tipEl.showPopover();
    requestAnimationFrame(function () { setTailSide(anchor); });
    setChatButtons(uid, user);
    setDeckButtons(uid, user, dj, leaving);
    fillCardCount(uid);
  }

  /** Where they show now: their seat on the decks, their place in line, or the people list. */
  function findAnchor(uid) {
    var id = window.CSS && CSS.escape ? CSS.escape(uid) : uid;
    var candidates = [
      '#ondeck .ondeck-slot[data-djid="' + id + '"]',
      '#usersWaitlist .waitlist-item[data-userid="' + id + '"] .ft-avatar',
      '#allUsersWrap .prson[data-userid="' + id + '"] .ft-avatar'
    ];
    for (var i = 0; i < candidates.length; i++) {
      var el = document.querySelector(candidates[i]);
      if (el && el.getClientRects().length) return el;
    }
    return null;
  }

  /** Keep an open card on the same person, wherever they are now. */
  function refresh() {
    if (!tipEl || !tipEl.matches(':popover-open')) return;
    var uid = tipEl.getAttribute('data-for');
    if (!uid || !(ftapi.users && ftapi.users[uid])) return tipEl.hidePopover();
    var anchor = anchorEl && anchorEl.isConnected && anchorEl.getClientRects().length ? anchorEl : findAnchor(uid);
    if (!anchor) return tipEl.hidePopover();
    open(anchor, uid);
  }

  /** The person the card is for, if they're still here (with a name). */
  function shownUser() {
    var uid = tipEl.getAttribute('data-for');
    var user = uid && ftapi.users && ftapi.users[uid];
    return user && user.username ? { uid: uid, user: user } : null;
  }

  function toggleBlock() {
    var who = shownUser();
    if (!who) return;
    var blocked = !!(ftapi.blockedUsers && ftapi.blockedUsers[who.uid]);
    ftapi.actions[blocked ? 'unblockUser' : 'blockUser'](who.user.username, function () {});
    tipEl.classList.toggle('is-blocked', !blocked);
    tipEl.classList.toggle('no-interact', !blocked);
    button('.utt-block-btn', blocked ? 'Block' : 'Unblock');
  }

  var ACTIONS = {
    'chat-at': function () {
      var who = shownUser();
      if (!who) return;
      tipEl.hidePopover();
      firetable.ui.mentionInChat(who.user.username);
    },
    'add-to-deck': function () {
      var who = shownUser();
      if (!who) return;
      firetable.actions.addDj(who.user.username);
      tipEl.hidePopover();
    },
    'remove-from-deck': function () {
      var who = shownUser();
      if (!who) return;
      firetable.actions.removeDj(who.user.username);
      tipEl.hidePopover();
    },
    'toggle-bus': function (btn) {
      // the bus menu (js/bus-menu.js), where the card was opened from
      var uid = tipEl.getAttribute('data-for');
      var anchor = anchorEl && anchorEl.isConnected ? anchorEl : btn;
      tipEl.hidePopover();
      firetable.busMenu.open(anchor, uid, uid !== ftapi.uid && ftapi.users[uid] ? ftapi.users[uid].username : '');
    },
    'step-down': function () {
      firetable.actions.stepDown();
      tipEl.hidePopover();
    },
    'toggle-block': function () {
      toggleBlock();
      tipEl.hidePopover();
    }
  };
  // these do nothing while they're off
  var GUARDED = { 'chat-at': true, 'add-to-deck': true, 'toggle-block': true };

  /** The card's own buttons: their tooltips (placed by hand) and what they do. */
  function bindCard() {
    tipEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      var act = btn && tipEl.contains(btn) && btn.getAttribute('data-action');
      if (!act || !ACTIONS[act]) return;
      if (GUARDED[act] && btn.classList.contains('is-disabled')) return;
      ACTIONS[act](btn);
    });
    firetable.ui.tooltip.hover(tipEl, '.utt-icon-btn', function () {
      var text = this.getAttribute('data-ft-title') || this.getAttribute('title');
      if (!text) return;
      if (this.getAttribute('title')) {
        this.setAttribute('data-ft-title', text);
        this.removeAttribute('title');
      }
      var rect = this.getBoundingClientRect();
      tipTooltipEl.textContent = text;
      tipTooltipEl.style.left = (rect.left + rect.width / 2) + 'px';
      tipTooltipEl.style.top = rect.top + 'px';
      tipTooltipEl.classList.add('is-visible');
    }, '.utt-icon-btn', function () {
      if (this.getAttribute('data-ft-title')) {
        this.setAttribute('title', this.getAttribute('data-ft-title'));
        this.removeAttribute('data-ft-title');
      }
      tipTooltipEl.classList.remove('is-visible');
      tipTooltipEl.style.left = '';
      tipTooltipEl.style.top = '';
    });
    // Closed (light-dismiss or Escape): the anchor and the button tooltips let go
    tipEl.addEventListener('toggle', function (e) {
      if (e.newState !== 'closed') return;
      if (anchorEl) anchorEl.style.removeProperty('anchor-name');
      anchorEl = null;
      tipTooltipEl.classList.remove('is-visible');
      tipTooltipEl.removeAttribute('data-anchor');
      tipEl.querySelectorAll('[data-ft-title]').forEach(function (b) {
        b.setAttribute('title', b.getAttribute('data-ft-title'));
        b.removeAttribute('data-ft-title');
      });
    });
  }

  /** Listen on `root` for clicks on `sel` inside it: the person's id comes from `uidOf`. */
  function opener(root, sel, uidOf) {
    if (!root) return;
    root.addEventListener('click', function (e) {
      var el = e.target.closest(sel);
      if (!el || !root.contains(el)) return;
      var uid = uidOf(el);
      if (uid) open(el, uid);
    });
  }

  /** The faces that open a card: the people list, the waitlist, the decks. */
  function bindOpeners() {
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
      if (e.target.closest && e.target.closest('.utt-djpage') && tipEl.matches(':popover-open')) tipEl.hidePopover();
    });
  }

  return {
    /** Bind the card once (firetable.ui.tooltip.bind). */
    bind: function () {
      tipEl = byId('ft-user-tip');
      tipTooltipEl = byId('ft-user-tip-tooltip');
      if (bound || !tipEl || !tipTooltipEl) return;
      bound = true;
      bindCard();
      bindOpeners();
    },
    open: open,
    refresh: refresh
  };
})();
