/**
 * chat-reactions.js — emoji reactions on chat messages (#51).
 *
 * chatData/<id>/reactions/<emoji>/<uid> = true. Each message on screen
 * listens to its own reactions; the listener goes when the message does.
 * A message's ☺+ opens the picker above it; its chips (emoji and count, your
 * own marked) add or take back yours. On touch screens, tapping a message
 * shows its ☺+ (one at a time).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), helpers.js
 *   (pluralize, oncePerFrame, usersSig), ui.js (toast, positionPopover)
 */

firetable.actions = firetable.actions || {};

firetable.chatReactions = {
  // [key, emoji, name if not the key's]. Keys are stored, so never rename one.
  LIST: [
    ["thumbsup", "👍"], ["heart", "❤️"], ["joy", "😂"], ["fire", "🔥"],
    ["open_mouth", "😮"], ["cry", "😢"], ["clap", "👏"], ["raised_hands", "🙌"],
    ["mirror_ball", "🪩", "disco ball"], ["man_dancing", "🕺"], ["woman_dancing", "💃"]
  ],
  KEY_RE: /^[a-z0-9_+-]{1,40}$/,

  /**
   * A message's reaction bar. Message keys are part of ids, so they're found
   * by id, never pasted into a selector (where "," or "*" would match others).
   * @param {string} chatID
   * @returns {?Element}
   */
  bar: function (chatID) {
    return document.getElementById("reactions" + chatID);
  },

  /** Whether you've given this reaction (its chip is marked yours). */
  mine: function (chatID, key) {
    var bar = firetable.chatReactions.bar(chatID);
    return !!(bar && bar.querySelector('.reactChip.mine[data-key="' + key + '"]'));
  }
};
firetable.reactionListeners = {};

/** The emoji for a reaction key (our set, then the emoji map, else :key:). */
firetable.utilities.reactionEmoji = function (key) {
  var list = firetable.chatReactions.LIST;
  for (var i = 0; i < list.length; i++) if (list[i][0] === key) return list[i][1];
  var map = firetable.emojiMap;
  return (map && Object.prototype.hasOwnProperty.call(map, key)) ? map[key] : ":" + key + ":";
};

/** Add or remove your reaction. */
firetable.actions.toggleReaction = function (chatID, key) {
  if (!ftapi.uid || !ftapi.utilities.isSafeKey(chatID) || !firetable.chatReactions.KEY_RE.test(key)) return;
  var ref = ftapi.db().ref("chatData/" + chatID + "/reactions/" + key + "/" + ftapi.uid);
  (firetable.chatReactions.mine(chatID, key) ? ref.remove() : ref.set(true)).catch(function () {
    firetable.ui.toast(firetable.chatGate.blocked("", "react") || "Reactions aren't available yet.", "error");
  });
};

/** One chip: the emoji, how many, who (in its name), marked when it's yours. */
firetable.chatReactions.chip = function (key, uids) {
  var names = uids.map(function (u) {
    return (ftapi.users[u] && ftapi.users[u].username) || (u === ftapi.uid ? ftapi.uname : null);
  }).filter(Boolean);
  var label = (names.length ? names.join(", ") : firetable.utilities.pluralize(uids.length, "person", "people")) + " reacted";
  var chip = document.createElement("button");
  chip.type = "button";
  chip.className = "reactChip";
  chip.setAttribute("data-key", key);
  chip.title = label;
  chip.setAttribute("aria-label", label + " with " + key.replace(/_/g, " "));
  chip.classList.toggle("mine", uids.indexOf(ftapi.uid) !== -1);
  chip.innerHTML = '<span class="reactEmoji"></span><span class="reactCount"></span>';
  chip.firstChild.textContent = firetable.utilities.reactionEmoji(key);
  chip.lastChild.textContent = uids.length;
  return chip;
};

/** Draw the reaction chips under a message. */
firetable.ui.renderReactions = function (chatID, reactions) {
  var bar = firetable.chatReactions.bar(chatID);
  if (!bar) return;
  var keys = Object.keys(reactions || {}).filter(function (k) {
    return reactions[k] && Object.keys(reactions[k]).length;
  });
  bar.replaceChildren.apply(bar, keys.map(function (key) { return firetable.chatReactions.chip(key, Object.keys(reactions[key])); }));
  bar.classList.toggle("has-reactions", keys.length > 0);
  if (keys.length && typeof twemoji !== "undefined") twemoji.parse(bar);
};

/** Start listening to a message's reactions (once). */
firetable.actions.watchReactions = function (chatID) {
  if (!ftapi.utilities.isSafeKey(chatID) || firetable.reactionListeners[chatID]) return;
  var ref = ftapi.db().ref("chatData/" + chatID + "/reactions");
  var l = { ref: ref, val: null };
  l.fn = ref.on("value", function (snap) {
    l.val = snap.val();
    firetable.ui.renderReactions(chatID, l.val);
  }, function () {
    // not readable any more (the message was deleted, or its sender blocked
    // or blocked by you): the database has dropped the listener
    if (firetable.reactionListeners[chatID] === l) delete firetable.reactionListeners[chatID];
  });
  firetable.reactionListeners[chatID] = l;
};

/** Stop listening for messages that left the chat. */
firetable.actions.unwatchReactions = function (chatID) {
  var l = firetable.reactionListeners[chatID];
  if (!l) return;
  l.ref.off("value", l.fn);
  delete firetable.reactionListeners[chatID];
};

(function () {
  var R = firetable.chatReactions;
  var unshow = function () {
    document.querySelectorAll("#chats .chatText.show-react").forEach(function (t) { t.classList.remove("show-react"); });
  };

  /** ☺+ on a message: the picker above it (the same ☺+ again closes it). */
  var openPicker = function (pop, btn) {
    var text = btn.closest(".chatText");
    var chatID = text ? text.getAttribute("data-chat") : null;
    if (pop.matches(":popover-open")) { pop.hidePopover(); if (firetable.reactingTo === chatID) return; }
    firetable.reactingTo = chatID;
    pop.style.visibility = "hidden";
    pop.showPopover();
    firetable.ui.positionPopover(btn, pop, document.getElementById("reactPickerArrow"), "top").then(function () {
      var first = pop.querySelector(".reactPick");
      if (first) first.focus();
    });
  };

  /** Touch screens: tapping a message shows its reaction button (one at a time). */
  var touchShow = function (text, target) {
    if (!window.matchMedia("(hover: none)").matches) return;
    if (target.closest("a, button, .chatTime, .reactChip")) return;
    var on = !text.classList.contains("show-react");
    unshow();
    text.classList.toggle("show-react", on);
  };

  /** The chat's clicks: ☺+, a chip, and (touch) showing a message's ☺+. */
  var bindChat = function (chats, pop) {
    chats.addEventListener("click", function (e) {
      var t = e.target;
      var add = t.closest(".reactAdd");
      if (add) {
        e.stopPropagation();
        return openPicker(pop, add);
      }
      var chip = t.closest(".reactChip");
      if (chip) {
        var bar = chip.closest(".chatReactions");
        if (bar) firetable.actions.toggleReaction(bar.id.replace("reactions", ""), chip.getAttribute("data-key"));
      }
      var text = t.closest(".chatText");
      if (text) touchShow(text, t);
      else unshow();
    });
  };

  /** The picker: one button per reaction; ← → move along it. */
  var bindPicker = function (pop) {
    var picker = pop.querySelector(".reactPicker");
    R.LIST.forEach(function (r) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.className = "reactPick";
      b.setAttribute("data-key", r[0]);
      b.title = r[2] || r[0].replace(/_/g, " ");
      b.setAttribute("aria-label", b.title);
      b.textContent = r[1];
      picker.appendChild(b);
    });
    if (typeof twemoji !== "undefined") twemoji.parse(picker);
    pop.addEventListener("click", function (e) {
      var pick = e.target.closest(".reactPick");
      if (!pick) return;
      var chatID = firetable.reactingTo;
      pop.hidePopover();
      unshow();
      var key = pick.getAttribute("data-key");
      // picking one you already gave just keeps it
      if (!R.KEY_RE.test(key || "")) return;
      if (!R.mine(chatID, key)) firetable.actions.toggleReaction(chatID, key);
    });
    pop.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      var items = Array.prototype.slice.call(pop.querySelectorAll(".reactPick"));
      var idx = items.indexOf(document.activeElement);
      var next = e.key === "ArrowRight" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
      items[next].focus();
    });
  };

  /** Wire the picker and chips up (from chat.js setupChatEvents). */
  R.init = function () {
    var pop = document.getElementById("reactPickerPopover"), chats = document.getElementById("chats");
    if (!pop || !chats) return;
    bindPicker(pop);
    bindChat(chats, pop);
    // names in chip tooltips fill in as the people list arrives (only when a
    // name changed: not on every tab someone hides or shows)
    var reactNames = null;
    ftapi.events.on("usersChanged", firetable.utilities.oncePerFrame(function () {
      var sig = firetable.utilities.usersSig(["username"]);
      if (sig === reactNames) return;
      reactNames = sig;
      Object.keys(firetable.reactionListeners).forEach(function (id) {
        var bar = R.bar(id);
        // from what the listener last had: no read (one the database turns
        // down, for a message deleted since, would go unhandled)
        if (bar && bar.classList.contains("has-reactions")) firetable.ui.renderReactions(id, firetable.reactionListeners[id].val);
      });
    }));
  };
})();
