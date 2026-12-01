/**
 * fire-reactions.js — 🔥 and 🌧 on the room's song.
 *
 * A fire (":fire:" or 🔥 in chat, or Fire on the stage) counts once a person
 * per song; rain (":cloud_with_rain:" or 🌧) or ":fire_off:" takes yours back.
 * Each is stamped with the song it's for, so one sent just before a song
 * ends doesn't count towards the next (#90); ones that arrive before the
 * song is known wait (pendingFireReactions) and are counted when it is.
 * The count shows on Fire's button, in its name and tooltip, as a growing 🔥
 * on the now-playing line in chat, and in the fire behind the DJ.
 *
 * Depends on: state.js (firetable: fireCount, fireReactors,
 *   pendingFireReactions), chat.js (firetable.ui.strip), firetable.js (ftapi)
 */

firetable.actions = firetable.actions || {};

firetable.fire = {
  /** Fire on the stage as given (on) or not, straight away on your side. */
  mark: function (on) {
    var btn = document.getElementById("fire");
    if (btn) btn.classList.toggle("on", on);
  },

  /** Fire and its 🌧 opposite: one press gives a fire, the next takes it back. */
  init: function () {
    var btn = document.getElementById("fire");
    if (!btn) return;
    btn.addEventListener("click", function () {
      if (ftapi.uid && firetable.fireReactors[ftapi.uid]) {
        firetable.actions.sendReaction(":cloud_with_rain:");
        firetable.fire.mark(false);
      } else {
        firetable.actions.sendReaction(":fire:");
      }
    });
  }
};

firetable.actions.syncFireReactionButtons = function () {
  var userHasFire = !!(ftapi.uid && firetable.fireReactors && firetable.fireReactors[ftapi.uid]);
  firetable.fire.mark(userHasFire);
  if (firetable.tt) firetable.tt.fires(); // the Turntable theme's Awesome, meter and dancers
  ftapi.events.emit("firesChanged"); // the people list marks who fired this song (js/people.js)
};

/** The 🔥 on the latest now-playing line for this song in chat. */
firetable.fire.onSongLine = function (cid) {
  var lines = document.getElementsByClassName("npmsg" + cid);
  return lines.length ? Array.prototype.slice.call(lines[lines.length - 1].querySelectorAll(".npmsg-fires")) : [];
};

firetable.actions.updateFireReactionDisplay = function () {
  if (!firetable.song) return;

  var count = firetable.fireCount || 0;
  var fires = firetable.fire.onSongLine(firetable.song.cid);

  firetable.actions.syncFireReactionButtons();

  // Fire's count on its button (1.5), and in its name and tooltip
  var badge = document.getElementById("st-fireCount"), btn = document.getElementById("fire"), tip = document.getElementById("tip-fire");
  if (badge) {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = !count;
  }
  if (btn) btn.setAttribute("aria-label", count ? "Fire! (" + count + " so far)" : "Fire!");
  if (tip) tip.textContent = count ? "Fire! · " + count + (count === 1 ? " fire" : " fires") + " on this song" : "Fire!";

  if (!count) {
    fires.forEach(function (f) { f.textContent = ""; f.removeAttribute("style"); });
    if (typeof window.firetableSetFyreIntensity === "function") {
      window.firetableSetFyreIntensity(0);
    }
    return;
  }

  var size = Math.min(10 + ((count - 1) * 5), 46);
  fires.forEach(function (f) { f.textContent = "🔥"; f.style.fontSize = size + "px"; });

  if (typeof window.firetableIgniteFyre === "function") {
    window.firetableIgniteFyre(count);
  }
};

/** Is this chat text a 🔥 / 🌧 reaction? */
firetable.actions.isReactionText = function (txt) {
  return txt === ":fire:" || txt === "🔥" || txt === ":cloud_with_rain:" || txt === "🌧" || txt === ":fire_off:";
};

/**
 * Send a 🔥 / 🌧 reaction stamped with the song it's for, so one sent just
 * before a song ends doesn't count towards the next song (#90).
 * @param {string} txt
 */
firetable.actions.sendReaction = function (txt) {
  var started = firetable.song && firetable.song.cid != 0 && firetable.song.started;
  ftapi.actions.sendChat(txt, null, started ? { forSong: started } : null);
};

/** Someone took their fire back (rain, or :fire_off:). */
firetable.fire.takeBack = function (chatData) {
  if (firetable.fireReactors[chatData.id]) {
    delete firetable.fireReactors[chatData.id];
    firetable.fireCount = Math.max(0, firetable.fireCount - 1);
    firetable.actions.updateFireReactionDisplay();
  } else {
    firetable.actions.syncFireReactionButtons();
  }
};

/**
 * A chat message that's a 🔥 / 🌧 reaction: count it (or hold it until the
 * song is known). Returns whether it was one (it isn't shown as chat).
 * @param {Object} chatData
 * @returns {boolean}
 */
firetable.actions.processFireReactionMessage = function (chatData) {
  var rawTxt = firetable.ui.strip(chatData.txt || "");
  var isFire = rawTxt === ":fire:" || rawTxt === "🔥";
  var isFireOff = rawTxt === ":fire_off:";
  var isRain = rawTxt === ":cloud_with_rain:" || rawTxt === "🌧";

  if (!isFire && !isFireOff && !isRain) return false;

  if (!firetable.song || !firetable.song.started) {
    firetable.pendingFireReactions.push(chatData);
    return true;
  }
  if (chatData.time < firetable.song.started) return true;
  // Sent for another song (it arrived after the song changed)
  if (chatData.forSong && chatData.forSong !== firetable.song.started) return true;

  if (isRain || isFireOff) {
    firetable.fire.takeBack(chatData);
    if (isRain && chatData.id === ftapi.uid) firetable.fire.mark(false);
    return true;
  }

  if (!firetable.fireReactors[chatData.id]) {
    firetable.fireReactors[chatData.id] = true;
    firetable.fireCount += 1;
    firetable.actions.updateFireReactionDisplay();
  } else {
    firetable.actions.syncFireReactionButtons();
  }
  return true;
};

firetable.actions.replayPendingFireReactions = function () {
  if (!firetable.song || !firetable.pendingFireReactions.length) return;

  var pending = firetable.pendingFireReactions.slice().sort(function (a, b) {
    return (a.time || 0) - (b.time || 0);
  });
  firetable.pendingFireReactions = [];

  pending.forEach(function (chatData) {
    firetable.actions.processFireReactionMessage(chatData);
  });
};
