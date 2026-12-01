/**
 * nav-state.js — which part of Live shows, kept across visits.
 *
 * Tracks three independent pieces of state:
 *   view          – which content view is active (playlists|history|cards)
 *   side          – which side panel is active at medium (chat|people)
 *   mobileSection – which group shows on mobile (view|chat|people)
 * All three are persisted to localStorage so refresh restores the exact
 * state. Switching fades the panels out and in (not with reduced motion).
 *
 * Depends on: state.js (firetable), constants.js (STORAGE), firetable.js
 *   (ftapi.watchFeed), cards.js (cardCase), discover.js (renderTabs)
 */

firetable.ui = firetable.ui || {};

firetable.nav = (function () {
  var byId = function (id) { return document.getElementById(id); };
  var panels = function (selectors) {
    return selectors.map(function (sel) { return document.querySelector(sel); }).filter(Boolean);
  };
  var fade = function (el, opacity, transition) {
    if (transition != null) el.style.transition = transition;
    el.style.opacity = opacity;
  };
  /** Mark one tab of a set as on. */
  var markTab = function (setSel, id) {
    document.querySelectorAll(setSel).forEach(function (t) { t.classList.remove('on'); });
    var tab = byId(id);
    if (tab) tab.classList.add('on');
  };

  var n = {
    view: 'playlists',
    side: 'chat',
    mobileSection: 'chat', // phones open on Chat until someone picks another tab
    _isFading: false,
    _fadeMs: 180,

    _validViews:   ['playlists', 'history', 'cards'],
    _validSides:   ['chat', 'people'],
    _validMobile:  ['view', 'chat', 'people'],
    _viewTabMap:   { playlists: 'mm-playlists', history: 'mm-history', cards: 'mm-cards' },
    _mainPanels:   ['#queuebox', '#thehistoryWrap', '#cardsWrap'],
    _sidePanels:   ['#actualChat', '#usersbox'],

    _collectVisiblePanels: function (selectors) {
      return panels(selectors).filter(function (el) { return el.getClientRects().length > 0; });
    },

    _clearFadeStyles: function (selectors) {
      panels(selectors).forEach(function (el) { fade(el, '', ''); });
    },

    _withFade: function (selectors, mutator) {
      var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // The switch always lands, whatever fails on the way (a refused write in
      // mutator's save, #64): the view still changes and the fade never sticks.
      var change = function () {
        try { mutator(); } catch (e) { console.warn('[firetable] switching views:', e); }
        n.apply();
      };
      if (reduceMotion || n._isFading) {
        change();
        n._clearFadeStyles(selectors);
        return;
      }
      var ease = 'opacity ' + n._fadeMs + 'ms ease';
      n._isFading = true;
      n._collectVisiblePanels(selectors).forEach(function (el) { fade(el, 0, ease); });
      setTimeout(function () {
        try {
          change();
        } catch (e) {
          n._clearFadeStyles(selectors);
          n._isFading = false;
          throw e;
        }
        var fadeIn = n._collectVisiblePanels(selectors);
        fadeIn.forEach(function (el) { fade(el, 0, ease); });
        requestAnimationFrame(function () { fadeIn.forEach(function (el) { fade(el, 1); }); });
        setTimeout(function () {
          n._clearFadeStyles(selectors);
          n._isFading = false;
        }, n._fadeMs + 30);
      }, n._fadeMs);
    },

    /** Persist current state to localStorage. */
    save: function () {
      localStorage[STORAGE.navView]   = n.view;
      localStorage[STORAGE.navSide]   = n.side;
      localStorage[STORAGE.navMobile] = n.mobileSection;
    },

    restore: function () {
      // URL path takes priority for viewNav (handles old bookmarks / shared links)
      var pathMatch = location.pathname.match(/\/(playlists|history|cards)\/?$/);
      if (pathMatch) {
        n.view = pathMatch[1];
        n.mobileSection = 'view';
        // Clean up the URL so it doesn't look like we still do path-based routing
        history.replaceState(null, '', location.pathname.replace(/\/(playlists|history|cards)\/?$/, '/'));
      } else {
        var sv = localStorage[STORAGE.navView];
        if (sv && n._validViews.indexOf(sv) !== -1) n.view = sv;
      }
      var ss = localStorage[STORAGE.navSide];
      if (ss && n._validSides.indexOf(ss) !== -1) n.side = ss;

      var sm = localStorage[STORAGE.navMobile];
      if (sm && n._validMobile.indexOf(sm) !== -1) n.mobileSection = sm;

      n.save();
    },

    /** Set the active content view. */
    setView: function (name) {
      n._withFade(n._mainPanels, function () {
        n.view = name;
        n.mobileSection = 'view';
        n.save();
      });
    },

    /** Set the active side panel (chat or people). */
    setSide: function (name) {
      n._withFade(n._sidePanels, function () {
        n.side = name;
        n.mobileSection = name; // 'chat' or 'people'
        n.save();
      });
    },

    /** Handle a mini-mode tab click by its element ID. */
    setMobileTab: function (tabId) {
      var viewMap = { 'mm-playlists': 'playlists', 'mm-history': 'history', 'mm-cards': 'cards' };
      var isMd = window.matchMedia('(min-width: 640px)').matches;
      var selectors = !isMd
        ? n._mainPanels.concat(n._sidePanels)
        : (viewMap[tabId] ? n._mainPanels : n._sidePanels);

      n._withFade(selectors, function () {
        if (viewMap[tabId]) {
          n.view = viewMap[tabId];
          n.mobileSection = 'view';
        } else if (tabId === 'mmchat') {
          n.side = 'chat';
          n.mobileSection = 'chat';
        } else if (tabId === 'mmusrs') {
          n.side = 'people';
          n.mobileSection = 'people';
        }
        n.save();
      });
    },

    /** Apply the current nav state to the DOM based on viewport size. */
    apply: function () {
      var g = byId('mainGrid');
      var isMd = window.matchMedia('(min-width: 640px)').matches;
      if (g) {
        // the view (always), and which panel the layout shows
        g.classList.remove('view-playlists', 'view-history', 'view-cards', 'mmqueue', 'mmchat', 'mmusrs');
        g.classList.add('view-' + n.view);
        var section = isMd ? n.side : n.mobileSection; // 640px+: chat or people beside the view (1024px+: both, by CSS)
        g.classList.add(section === 'people' ? 'mmusrs' : section === 'chat' ? 'mmchat' : 'mmqueue');
      }
      if (isMd) {
        // Mini-mode: mark active view tab; sidepanel-tabs: mark active side
        markTab('#minimodeoptions .tab', n._viewTabMap[n.view]);
        markTab('#sidepanel-tabs .tab', 'sp-' + n.side);
      } else {
        // Live's tabs on phones (Playlists is the bottom tab bar's Library)
        var mobileTab = { people: 'mmusrs', chat: 'mmchat' }[n.mobileSection] || n._viewTabMap[n.view];
        markTab('#minimodeoptions .tab', mobileTab);
      }
      // Keep screen readers in sync with the visual tab state
      document.querySelectorAll('#minimodeoptions .tab, #sidepanel-tabs .tab').forEach(function (t) {
        t.setAttribute('aria-selected', t.classList.contains('on') ? 'true' : 'false');
      });

      // Load the card collection when the Cards view is opened, not on every
      // layout pass (breakpoint changes, tab clicks, logins all call apply)
      if (n.view === 'cards' && n._cardsShown !== true) firetable.actions.cardCase();
      n._cardsShown = n.view === 'cards';
      // Recent downloads the first time it's opened (Fresh is Discover's: js/discover-fresh.js)
      if (n.view === 'history') ftapi.watchFeed('history');
      // the bottom tab bar on phones: Live or Library
      if (firetable.discover && firetable.discover.renderTabs) firetable.discover.renderTabs();
    }
  };
  return n;
})();

// ── Backward-compat wrapper so any remaining showView calls still work ──
firetable.ui.showView = function (name) {
  firetable.nav.setView(name);
};
firetable.ui.syncNavState = function () {
  firetable.nav.apply();
};
firetable.ui.getViewFromPath = function () {
  return firetable.nav.view;
};
