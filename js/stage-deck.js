/**
 * stage-deck.js — the decks and the waitlist.
 *
 * The decks (#deck): the DJ playing now in the spotlight (their face, name,
 * plays this turn; your own Step down, a mod's Remove, each asking for a
 * second tap; your own bus), and the next three in rotation beside them
 * (#ondeck: Hop on in an empty seat). The fire stands behind the DJ playing.
 * The waitlist (#usersWaitlist): who's next in line (you can leave it, or
 * catch the bus), or Hop on.
 * Locked decks (the bot's !lock, js/chat-gate.js): a note above the line,
 * and Hop on off for anyone who isn't a mod or a resident DJ.
 *
 * The table and the spotlight arrive as separate updates; the spotlight
 * switches with the song's colours (colorsChanged, room.js), or after 2 s.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), helpers.js,
 *   people.js (bus, plays), bus-menu (firetable.busMenu), ui.js
 *   (ondeckEl, applyDeckPlacement, sharpenStage, tooltip, renderStageState,
 *   renderRoomPulse)
 */

firetable.deck = (function () {
  var D = { disarm: null, usersSig: null };
  var byId = function (id) { return document.getElementById(id); };
  var esc = function (v) { return firetable.utilities.htmlEscape(v); };

  /** The fire behind the DJ playing: as wide and tall as their seat and face call for. */
  D.positionFyre = function () {
    var fyre = byId("fyre"), stage = byId("djStage");
    if (!fyre || !stage) return;
    var spot = document.querySelector("#deck .spot:not(.empty)");
    if (!spot) { fyre.style.display = "none"; return; }
    var stageRect = stage.getBoundingClientRect();
    var spotRect = spot.getBoundingClientRect();
    var centerX = spotRect.left - stageRect.left + (spotRect.width / 2);
    // the fire grows with the DJ: its flames were drawn for a 110px avatar
    // (216px box), so a bigger avatar gets bigger flames, never hidden behind it
    var avtr = spot.querySelector(".avtr");
    var avtrHeight = avtr ? avtr.getBoundingClientRect().height : 0;
    var scale = Math.max(1, Math.min(3, (avtrHeight || 110) / 110));
    var width = Math.max(96, Math.min(216 * scale, stageRect.width * 0.7));
    var height = Math.max(120, Math.min(Math.max(spotRect.width * 2.1, 270 * scale), stageRect.height * 0.95));
    fyre.setAttribute("data-fire-scale", scale.toFixed(3));
    Object.assign(fyre.style, { left: centerX + "px", width: width + "px", height: height + "px", display: "block" });
    // the box follows itself (flame.js watches its size); the flames take the DJ's scale
    if (firetable.fyreStage) firetable.fyreStage.setScale(scale);
  };

  /** The table's DJs, in Firebase's own order (the bot's slots and playdex follow it: never sort by key). */
  D.djs = function (data) {
    var all = [];
    for (var key in data) {
      if (!data.hasOwnProperty(key)) continue;
      var dj = data[key];
      all.push({ tableKey: key, id: dj.id, name: dj.name, plays: dj.plays, removeAfter: !!firetable.people.bus(dj), bus: firetable.people.bus(dj, true) });
    }
    return all;
  };

  /**
   * Which seat is playing. useAnchor keeps the DJ already shown as playing in
   * the spotlight wherever their seat moved to (someone who just joined would
   * otherwise show as playing for a moment); unless a song change is still
   * being animated in, the highlight stays on the DJ whose song is playing.
   */
  D.activeSeat = function (all, activeIdx, useAnchor) {
    if (useAnchor && firetable.displayedDjId) {
      for (var a = 0; a < all.length; a++) if (all[a].id === firetable.displayedDjId) return a;
    }
    var songDj = firetable.song && firetable.song.djid;
    if (songDj && firetable._djActiveTimer === undefined && !(all[activeIdx] && all[activeIdx].id === songDj)) {
      for (var d = 0; d < all.length; d++) if (all[d].id === songDj) return d;
    }
    // a seat number, or the first seat: playdex is null between turns (and null >= 0 is true)
    return Number.isInteger(activeIdx) && activeIdx >= 0 && activeIdx < all.length ? activeIdx : 0;
  };

  /** Your own bus button (or someone's bus, shown), on the playing DJ's plaque. */
  D.departure = function (dj) {
    var isSelf = dj.id === ftapi.uid;
    var isHostbot = !!(ftapi.users && ftapi.users[dj.id] && ftapi.users[dj.id].hostbot);
    if (isSelf && !isHostbot) {
      var title = dj.removeAfter ? "You're stepping down " + dj.bus + ": tap to change or stay" : "Catch the bus: after this song, a few more, or in a while";
      return '<button class="iconbutt deckDepartureBtn' + (dj.removeAfter ? " on" : "") + '" data-tablekey="' + dj.tableKey + '" data-userid="' + dj.id +
        '" data-djname="' + esc(dj.name) + '" title="' + title + '"><i class="material-symbols-filled" aria-hidden="true">departure_board</i></button>';
    }
    if (!dj.removeAfter) return "";
    return '<span class="removemeIcon material-symbols-filled" role="img" title="Stepping down ' + esc(dj.bus) + '" aria-label="Stepping down ' + esc(dj.bus) + '">departure_board</span>';
  };

  /** The playing DJ's seat: face, plaque, name, bus, Step down / Remove, plays. */
  D.spotHtml = function (dj) {
    var isGhost = !!(ftapi.users !== null && typeof ftapi.users === "object" && !ftapi.users[dj.id]);
    var isSelf = dj.id === ftapi.uid;
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    var showBtn = isSelf || (me && (me.mod || me.supermod));
    var action = showBtn ? '<button class="iconbutt deckRemoveBtn" data-userid="' + dj.id + '" data-tablekey="' + dj.tableKey + '" title="' + (isSelf ? "Step down" : "Remove from deck") +
      '"><i class="material-symbols-filled" aria-hidden="true">' + (isSelf ? "close" : "person_remove") + "</i></button>" : "";
    return '<div id="spt0" class="spot' + (isGhost ? " ghost" : "") + '">' +
      '<div class="avtr animate" id="avtr0" data-stage-uid="' + esc(dj.id) + '" data-stage-name="' + esc(dj.name) + '" style="background-image: url(' +
      esc(firetable.utilities.avatarURL(dj.id, dj.name, firetable.utilities.sharpAvatarSize(160))) + ');"></div>' +
      '<div id="djthing0" class="djplaque djActive"><div class="djname">' + esc(dj.name) + "</div>" + D.departure(dj) + action +
      '<div class="playcount" data-plays="' + (dj.plays | 0) + '"><span id="plimit0">' + esc(firetable.people.plays(dj.plays | 0, firetable.playlimit).tip) + "</span></div>" +
      "</div></div>";
  };

  /** The decks are locked and you can't hop on (js/chat-gate.js). */
  D.locked = function () { return !!(firetable.chatGate && firetable.chatGate.lockedOut()); };

  /** Hop on, or (the decks locked to you) a button that's off and says so. */
  D.hopOn = function (cls) {
    if (D.locked()) return '<button type="button" class="butt graybutt small ' + cls + '" disabled title="Only mods and resident DJs can hop on while the decks are locked">Decks locked <span class="material-symbols-filled" aria-hidden="true">block</span></button>';
    return '<button type="button" class="butt graybutt small ' + cls + '">Hop on <span class="material-symbols-filled" aria-hidden="true">queue_music</span></button>';
  };

  /** The next three in rotation (the DJ after the one playing first, round to the one before), empty seats to Hop on. */
  D.ondeckHtml = function (next, selfOnDeck) {
    var html = '<div class="on-deck">';
    for (var s = 0; s < 3; s++) {
      var dj = next[s];
      if (dj) {
        html += '<button class="ondeck-slot" data-djid="' + dj.id + '" data-plays="' + (dj.plays || 0) + '" aria-label="' + esc(dj.name) + '">' +
          '<div class="ft-avatar" data-stage-uid="' + esc(dj.id) + '" data-stage-name="' + esc(dj.name) + '" style="background-image: url(' +
          esc(firetable.utilities.avatarURL(dj.id, dj.name, firetable.utilities.sharpAvatarSize(64))) + ')"></div></button>';
      } else {
        html += '<button class="ondeck-slot empty" aria-label="' + (D.locked() ? "The decks are locked" : "Hop on the decks") + '"' + (selfOnDeck || D.locked() ? " disabled" : "") + "></button>";
      }
    }
    return html + "</div>";
  };

  /** Draw the decks: the playing DJ's seat and the next three. */
  D.render = function (data, activeIdx, useAnchor) {
    var all = data ? D.djs(data) : [];
    var selfOnDeck = all.some(function (dj) { return dj.id === ftapi.uid; });
    var deckHtml = "", next = [];
    if (data) {
      activeIdx = D.activeSeat(all, activeIdx, useAnchor);
      firetable.displayedDjId = all.length ? all[activeIdx].id : null;
      firetable.displayedPlaydex = activeIdx;
      // the Turntable theme's stage follows the DJ shown as playing (its spotlight, the nodding head):
      // this switch can come late (with the song's colours), after every event it listens to
      if (firetable.tt) firetable.tt.stage();
      if (activeIdx < all.length) deckHtml = D.spotHtml(all[activeIdx]);
      for (var j = 1; j < all.length; j++) next.push(all[(activeIdx + j) % all.length]);
    }
    if (!deckHtml) deckHtml = '<div class="spot empty"><div class="djplaque">' + (data && selfOnDeck ? "&nbsp;" : D.hopOn("addmeButt")) + "</div></div>";
    byId("deck").innerHTML = deckHtml;
    // by reference: on a narrow stage a visitor's #ondeck is in the detached People panel
    var ondeck = firetable.ui.ondeckEl ? firetable.ui.ondeckEl() : byId("ondeck");
    if (ondeck) ondeck.innerHTML = D.ondeckHtml(next, selfOnDeck);
    firetable.ui.sharpenStage();
    var queue = byId("deckQueue");
    if (queue) queue.replaceChildren();
    if (firetable.ui.tooltip) firetable.ui.tooltip.refreshUserTip();
    if (firetable.ui.applyDeckPlacement) firetable.ui.applyDeckPlacement();
    D.positionFyre();
  };

  /**
   * Step down / Remove: one stray tap on a phone shouldn't pull a DJ off the
   * stage, so the first tap turns it into "Tap to …", the second (within 4 s)
   * does it, through the bot (it owns the table).
   */
  D.removeTap = function (btn) {
    var userId = btn.getAttribute("data-userid");
    var plaque = btn.closest(".djplaque");
    if (!btn.classList.contains("armed")) {
      var ask = userId === ftapi.uid ? "Tap to step down" : "Tap to remove";
      btn.classList.add("armed");
      btn.setAttribute("aria-label", ask + " (confirm)");
      btn.insertAdjacentHTML("beforeend", '<span class="deckRemoveAsk">' + ask + "</span>");
      if (plaque) plaque.classList.add("confirming");
      clearTimeout(D.disarm);
      D.disarm = setTimeout(function () {
        btn.classList.remove("armed");
        btn.removeAttribute("aria-label");
        btn.querySelectorAll(".deckRemoveAsk").forEach(function (s) { s.remove(); });
        if (plaque) plaque.classList.remove("confirming");
      }, 4000);
      return;
    }
    clearTimeout(D.disarm);
    if (userId === ftapi.uid) return ftapi.actions.sendBotCommand("!removeme");
    var name = null;
    for (var k in firetable.tableData || {}) {
      if (firetable.tableData.hasOwnProperty(k) && firetable.tableData[k].id === userId) { name = firetable.tableData[k].name; break; }
    }
    if (name) ftapi.actions.sendBotCommand("!remove " + name);
  };

  /** Leave the waitlist (you), or a mod takes someone out of it: through the bot, which owns waitlist/. */
  D.leaveLine = function (btn) {
    var userId = btn.getAttribute("data-userid");
    if (userId === ftapi.uid) return ftapi.actions.sendBotCommand("!removeme");
    var entry = null;
    for (var k in firetable.waitlistData || {}) {
      if (firetable.waitlistData.hasOwnProperty(k) && firetable.waitlistData[k].id === userId) entry = firetable.waitlistData[k];
    }
    var person = ftapi.users && ftapi.users[userId];
    var name = (person && person.username) || (entry && entry.name);
    if (name) ftapi.actions.sendBotCommand("!remove " + name); // mod-only on the bot side
  };

  /** The decks' and the waitlist's buttons (delegated: both are drawn again often). */
  D.bindClicks = function () {
    document.addEventListener("click", function (e) {
      var t = e.target, b;
      if (!t.closest) return;
      if (t.closest("#deck .addmeButt, #ondeck .ondeck-slot.empty")) return firetable.actions.hopOn();
      if (t.closest("#usersWaitlist .waitlist-addme-row .ft-avatar, #usersWaitlist .wlAddMeBtn")) return ftapi.actions.sendBotCommand("!addme");
      // only your own bus button is drawn: it opens the bus menu (js/bus-menu.js)
      if ((b = t.closest("#deck .deckDepartureBtn, #usersWaitlist .deckDepartureBtn"))) {
        if (b.getAttribute("data-userid") === ftapi.uid) firetable.busMenu.open(b, ftapi.uid);
        return;
      }
      if ((b = t.closest("#deck .deckRemoveBtn"))) return D.removeTap(b);
      if ((b = t.closest("#usersWaitlist button.waitlist-pos"))) return D.leaveLine(b);
    });
  };

  /** A role's icon (mod, supermod, the bot), only for roles that differ, as in the people list. */
  D.roleIcon = function (u) {
    if (!u) return "";
    if (u.hostbot) return '<span class="material-symbols-filled prsnRole" aria-hidden="true">smart_toy</span>';
    if (u.supermod) return '<span class="material-symbols-filled prsnRole" aria-hidden="true">local_police</span>';
    if (u.mod) return '<span class="material-symbols-filled-outlined prsnRole" aria-hidden="true">shield</span>';
    if (u.resident) return '<span class="material-symbols-outlined prsnRole" title="Resident DJ" aria-hidden="true">headphones</span>';
    return "";
  };

  /** One person in line: their place (yours leaves the line), name, your bus, role and face. */
  D.lineRow = function (key, entry, place) {
    var userId = entry.id;
    var info = ftapi.users && ftapi.users[userId];
    var mine = userId === ftapi.uid && !(info && info.hostbot);
    var name = esc(entry.name), bus = firetable.people.bus(entry);
    var busBtn = mine ? '<button class="iconbutt deckDepartureBtn' + (bus ? " on" : "") + '" data-wlkey="' + key + '" data-userid="' + userId + '" data-djname="' + name +
      '" title="' + (bus ? "You're stepping down " + bus + ": tap to change or stay" : "Catch the bus: after your next song, a few more, or in a while") +
      '"><i class="material-symbols-filled" aria-hidden="true">departure_board</i></button>' : "";
    var pos = mine ? '<button class="waitlist-pos" data-wlkey="' + key + '" data-userid="' + userId + '" data-djname="' + name + '" title="Leave the waitlist" aria-label="You\'re #' + place +
      ' in line: leave the waitlist"><span class="wl-pos-num">' + place + '</span><i class="material-symbols-filled wl-pos-icon" aria-hidden="true">close</i></button>'
      : '<span class="waitlist-pos">' + place + "</span>";
    return '<div class="waitlist-item" data-userid="' + userId + '">' + pos + '<span class="waitlist-name">' + name + "</span>" + busBtn + D.roleIcon(info) +
      '<div class="ft-avatar" role="button" tabindex="0" aria-label="' + name + ' — profile" style="background-image:url(' +
      esc(firetable.utilities.avatarURL(userId, entry.name)) + ');"></div></div>';
  };

  /** Your own row at the end of the line, to join it (no bus yet). */
  D.joinRow = function (place) {
    var me = ftapi.uid && ftapi.users && ftapi.users[ftapi.uid];
    var role = me ? D.roleIcon({ mod: me.mod, supermod: me.supermod }) : "";
    return '<div class="waitlist-item waitlist-addme-row"><span class="waitlist-pos">' + place + '</span><span class="waitlist-name">' + (me && me.username ? esc(me.username) : "") + "</span>" +
      '<button class="iconbutt deckDepartureBtn" disabled title="Step down after your next play"><i class="material-symbols-filled" aria-hidden="true">departure_board</i></button>' +
      role + '<div class="ft-avatar" role="button" tabindex="0" aria-label="Hop on the decks" title="Hop on the decks"></div></div>';
  };

  /** Whether you're on the decks. */
  D.selfOnDeck = function () {
    for (var k in firetable.tableData || {}) {
      if (firetable.tableData.hasOwnProperty(k) && firetable.tableData[k].id === ftapi.uid) return !!ftapi.uid;
    }
    return false;
  };

  /** Draw the waitlist (its people leave the people list: js/people.js). */
  D.renderWaitlist = function (data) {
    firetable.waitlistData = data;
    var rows = "", place = 1, selfInLine = false;
    for (var key in data || {}) {
      if (!data.hasOwnProperty(key)) continue;
      if (data[key].id === ftapi.uid) selfInLine = true;
      rows += D.lineRow(key, data[key], place++);
    }
    var list = byId("usersWaitlist");
    if (!list) return;
    var label = '<div class="waitlist-label"><span class="material-symbols-filled" aria-hidden="true">queue_music</span> DJ Waitlist</div>';
    // the decks locked (the bot's !lock): said above the line, for everyone
    if ((ftapi.roomSettings || {}).decksLocked) label += '<p class="wl-lockNote">The decks are locked: only mods and resident DJs can hop on for now.</p>';
    var canJoin = !!(ftapi.uid && !selfInLine && !D.selfOnDeck());
    if (rows) {
      list.innerHTML = label + rows + (canJoin && !D.locked() ? D.joinRow(place) : "");
    } else {
      // Nobody waiting: one line, and Hop on only for someone who can (a
      // DJ already on the decks had a greyed-out button that did nothing)
      list.innerHTML = label + '<div class="waitlist-empty"><span class="waitlist-empty-msg">' +
        (Object.keys(firetable.tableData || {}).length < 4 ? "Less than 4 DJs = no need to wait!" : "The decks are full. Nobody is waiting yet.") + "</span>" +
        (canJoin ? D.hopOn("wlAddMeBtn") : "") + "</div>";
    }
    list.classList.toggle("has-entries", !!rows);
    if (firetable.ui.tooltip) firetable.ui.tooltip.refreshUserTip();
  };

  /**
   * What the decks and the waitlist show of the people here: whether each
   * DJ, each waiting person and you are here, and what they are (roles,
   * names, avatars). Not their idle state, which flips with every tab hidden
   * or shown, and which neither shows.
   */
  D.sig = function () {
    var users = ftapi.users, ids = {};
    if (ftapi.uid) ids[ftapi.uid] = true;
    [firetable.tableData, firetable.waitlistData].forEach(function (list) {
      for (var k in list || {}) if (list.hasOwnProperty(k) && list[k] && list[k].id) ids[list[k].id] = true;
    });
    var parts = [users === null ? "null" : typeof users];
    Object.keys(ids).sort().forEach(function (id) {
      var u = users && users[id], seen = null;
      if (u) {
        seen = {};
        for (var f in u) if (u.hasOwnProperty(f) && f !== "idle") seen[f] = u[f];
      }
      parts.push(id + ":" + JSON.stringify(seen));
    });
    return parts.join("|");
  };

  /** The table changed: the decks, the stage's notes and pulse, and the waitlist's Hop on. */
  D.tableChanged = function (data) {
    firetable.tableData = data;
    D.usersSig = D.sig();
    D.render(data, firetable.displayedPlaydex !== undefined ? firetable.displayedPlaydex : firetable.playdex, true);
    firetable.ui.renderStageState();
    if (firetable.ui.renderRoomPulse) firetable.ui.renderRoomPulse();
    // the waitlist's Hop on follows who's on the decks
    if (firetable.waitlistData !== undefined) ftapi.events.emit("waitlistChanged", firetable.waitlistData);
  };

  /**
   * The spotlight (whose turn it is). Same song with seats just moved:
   * right away. Otherwise it switches with the song's colours
   * (colorsChanged, room.js), or after 2 s if they never come.
   */
  D.spotlight = function (data) {
    firetable.playdex = data;
    var seat = firetable.tableData && firetable.tableData[data];
    clearTimeout(firetable._djActiveTimer);
    if (seat && firetable.song && seat.id === firetable.song.djid) {
      firetable._djActiveTimer = undefined;
      firetable.displayedPlaydex = data;
      return D.render(firetable.tableData, data);
    }
    firetable._djActiveTimer = setTimeout(function () {
      firetable.displayedPlaydex = firetable.playdex;
      D.render(firetable.tableData, firetable.displayedPlaydex);
      D.positionFyre();
      firetable._djActiveTimer = undefined;
    }, 2000);
  };

  /** Listen (from room.js setupRoomEvents). */
  D.init = function () {
    D.bindClicks();
    window.addEventListener("resize", D.positionFyre);
    // the stage also changes size without the window: the screen coming down, or
    // a narrow stage standing the DJ at its right (discover.css #stage.dj-side)
    var stage = byId("djStage");
    if (window.ResizeObserver && stage && !firetable._fyreStageObserver) {
      firetable._fyreStageObserver = new ResizeObserver(function () { requestAnimationFrame(D.positionFyre); });
      firetable._fyreStageObserver.observe(stage);
    }
    ftapi.events.on("waitlistChanged", D.renderWaitlist);
    ftapi.events.on("tableChanged", D.tableChanged);
    // the count of people here, and who's playing what, in the stage's notes (1.10)
    ftapi.events.on("usersChanged", firetable.utilities.oncePerFrame(function () { firetable.ui.renderStageState(); }));
    ftapi.events.on("newSong", function () { setTimeout(firetable.ui.renderStageState, 0); });
    // the decks again when someone they show changed (mod status decides the buttons), once a frame
    ftapi.events.on("usersChanged", firetable.utilities.oncePerFrame(function () {
      if (firetable.tableData !== undefined && D.sig() !== D.usersSig) ftapi.events.emit("tableChanged", firetable.tableData);
    }));
    ftapi.events.on("spotlightStateChanged", D.spotlight);
    ftapi.events.on("playLimitChanged", function (data) {
      firetable.playlimit = data;
      // the playing DJ's plays this turn, in the people list's words (the tooltip on their name)
      var limit = byId("plimit0"), n = limit && limit.parentNode.getAttribute("data-plays");
      if (limit) limit.textContent = firetable.people.plays(+n || 0, data).tip;
    });
  };

  return D;
})();
