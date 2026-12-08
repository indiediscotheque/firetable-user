/**
 * card-case.js — your card case (the Cards view, #cardsMain): every DJ card
 * you own, searchable by text, by DJ and sortable, with a Stats panel
 * folded under the filters. Each card's actions: share it in chat, gift it
 * to the DJ playing (a popover asks first), view it larger (← / → step
 * through the cards shown, and it tilts toward the pointer), and feature it
 * on your DJ page in Discover (up to 6, users/<uid>/featured).
 *
 * Touch screens have no hover: a tap on a card shows or hides its actions.
 *
 * Each card's own details sit on its spot as data-* (cardkey, djname,
 * title, artist, cardnum, temp, num, search), for the filters and sorting.
 *
 * Loaded the first time the case or a card's larger view opens (js/lazy.js:
 * firetable.actions.cardCase and viewLargerCard stand in until then). What
 * they have besides the cards (the Card of the Week, Trades, your wish list
 * and sets; wanting a card and offering a trade) is js/card-more.js.
 *
 * Depends on: state.js (firetable), helpers.js, cards.js
 *   (firetable.actions.displayCard draws each card), ui.js (toast,
 *   positionPopover, strip), firetable.js (ftapi)
 */

firetable.actions = firetable.actions || {};

/**
 * What a card's temp means (1.12): the bot sets it at random when it prints a
 * card (the hostbot's card printing): most land at 110–130°, about 1 in 5 at
 * 131–230°, about 1 in 20 at 231–420°. The hotter, the rarer.
 */
var TEMP_MEANS = "A card's temp is set at random when it's printed: most are 110–130°, about 1 in 5 are 131–230°, about 1 in 20 run hotter. The hotter, the rarer.";

/** A card's spot in the case (#caseCardSpot<key>), or null. */
function caseSpot(cardid) {
  return document.getElementById('caseCardSpot' + cardid);
}

/** Whether an element takes up room on the page (shown, in a shown place). */
function caseShown(el) {
  return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
}

/** A card in the case is drawn: its spinner goes (chat's cards have no spot). */
firetable.actions.markCardRendered = function (cardid) {
  var spot = caseSpot(cardid);
  if (!spot) return;
  requestAnimationFrame(function () {
    spot.classList.add('is-rendered');
  });
};

/** A card's action button: share, gift, view larger, or feature. */
function cardAction(btn) {
  var spot = btn.closest('.caseCardSpot');
  var key = spot && spot.dataset.cardkey;
  if (!key) return;
  if (btn.classList.contains('cardShareChat')) firetable.actions.chatCard(key);
  else if (btn.classList.contains('cardGiftChat')) firetable.actions.giftCardPrompt(key, btn);
  else if (btn.classList.contains('cardViewLarger')) firetable.actions.viewLargerCard(key);
  else if (btn.classList.contains('cardFeature')) firetable.actions.toggleFeatured(key);
}

/** Touch screens have no hover: tapping a card (not a button) shows or hides its actions. */
function toggleCardActions(spot, target) {
  if (!window.matchMedia('(hover: none)').matches || target.closest('button')) return;
  var open = !spot.classList.contains('actions-open');
  document.querySelectorAll('#cardsMain .caseCardSpot.actions-open').forEach(function (s) { s.classList.remove('actions-open'); });
  spot.classList.toggle('actions-open', open);
}

/** The gift popover: Gift, Nah, Escape, Enter. */
function giftPopoverClick(target) {
  var popoverEl = document.getElementById('giftCardPopover');
  if (target.closest('#giftCardPopover .giftCardConfirm')) {
    firetable.actions.giftCard(popoverEl.dataset.cardid);
    popoverEl.hidePopover();
  } else if (target.closest('#giftCardPopover .giftCardCancel')) {
    popoverEl.hidePopover();
  }
}

// Card action buttons and the rest of the case (delegated: the cards are
// drawn on each visit, and no inline handlers, so the CSP can stay strict)
document.addEventListener('click', function (e) {
  var t = e.target;
  if (!t.closest) return;
  var btn = t.closest('#cardsMain .cardActions .butt');
  if (btn) return cardAction(btn);
  var header = t.closest('#cardStats .hist-day-header');
  if (header) {
    var group = header.closest('.hist-day-group');
    group.classList.toggle('collapsed');
    header.setAttribute('aria-expanded', String(!group.classList.contains('collapsed')));
    return;
  }
  var spot = t.closest('#cardsMain .caseCardSpot');
  if (spot) return toggleCardActions(spot, t);
  var nav = t.closest('#cardPrev, #cardNext');
  if (nav) return firetable.actions.stepLargerCard(nav.id === 'cardNext' ? 1 : -1);
  giftPopoverClick(t);
});

['input', 'change'].forEach(function (type) {
  document.addEventListener(type, function (e) {
    if (e.target.closest && e.target.closest('#cardFilterRow input, #cardFilterRow select')) firetable.actions.applyCardFilters();
  });
});

document.addEventListener('keydown', function (e) {
  var t = e.target;
  if (!t.closest) return;
  var gift = t.closest('#giftCardPopover');
  if (gift && e.key === 'Escape') {
    e.preventDefault();
    gift.hidePopover();
  } else if (gift && e.key === 'Enter') {
    e.preventDefault();
    var confirm = gift.querySelector('.giftCardConfirm');
    if (confirm) confirm.click();
  } else if (t.closest('#cardViewLargerModal')) {
    if (e.key === 'ArrowRight') { e.preventDefault(); firetable.actions.stepLargerCard(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); firetable.actions.stepLargerCard(-1); }
  }
});

/**
 * Build a stats panel for the current card collection.
 * @param {Object} data - Card collection keyed by card ID
 * @returns {string} HTML for the stats panel
 */
firetable.actions.renderCardStats = function (data) {
  var keys = Object.keys(data || {});
  var total = keys.length;
  var minTemp = null;
  var maxTemp = null;
  var perDj = {};

  var escapeHtml = firetable.utilities.htmlEscape;

  keys.forEach(function (key) {
    var card = data[key] || {};
    var dj = (card.djname || 'Unknown DJ').trim() || 'Unknown DJ';
    var temp = Number(card.temp);

    perDj[dj] = (perDj[dj] || 0) + 1;

    if (!isNaN(temp)) {
      if (minTemp === null || temp < minTemp) minTemp = temp;
      if (maxTemp === null || temp > maxTemp) maxTemp = temp;
    }
  });

  var djRows = Object.keys(perDj).sort(function (a, b) {
    if (perDj[b] !== perDj[a]) return perDj[b] - perDj[a];
    return a.localeCompare(b);
  }).map(function (name) {
    return (
      '<span class="cardStatDjRow">' +
      '<span class="cardStatDjName">' + escapeHtml(name) + '</span>' +
      '<span class="cardStatDjCount">' + perDj[name] + '</span>' +
      '</span>'
    );
  }).join('');

  var djOptions = Object.keys(perDj).sort(function (a, b) {
    return a.localeCompare(b);
  }).map(function (name) {
    var safeName = escapeHtml(name);
    return '<option value="' + safeName + '">' + safeName + '</option>';
  }).join('');

  return (
    '<section id="cardStats">' +
    // the cards come first: search and sort on one row, the numbers folded under Stats
    // (they stood between the tab and the first card: none showed on a phone)
    '<div id="cardFilterRow" class="cardFilterRow">' +
    '<div class="cardFilterControl"><input id="cardFilterText" class="cardFilterInput" type="search" placeholder="Search cards…" aria-label="Filter cards by text" /></div>' +
    '<div class="cardFilterControl"><select id="cardFilterDj" class="cardFilterSelect" aria-label="Filter cards by DJ"><option value="">All DJs</option>' + djOptions + '</select></div>' +
    '<div class="cardFilterControl"><select id="cardSortBy" class="cardFilterSelect" aria-label="Sort cards by"><option value="cardnum">Card Number</option><option value="djname">DJ Name</option><option value="temp" title="' + TEMP_MEANS + '">Temp (hotter is rarer)</option><option value="num">Num</option></select></div>' +
    '</div>' +
    '<div class="cardStatsMore hist-day-group collapsed">' +
    '<div class="hist-day-header" role="button" tabindex="0" aria-expanded="false">Stats: ' + firetable.utilities.pluralize(total, 'card', 'cards') + ' from ' + firetable.utilities.pluralize(Object.keys(perDj).length, 'DJ', 'DJs') + '</div>' +
    '<div class="cardStatsBody">' +
    '<div class="cardStatsSummary">' +
    '<div class="cardStatTile"><span class="cardStatLabel">Total Cards</span><span class="cardStatValue">' + total + '</span></div>' +
    '<div class="cardStatTile"><span class="cardStatLabel">Unique DJs</span><span class="cardStatValue">' + Object.keys(perDj).length + '</span></div>' +
    '<div class="cardStatTile" title="' + TEMP_MEANS + '"><span class="cardStatLabel">Lowest Temp</span><span class="cardStatValue">' + (minTemp === null ? '--' : (minTemp + '°')) + '</span></div>' +
    '<div class="cardStatTile" title="' + TEMP_MEANS + '"><span class="cardStatLabel">Highest Temp</span><span class="cardStatValue">' + (maxTemp === null ? '--' : (maxTemp + '°')) + '</span></div>' +
    '<p class="cardTempNote">' + TEMP_MEANS + '</p>' +
    '</div>' +
    '<div class="cardStatDjBreakdown hist-day-group collapsed">' +
    '<div class="hist-day-header" role="button" tabindex="0" aria-expanded="false">Cards Per DJ</div>' +
    '<div class="hist-day-items cardStatDjList">' + djRows + '</div>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '</section>'
  );
};

/** Sort the cards (by number, DJ, temp or num; newest key breaks ties) and show those matching the filters. */
firetable.actions.applyCardFilters = function () {
  var main = document.getElementById('cardsMain');
  var spots = main ? Array.prototype.slice.call(main.querySelectorAll('.caseCardSpot')) : [];
  if (!spots.length) return;
  var value = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
  var textFilter = String(value('cardFilterText') || '').toLowerCase().trim();
  var djFilter = String(value('cardFilterDj') || '').trim();
  var sortBy = String(value('cardSortBy') || 'cardnum');

  spots.sort(function (a, b) {
    if (sortBy === 'djname') {
      var byName = String(a.dataset.djname || '').localeCompare(String(b.dataset.djname || ''));
      if (byName !== 0) return byName;
    } else {
      var aVal = Number(a.dataset[sortBy]), bVal = Number(b.dataset[sortBy]);
      if (isNaN(aVal)) aVal = Number.POSITIVE_INFINITY;
      if (isNaN(bVal)) bVal = Number.POSITIVE_INFINITY;
      if (aVal !== bVal) return bVal - aVal;
    }
    return String(b.dataset.cardkey || '').localeCompare(String(a.dataset.cardkey || ''));
  });

  spots.forEach(function (spot) {
    var matchesText = !textFilter || String(spot.dataset.search || '').indexOf(textFilter) !== -1;
    var matchesDj = !djFilter || String(spot.dataset.djname || '') === djFilter;
    spot.style.display = matchesText && matchesDj ? '' : 'none';
    main.appendChild(spot);
  });
};

/** One card's spot in the case: its canvas, its actions, and its details for the filters. */
function caseCardSpot(key, card) {
  var spot = document.createElement('span');
  spot.id = 'caseCardSpot' + key;
  spot.className = 'caseCardSpot';
  spot.innerHTML =
    '<canvas width="225" height="300" class="caseCard" id="cardMaker' + key + '"></canvas>' +
    '<div class="cardActions">' +
    '<button type="button" class="butt graybutt cardShareChat">Share In Chat</button>' +
    '<button type="button" class="butt graybutt cardGiftChat">Gift to DJ</button>' +
    '<button type="button" class="butt graybutt cardViewLarger">View Larger</button>' +
    '<button type="button" class="butt graybutt cardFeature" aria-pressed="false">Feature on my DJ page</button>' +
    '</div>';
  var djName = String(card.djname || 'Unknown DJ').trim() || 'Unknown DJ';
  var orEnd = function (v) { v = Number(v); return isNaN(v) ? Number.POSITIVE_INFINITY : v; };
  Object.assign(spot.dataset, {
    cardkey: key,
    djname: djName,
    title: String(card.title || ''),
    artist: String(card.artist || ''),
    cardnum: orEnd(card.cardnum),
    temp: orEnd(card.temp),
    num: orEnd(card.num),
    search: [djName, String(card.title || ''), String(card.artist || ''), card.cardnum, card.num, card.temp].join(' ').toLowerCase()
  });
  return spot;
}

/**
 * What the case and the larger view have besides the cards (js/card-more.js, loaded the first time):
 * the Card of the Week, Trades, your wish list and sets; wanting a card and offering a trade for it.
 */
function caseMore(name, arg) {
  ftLazy.own('cardmore-js', 'js/card-more.js').then(function () { firetable.cardMore[name](arg); }, function () {
    firetable.ui.toast('Couldn\'t load trades and wants. Check your connection and try again.', 'error');
  });
}

/**
 * Open the card case modal and render all cards the user owns.
 */
firetable.actions.cardCase = function () {
  // signed out (the card case isn't in the page) or not yet known: nothing to show
  var main = document.getElementById('cardsMain');
  if (!ftapi.uid || !main) return;
  var wrap = document.getElementById('cardsWrap');
  main.replaceChildren();
  if (wrap) wrap.classList.add('content-loading');
  ftapi.lookup.cardCollection(function (data) {
    if (wrap) wrap.classList.remove('content-loading');
    caseMore('caseTop', data || {});
    if (!data) {
      main.innerHTML = '<p class="cardsEmpty"><span class="emoji">📭</span><br />You don\'t have any cards yet.</p>';
      twemoji.parse(main);
      return;
    }
    main.insertAdjacentHTML('beforeend', firetable.actions.renderCardStats(data));
    Object.keys(data).forEach(function (key) {
      firetable.debug && console.log('card:', data[key]);
      main.appendChild(caseCardSpot(key, data[key]));
      firetable.actions.displayCard(data[key], key);
    });
    firetable.actions.applyCardFilters();
    firetable.featured.load(firetable.featured.paint);
  });
};

// ─── Featured cards ──────────────────────────────────────────────────────────
// A member picks up to 6 cards from their case to show first on their DJ page
// in Discover (users/<uid>/featured, in the order picked). A card they give
// away drops off by itself: pages only show featured cards still theirs.

firetable.featured = {
  MAX: 6,
  ids: [],
  load: function (done) {
    var f = firetable.featured;
    if (!ftapi.uid) return;
    ftapi.db().ref('users/' + ftapi.uid + '/featured').once('value').then(function (s) {
      f.ids = (s.val() ? Object.keys(s.val()).sort().map(function (k) { return s.val()[k]; }) : []).filter(Boolean);
      if (done) done();
    }, function () { /* rules not published yet */ });
  },
  /** The picks still in the case (a card given away since it was picked isn't). */
  inCase: function () {
    return firetable.featured.ids.filter(function (id) { return caseSpot(id); });
  },
  /** Mark featured cards in the case, and say how many are picked. */
  paint: function () {
    var f = firetable.featured;
    var here = f.inCase();
    document.querySelectorAll('#cardsMain .caseCardSpot').forEach(function (spot) {
      var on = here.indexOf(spot.dataset.cardkey) !== -1;
      spot.classList.toggle('is-featured', on);
      var btn = spot.querySelector('.cardFeature');
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Take off my DJ page' : 'Feature on my DJ page';
    });
    var note = document.getElementById('cardFeaturedNote');
    var stats = document.getElementById('cardStats');
    if (!note && stats) {
      note = document.createElement('p');
      note.id = 'cardFeaturedNote';
      note.className = 'cardFeaturedNote';
      stats.after(note);
    }
    if (!note) return;
    note.textContent = here.length
      ? here.length + ' of ' + f.MAX + ' cards featured on your DJ page in Discover.'
      : 'Feature up to ' + f.MAX + ' cards on your DJ page in Discover: open a card\'s actions and choose Feature.';
  }
};

/** Feature a card on your DJ page, or take it off. */
firetable.actions.toggleFeatured = function (cardid) {
  var f = firetable.featured;
  var current = f.inCase();
  var adding = current.indexOf(cardid) === -1;
  if (adding && current.length >= f.MAX) {
    firetable.ui.toast('You can feature ' + f.MAX + ' cards. Take one off first.', 'error');
    return;
  }
  var ids = adding ? current.concat(cardid) : current.filter(function (id) { return id !== cardid; });
  ftapi.db().ref('users/' + ftapi.uid + '/featured').set(ids.length ? ids : null).then(function () {
    f.ids = ids;
    f.paint();
    if (firetable.discover && firetable.discover.forgetFeatured) firetable.discover.forgetFeatured(ftapi.uid);
    firetable.ui.toast(adding ? 'Featured on your DJ page' : 'Taken off your DJ page', 'success');
  }, function () {
    firetable.ui.toast('Couldn\'t save that. Try again in a moment.', 'error');
  });
};

/**
 * Share a card in chat (sends a message with the card ID attached).
 * @param {string} cardid - Card key
 */
firetable.actions.chatCard = function (cardid) {
  ftapi.actions.sendChat("Check out my card...", cardid);
};

/** The larger view's words: whose card, the song, its number, temp and date. */
function largerCardWords(data, canvas) {
  var strip = firetable.ui.strip;
  var say = function (sel, text) { document.querySelectorAll(sel).forEach(function (el) { el.textContent = text; }); };
  say('#cardViewLargerTitle', strip(String(data.djname || 'Unknown DJ')) + "'s card");
  say('#cardViewLarger .cardInfoTrack, #cardViewLargerModal .cardInfoTrack', strip(String(data.artist || '')) + (data.title ? ' - ' + strip(String(data.title)) : ''));
  say('#cardViewLargerModal .cardInfoMeta',
    'Card No. ' + data.cardnum + ' · #' + data.num + ' · Max operating temp ' + data.temp + '° · Printed ' + firetable.utilities.format_date(data.date));
  canvas.setAttribute('aria-label', 'DJ card: ' + strip(String(data.djname || '')) + ', ' + strip(String(data.artist || '')) + ' - ' + strip(String(data.title || '')));
}

/**
 * Open a near-fullscreen modal showing just the card canvas.
 * @param {string} cardid - Card key
 */
firetable.actions.viewLargerCard = function (cardid) {
  var src = document.getElementById('cardMaker' + cardid);
  if (!src) return;
  var modal = document.getElementById('cardViewLargerModal');
  // A fresh canvas each time: images still loading for the card shown before
  // then draw on the old, detached one instead of over this card
  var old = document.getElementById('cardMakerViewLarger');
  var dest = old.cloneNode(false);
  old.parentNode.replaceChild(dest, old);
  var data = src.cardData;
  // Collection cards can be browsed with ← / → (in the order shown)
  var shown = Array.prototype.filter.call(document.querySelectorAll('#cardsMain .caseCardSpot'), caseShown);
  var here = shown.indexOf(caseSpot(cardid)) !== -1;
  firetable.cardViewing = { id: cardid, list: here ? shown.map(function (s) { return s.dataset.cardkey; }) : [] };
  ['cardPrev', 'cardNext'].forEach(function (id) {
    var btn = document.getElementById(id);
    if (btn) btn.hidden = firetable.cardViewing.list.length < 2;
  });

  if (data) {
    // Redraw the card at 4× (sharp on any screen) instead of stretching the small one
    var scale = 4;
    dest.width = 225 * scale;
    dest.height = 300 * scale;
    firetable.actions.displayCard(JSON.parse(JSON.stringify(data)), 'ViewLarger', { scale: scale });
    largerCardWords(data, dest);
  } else {
    // Not rendered from data (shouldn't happen): copy the small canvas
    dest.width = src.width;
    dest.height = src.height;
    dest.getContext('2d').drawImage(src, 0, 0);
  }
  if (ftapi.uid) caseMore('larger', src.cardKey);
  if (!modal.open) modal.showModal();
};

/** Show the previous / next card of the collection in the larger view. */
firetable.actions.stepLargerCard = function (dir) {
  var v = firetable.cardViewing;
  if (!v || v.list.length < 2) return;
  var i = v.list.indexOf(v.id);
  var next = v.list[(i + dir + v.list.length) % v.list.length];
  firetable.actions.viewLargerCard(next);
};

// The larger card tilts toward the pointer with a soft glare (not on touch
// or reduced motion); it's in the page from the start (index.html)
(function () {
  var tilt = document.querySelector('#cardViewLargerModal .cardTilt');
  if (!tilt) return;
  tilt.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var r = tilt.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width - 0.5;
    var y = (e.clientY - r.top) / r.height - 0.5;
    tilt.style.setProperty('--tilt-x', (-y * 10).toFixed(2) + 'deg');
    tilt.style.setProperty('--tilt-y', (x * 12).toFixed(2) + 'deg');
    tilt.style.setProperty('--glare-x', ((x + 0.5) * 100).toFixed(1) + '%');
    tilt.style.setProperty('--glare-y', ((y + 0.5) * 100).toFixed(1) + '%');
    tilt.classList.add('is-tilting');
  });
  tilt.addEventListener('pointerleave', function () {
    tilt.classList.remove('is-tilting');
    tilt.style.removeProperty('--tilt-x');
    tilt.style.removeProperty('--tilt-y');
  });
})();

/**
 * Show the gift-card confirmation popover.
 * @param {string} cardid    - Card key
 * @param {HTMLElement} anchorEl - Element to anchor the popover to
 */
firetable.actions.giftCardPrompt = function (cardid, anchorEl) {
  var popoverEl = document.getElementById('giftCardPopover');
  if (!popoverEl) {
    firetable.actions.giftCard(cardid);
    return;
  }

  if (popoverEl.matches(':popover-open')) popoverEl.hidePopover();

  var djName = (firetable.song && firetable.song.djname) ? firetable.song.djname : 'the DJ';
  popoverEl.dataset.cardid = cardid;
  popoverEl.querySelector('.giftCardPromptMsg').textContent = 'Gift this card to ' + djName + '?';

  popoverEl.style.visibility = 'hidden';
  popoverEl.showPopover();
  firetable.ui.positionPopover(anchorEl, popoverEl, document.getElementById('giftCardArrow')).then(function () {
    var primaryBtn = popoverEl.querySelector('.giftCardConfirm');
    if (primaryBtn) primaryBtn.focus();
  });
};

/**
 * Gift a card to the current DJ (removes it from your collection).
 * @param {string} cardid - Card key
 */
firetable.actions.giftCard = function (cardid) {
  ftapi.actions.sendChat("!giftcard :gift:", cardid);
  var spot = caseSpot(cardid);
  if (spot) spot.remove();
};
