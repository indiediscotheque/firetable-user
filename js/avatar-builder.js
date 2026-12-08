/**
 * avatar-builder.js — Your Bouletmaton: the builder (#bm-builderBox), the
 * Profile section that opens it and switches it on or off
 * (#ac-bouletSection), and how the room finds everyone's
 * (js/bouletmaton.js draws them; helpers.js avatarURL decides who shows one).
 *
 * Nobody has a Bouletmaton until they build one. While the room's avatars
 * are Bouletmatons (the default), a member who saved one and switched it on
 * (users/<uid>/boulet, users/<uid>/bouletOn) shows it and everyone else is a
 * robot bust. Any other style a supermod picks (robot busts, cats…) is
 * everyone's, Bouletmatons too, and so are October's monsters. Members
 * switch theirs on or off any time in Profile. While the room shows
 * Bouletmatons, members who haven't built one get a reminder once a visit,
 * whose button opens the builder at every choice at 1.
 */

(function () {
  var known = {};    // uid -> active code or null, for people looked up or seen in the room
  var lastSeen = {}; // uid -> active code or null, as last seen in users/ (to notice a change)
  var prompted = {}; // uid -> the reminder to build one was shown this visit
  var redrawTimer = 0;
  var UID_RE = /^[A-Za-z0-9_-]{1,128}$/; // a database key we can look up

  function valid(code) { return Bouletmaton.isCode(code) ? code : null; }
  /** A member's Bouletmaton if they've built it and switched it on, else null. */
  function active(u) { return u && u.bouletOn === true ? valid(u.boulet) : null; }

  // ─── How the room finds everyone's ───────────────────────────────────────

  firetable.avatars = {
    /**
     * Whether members' own Bouletmatons show right now: the room's style is
     * Bouletmaton (the default) and it isn't October. Any other style a
     * supermod picks is everyone's avatar, Bouletmatons too.
     * @returns {boolean}
     */
    shown: function () {
      return !firetable.avatarForced && (firetable.roomAvatarStyle || DEFAULT_AVATAR_STYLE) === "bouletmaton";
    },
    /** uid -> their switched-on Bouletmaton, null (none, or off), or undefined (not known yet). */
    bouletOf: function (uid) {
      if (!uid || !UID_RE.test(uid)) return null;
      if (uid === ftapi.uid && firetable.myBoulet !== undefined) return firetable.myBouletOn ? firetable.myBoulet : null;
      var u = ftapi.users && ftapi.users[uid];
      if (u) return active(u);
      if (Object.prototype.hasOwnProperty.call(known, uid)) return known[uid];
      return undefined;
    },
    /** Look up someone not in the room: Promise of their switched-on Bouletmaton or null. */
    lookup: function (uid) {
      if (Object.prototype.hasOwnProperty.call(known, uid)) return Promise.resolve(known[uid]);
      var read = function (k) { return ftapi.db().ref("users/" + uid + "/" + k).once("value").then(function (s) { return s.val(); }); };
      var timeout = new Promise(function (ok) { setTimeout(function () { ok(null); }, 5000); });
      return Promise.race([Promise.all([read("boulet"), read("bouletOn")]), timeout]).then(function (r) {
        known[uid] = r ? active({ boulet: r[0], bouletOn: r[1] }) : null;
        return known[uid];
      }, function () { known[uid] = null; return null; });
    }
  };

  /** Draw the room's avatars again (someone changed their Bouletmaton or switched it). */
  function redrawSoon() {
    if (redrawTimer) return;
    redrawTimer = setTimeout(function () {
      redrawTimer = 0;
      firetable.utilities.redrawAvatars();
      firetable.ui.fillBouletFace();
    }, 50);
  }

  /** Notice anyone in the room who saved a new Bouletmaton or switched theirs on or off. */
  function watchUsers(users) {
    var changed = false;
    Object.keys(users || {}).forEach(function (uid) {
      var code = active(users[uid]);
      if (Object.prototype.hasOwnProperty.call(lastSeen, uid) && lastSeen[uid] !== code) {
        changed = true;
        Bouletmaton.forget("u" + uid + "@");
        if (uid === ftapi.uid) {
          firetable.myBoulet = valid(users[uid].boulet);
          firetable.myBouletOn = users[uid].bouletOn === true;
        }
      }
      lastSeen[uid] = code;
      known[uid] = code;
    });
    if (changed) redrawSoon();
  }

  // ─── The builder ─────────────────────────────────────────────────────────

  var B = { start: null, cur: null, drawn: 0 };
  /** The order of the builder's rows: the Bouletmaton's own buttons. */
  var ROWS = ["head", "body", "hair", "mouth", "eyes", "brows", "nose", "beard", "ears", "chin", "detail", "neck", "glasses", "acc", "hand", "hat"];

  function code() { return Bouletmaton.encode(B.cur); }
  function byId(id) { return document.getElementById(id); }
  /** Set the text of the element with this id, when it's there. */
  function say(id, text) { var el = byId(id); if (el) el.textContent = text; }
  /** Listen for `type` on the element with this id, when it's there. */
  function listen(id, type, fn) { var el = byId(id); if (el) el.addEventListener(type, fn); return el; }
  /**
   * A new element: its attributes, then what goes in it (elements or text).
   * @param {string} tag
   * @param {Object} [attrs]
   * @param {Array<Node|string>} [kids]
   */
  function make(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (k) { el.append(k); });
    return el;
  }
  function partOf(key) { return Bouletmaton.PARTS.filter(function (p) { return p.key === key; })[0]; }

  /** Draw the preview, the circle and stage minis, and set every control to match. */
  function render() {
    var c = code();
    var n = ++B.drawn;
    Bouletmaton.draw(c, 512, document.getElementById("bm-preview"));
    Bouletmaton.picture(c, 256).then(function (url) {
      if (n !== B.drawn) return;
      var bg = 'url("' + url + '")';
      document.getElementById("bm-miniCircle").style.backgroundImage = bg;
      document.getElementById("bm-miniStage").style.backgroundImage = bg;
    });
    [["bm-skins", B.cur.skin], ["bm-hairs", B.cur.hair], ["bm-beards", B.cur.beard]].forEach(function (row) {
      document.querySelectorAll("#" + row[0] + " input").forEach(function (input) { input.checked = Number(input.value) === row[1]; });
    });
    Bouletmaton.PARTS.forEach(function (part) {
      var sel = byId("bm-part-" + part.key);
      if (sel) sel.value = String(B.cur.parts[part.key]);
    });
    var reset = byId("bm-reset");
    if (reset) reset.disabled = c === B.start;
  }

  /** The swatches, and a row for each part (‹ menu ›), made once. */
  function buildControls() {
    if (B.built) return;
    B.built = true;
    // a colour row: one radio per swatch; choosing one sets that colour
    var swatches = function (id, name, colours, what, field) {
      var box = byId(id);
      if (!box) return;
      colours.forEach(function (colour, i) {
        var n = i + 1;
        var dot = make("span", { "aria-hidden": "true" });
        dot.style.backgroundColor = colour;
        box.appendChild(make("label", { "class": "bm-swatch", title: what + " " + n },
          [make("input", { type: "radio", name: name, value: n, "aria-label": what + " " + n }), dot]));
      });
      box.addEventListener("change", function (e) {
        if (!e.target.matches("input")) return;
        B.cur[field] = Number(e.target.value);
        render();
      });
    };
    swatches("bm-skins", "bm-skin", Bouletmaton.SKIN_SWATCHES, "Skin tone", "skin");
    swatches("bm-hairs", "bm-hair", Bouletmaton.HAIR_SWATCHES, "Hair colour", "hair");
    swatches("bm-beards", "bm-beard", Bouletmaton.HAIR_SWATCHES, "Beard colour", "beard");
    var parts = byId("bm-parts");
    if (parts) buildParts(parts);
    listen("bm-reset", "click", function () { B.cur = Bouletmaton.decode(B.start); render(); });
    listen("bm-cancel", "click", function () { byId("bm-builderBox").close(); });
    listen("bm-save", "click", save);
  }

  /** A ‹ or › beside a part's menu. */
  function stepButton(key, label, step) {
    return make("button", {
      type: "button", "class": "butt graybutt iconbutt small bm-step", "data-step": step, "data-part": key,
      "aria-label": (step < 0 ? "Previous " : "Next ") + label.toLowerCase(), title: step < 0 ? "Previous" : "Next"
    }, [make("i", { "class": "material-symbols-outlined", "aria-hidden": "true" }, [step < 0 ? "chevron_left" : "chevron_right"])]);
  }

  /** A row for each part: its name, ‹, a menu of its choices, ›. */
  function buildParts(parts) {
    ROWS.forEach(function (key) {
      var part = partOf(key), id = "bm-part-" + key;
      var sel = make("select", { id: id, "data-part": key });
      var count = part.max - (part.blank ? 1 : 0), n = 0;
      for (var v = 1; v <= part.max; v++) sel.appendChild(new Option(v === part.blank ? "None" : (++n) + " of " + count, String(v)));
      if (part.hide) sel.appendChild(new Option("None", "0"));
      parts.appendChild(make("div", { "class": "bm-part" },
        [make("label", { "for": id }, [part.label]), stepButton(key, part.label, -1), sel, stepButton(key, part.label, 1)]));
    });
    parts.addEventListener("change", function (e) {
      if (!e.target.matches("select")) return;
      B.cur.parts[e.target.getAttribute("data-part")] = Number(e.target.value);
      render();
    });
    parts.addEventListener("click", function (e) {
      var btn = e.target.closest(".bm-step");
      if (!btn) return;
      var sel = byId("bm-part-" + btn.getAttribute("data-part"));
      sel.selectedIndex = (sel.selectedIndex + Number(btn.getAttribute("data-step")) + sel.options.length) % sel.options.length;
      B.cur.parts[sel.getAttribute("data-part")] = Number(sel.value);
      render();
    });
  }

  /** Save the Bouletmaton, and whether it's shown (#bm-use). */
  function save() {
    if (!ftapi.uid) return;
    var c = code(), on = document.getElementById("bm-use").checked, box = document.getElementById("bm-builderBox");
    var saveBtn = byId("bm-save");
    saveBtn.disabled = true;
    say("bm-message", "");
    ftapi.db().ref("users/" + ftapi.uid).update({ boulet: c, bouletOn: on }).then(function () {
      setMine(c, on);
      box.close();
      firetable.ui.toast(on ? "Your Bouletmaton is saved" + whenShown(" and on") : "Your Bouletmaton is saved (switched off)", "success");
    }, function (err) {
      say("bm-message", "Couldn't save your Bouletmaton. Try again in a moment.");
      ftapi.saveFailed("your Bouletmaton")(err);
    }).then(function () { saveBtn.disabled = false; });
  }

  /**
   * The end of a "saved"/"on" toast: `now` while the room shows Bouletmatons,
   * else when it will (November, or when a supermod picks Bouletmaton again).
   */
  function whenShown(now) {
    if (firetable.avatarForced) return ". It's monster month: it shows from November";
    return firetable.avatars.shown() ? now : ". It shows when the room's avatars are Bouletmatons again";
  }

  /** Yours changed here: remember it and draw the room again. */
  function setMine(c, on) {
    firetable.myBoulet = c;
    firetable.myBouletOn = !!on;
    known[ftapi.uid] = lastSeen[ftapi.uid] = on ? c : null;
    Bouletmaton.forget("u" + ftapi.uid + "@");
    redrawSoon();
  }

  /**
   * Open the builder on your Bouletmaton (or every choice at 1).
   * @param {boolean} [welcome] - from the reminder: the room shows Bouletmatons and you have none
   */
  firetable.ui.openBouletBuilder = function (welcome) {
    var box = document.getElementById("bm-builderBox");
    if (!box || !ftapi.uid || typeof Bouletmaton === "undefined") return;
    buildControls();
    B.start = firetable.myBoulet || Bouletmaton.FIRST;
    B.cur = Bouletmaton.decode(B.start);
    say("bm-title", firetable.myBoulet ? "Your Bouletmaton" : "Build your Bouletmaton");
    say("bm-intro", welcome
      ? "The room's avatars are Bouletmatons: build yours and it shows as your avatar. Until you do, you're a robot. You can change it, or switch it off, any time in Profile."
      : firetable.myBoulet
        ? "Change anything you like, then save."
        : "Pick each part, then save. Switched on, it's your avatar everywhere in the room while the room's avatars are Bouletmatons.");
    document.getElementById("bm-use").checked = firetable.myBoulet ? firetable.myBouletOn : true;
    say("bm-cancel", welcome ? "Not now" : "Cancel");
    say("bm-save", firetable.myBoulet ? "Save changes" : "Save my Bouletmaton");
    say("bm-message", "");
    render();
    if (!box.open) box.showModal();
  };

  /** Profile: your Bouletmaton (or a prompt to build one), and its on/off switch. */
  firetable.ui.fillBouletFace = function () {
    if (!ftapi.uid) return;
    var face = document.getElementById("ac-bouletFace"), on = document.getElementById("ac-bouletOn");
    var mine = firetable.myBoulet;
    if (face) {
      face.style.backgroundImage = mine ? 'url("' + Bouletmaton.url(mine, 256) + '")' : "";
      face.classList.toggle("is-empty", !mine);
    }
    if (on) {
      on.checked = !!(mine && firetable.myBouletOn);
      on.disabled = !mine;
    }
    say("ac-bouletEdit", mine ? "Change your Bouletmaton" : "Build your Bouletmaton");
    say("ac-bouletHint", bouletHint(mine));
  };

  /** Profile's words under your Bouletmaton: whether it shows, and why not. */
  function bouletHint(mine) {
    if (!mine) return "Build one and it's your avatar whenever the room's avatars are Bouletmatons (the room's default). Until then you're a robot.";
    if (firetable.avatarForced) return "It's monster month: everyone is a monster in October, Bouletmatons too. Yours comes back in November if it's on.";
    if (!firetable.avatars.shown()) {
      var room = firetable.utilities.baseAvatarStyle();
      var label = AVATAR_STYLES.filter(function (x) { return x.value === room; }).map(function (x) { return x.label; })[0] || "one style";
      return "A supermod set everyone's avatars to " + label + ", Bouletmatons too. Yours shows again when the room is back on Bouletmatons" + (firetable.myBouletOn ? "." : ", if it's on.");
    }
    return firetable.myBouletOn ? "On: it's your avatar everywhere in the room." : "Off: you're a robot. Switch it on to use it.";
  }

  /** Switch yours on or off (Profile). */
  function toggle() {
    var box = this, on = box.checked;
    if (!ftapi.uid || !firetable.myBoulet) { box.checked = false; return; }
    box.disabled = true;
    ftapi.db().ref("users/" + ftapi.uid + "/bouletOn").set(on).then(function () {
      setMine(firetable.myBoulet, on);
      firetable.ui.toast(on ? "Your Bouletmaton is on" + whenShown("") : "Your Bouletmaton is off", "success");
    }, function (err) {
      box.checked = !on;
      ftapi.saveFailed("your Bouletmaton")(err);
    }).then(function () { box.disabled = false; firetable.ui.fillBouletFace(); });
  }

  /**
   * The room's avatars are Bouletmatons and you haven't built one: a reminder
   * to build it (once a visit), whose button opens the builder. It waits for
   * an open dialog or another notice to go first. Not in October, nor while a
   * supermod has picked another style for everyone.
   */
  firetable.ui.promptBoulet = function () {
    if (!ftapi.uid || prompted[ftapi.uid] || !firetable.avatars.shown() || firetable.myBoulet !== null) return;
    if (document.querySelector("dialog[open], #ft-toast.show")) {
      clearTimeout(firetable.ui._bouletPromptTimer);
      firetable.ui._bouletPromptTimer = setTimeout(firetable.ui.promptBoulet, 3000);
      return;
    }
    prompted[ftapi.uid] = true;
    firetable.ui.toast("Reminder: build your Bouletmaton. The room's avatars are Bouletmatons, and until you build yours you're a robot.", "notice", {
      duration: 20000,
      actions: [{ label: "Build it", fn: function () { firetable.ui.openBouletBuilder(true); } }, { label: "Not now", fn: function () {} }]
    });
  };

  /** Bindings, from ui.init. */
  firetable.ui.setupAvatarBuilder = function () {
    listen("ac-bouletEdit", "click", function () { firetable.ui.openBouletBuilder(false); });
    listen("ac-bouletOn", "change", toggle);
    ftapi.events.on("usersChanged", watchUsers);
    ftapi.events.on("loggedIn", function (data) {
      var u = (data && data.user) || {};
      firetable.myBoulet = valid(u.boulet);
      firetable.myBouletOn = u.bouletOn === true;
      if (ftapi.uid) known[ftapi.uid] = lastSeen[ftapi.uid] = active(u);
      Bouletmaton.forget("u" + ftapi.uid + "@");
      firetable.ui.fillBouletFace();
      // only when yours shows: otherwise nothing on the page changes (and a
      // redraw re-renders the people and the stage just after signing in)
      if (firetable.myBouletOn && firetable.myBoulet && firetable.avatars.shown()) redrawSoon();
      firetable.ui.promptBoulet();
    });
  };
})();
