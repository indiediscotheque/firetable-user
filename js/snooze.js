/**
 * snooze.js — Snooze this song: the room's song goes quiet for you alone
 * until the next one starts (or it's skipped), then plays at your volume
 * again, muted or not as you left it. Nothing is written to the database and
 * your volume and mute aren't touched: getEffectiveVolume(true) (helpers.js)
 * is 0 while firetable.snoozedFor is the song's start time, and every place
 * the room's players are set (a new song, the player made again, Reload audio,
 * coming back to the tab, a preview or Discover's song ending) asks it.
 * Previews and Discover's player keep your volume.
 *
 * Loaded on first use (js/lazy.js): the stage's snooze button, beside the
 * volume (it moves into the player bar with the others), or Z. Moving the
 * volume or pressing mute ends a snooze: you've set the sound yourself.
 * You can hide the video while snoozed too (remembered on this device).
 */
firetable.snooze = (function () {
  "use strict";
  var HIDE_KEY = "firetableSnoozeVideo"; // "1": hide the video while snoozed
  var byId = function (id) { return document.getElementById(id); };
  var note = null;
  var announced = null; // the start time of the song snoozed, until its end is said

  /** The room's song now, if there is one. */
  function song() {
    var s = firetable.song;
    return s && s.cid && s.cid != 0 && s.started ? s : null;
  }
  function on() {
    var s = song();
    return !!(s && firetable.snoozedFor === s.started);
  }
  function hideWanted() {
    try { return localStorage.getItem(HIDE_KEY) === "1"; } catch (e) { return false; }
  }

  /** The room's players at what you should hear now (left alone while a preview or Discover uses them). */
  function sound() {
    if (firetable.preview) return;
    firetable.utilities.setPlayersVolume(firetable.utilities.getEffectiveVolume(true));
  }

  function css() {
    if (byId("snooze-css")) return;
    var meta = document.querySelector('meta[name="snooze-css"]');
    var link = document.createElement("link");
    link.id = "snooze-css";
    link.rel = "stylesheet";
    link.href = meta ? meta.content : "css/snooze.css";
    document.head.appendChild(link);
  }

  /** The line on the stage while snoozed: what's happening, Unsnooze, and the video. */
  function noteEl() {
    if (note) return note;
    note = document.createElement("div");
    note.id = "snoozeNote";
    note.className = "snooze-note";
    note.setAttribute("role", "group");
    note.setAttribute("aria-label", "Snoozed");
    note.hidden = true;
    note.innerHTML = '<i class="material-symbols-outlined" aria-hidden="true">music_off</i>' +
      '<span class="snooze-words">Snoozed until the next song</span>' +
      '<button type="button" class="butt graybutt small snooze-video" aria-pressed="false"><i class="material-symbols-outlined" aria-hidden="true">tv_off</i><span>Hide the video</span></button>' +
      '<button type="button" class="butt small snooze-off">Unsnooze</button>';
    note.querySelector(".snooze-off").addEventListener("click", function () { set(false); });
    note.querySelector(".snooze-video").addEventListener("click", function () {
      try { localStorage.setItem(HIDE_KEY, hideWanted() ? "0" : "1"); } catch (e) { /* private window: this time only */ }
      render();
    });
    var stage = byId("djStage") || document.body;
    stage.appendChild(note);
    return note;
  }

  /** The button, the note and the page's classes, as the snooze is now. */
  function render() {
    var snoozed = on();
    if (!snoozed) firetable.snoozedFor = null; // a new song ended it
    var btn = byId("snoozeBtn"), tip = byId("tip-snoozeBtn");
    var label = snoozed ? "Unsnooze (snoozed until the next song)" : "Snooze this song";
    if (btn) {
      btn.classList.toggle("on", snoozed);
      btn.setAttribute("aria-pressed", String(snoozed));
      btn.setAttribute("aria-label", label);
    }
    if (tip) tip.textContent = label;
    var hide = snoozed && hideWanted();
    document.body.classList.toggle("snoozed", snoozed);
    document.body.classList.toggle("snooze-novideo", hide);
    if (snoozed || note) {
      var n = noteEl();
      n.hidden = !snoozed;
      var v = n.querySelector(".snooze-video");
      v.setAttribute("aria-pressed", String(hide));
      v.querySelector("span").textContent = hide ? "Show the video" : "Hide the video";
    }
    // the next song ended it: said once (the toast is the screen reader's announcement too)
    if (!snoozed && announced) {
      announced = null;
      firetable.ui.toast("The snooze is over: the room plays at your volume again.", "notice");
    }
  }

  /**
   * Snooze (true) or unsnooze (false) the room's song; nothing to snooze when
   * the room is quiet.
   * @param {boolean} want
   */
  function set(want) {
    var s = song();
    if (want && !s) {
      firetable.ui.toast("Nothing's playing in the room to snooze.", "notice");
      return;
    }
    firetable.snoozedFor = want ? s.started : null;
    sound();
    if (want) {
      firetable.ui.toast("Snoozed until the next song. Your volume comes back then.", "notice", {
        action: { label: "Unsnooze", fn: function () { set(false); } }
      });
    }
    announced = want ? s.started : null; // no "over" toast for your own Unsnooze
    render();
  }

  function toggle() { set(!on()); }

  /** You set the sound yourself (the volume, mute): the snooze is over. */
  function soundSet(e) {
    if (!on()) return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (e.type === "input" ? /^(slider|pv-vol|pv-fvol)$/.test(t.id) : t.closest("#volstatus, .d-mute")) {
      firetable.snoozedFor = null;
      announced = null;
      // (their own handler sets the players' volume)
      render();
    }
  }

  function bind() {
    css();
    var btn = byId("snoozeBtn");
    if (btn) btn.addEventListener("click", toggle);
    document.addEventListener("input", soundSet, true);
    document.addEventListener("click", soundSet, true);
    if (window.ftapi && ftapi.events) {
      ftapi.events.on("newSong", function () { setTimeout(render, 0); }); // after room.js has the new song
    }
  }

  bind();
  return { toggle: toggle, set: set, on: on, render: render };
})();
