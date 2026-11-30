/**
 * at-picker.js — @-mentions in chat: click a name to @ them, and the picker
 * of names (#atPicker) that opens when you type @.
 *
 * Typing @ (chat.js) starts it (initAtLand): every name in the room, and
 * "everyone". Each letter after it narrows the list (updateAtLand); Tab,
 * Enter or a click takes the selected name (chooseAt); @ again, Escape or a
 * space leaves it (exitAtLand). The keys themselves are chat.js's.
 *
 * Depends on: state.js (firetable), helpers.js (firetable.utilities),
 *   chat.js (firetable.ui.mentionInChat), firetable.js (ftapi.users)
 */

Object.assign(firetable.utilities, {

  // ─── Chat @-Mention Click Handler ────────────────────────────────────────

  /**
   * Attach a click handler to an element that inserts "@username " into the chat input.
   * Works on .prson (user list), .ft-avatar (chat avatar), and .chatName elements.
   * @param {?Element} element - the element (nothing happens without one)
   */
  chatAt: function (element) {
    if (!element) return;
    element.addEventListener("click", function () {
      var nameToAt, el = null;
      if (element.classList.contains("prson")) {
        el = element.querySelector(".prsnName");
      } else if (element.classList.contains("ft-avatar")) {
        var content = element.nextElementSibling;
        el = content && content.matches(".chatContent") ? content.querySelector(".chatName") : null;
      } else if (element.classList.contains("chatName")) {
        el = element;
      }
      if (el) nameToAt = el.textContent;
      firetable.ui.mentionInChat(nameToAt);
    });
  },

  // ─── @-Mention Autocomplete ──────────────────────────────────────────────

  /**
   * Enter @-mention mode: populate the list of all usernames + "everyone".
   */
  initAtLand: function () {
    firetable.atLand = true;
    firetable.atString = "";
    firetable.atUsers = ["everyone"];
    for (var user in ftapi.users) {
      firetable.atUsers.push(ftapi.users[user].username);
    }
    firetable.atUsersFiltered = firetable.atUsers.sort();
  },

  /**
   * Filter the @-mention dropdown to match the characters typed so far.
   */
  updateAtLand: function () {
    firetable.atUsersFiltered = firetable.atUsers
      .filter(function (user) {
        return user.toLowerCase().startsWith(firetable.atString.toLowerCase());
      })
      .sort();
    firetable.utilities.drawAtPicker();
  },

  /**
   * Fill the @-mention picker (#atPicker) with firetable.atUsersFiltered, the
   * first one selected, or say no one matches.
   */
  drawAtPicker: function () {
    var picker = document.getElementById('atPicker');
    if (!picker) return;
    var names = firetable.atUsersFiltered || [];
    var html = names.map(function (name, i) {
      return '<div class="atPickerThing"><button class="butt graybutt" role="option" aria-selected="' + (i === 0) + '">@' +
        firetable.utilities.htmlEscape(name) + '</button></div>';
    }).join('');
    picker.innerHTML = html || '<div class="atPickerThing"><i>No users match</i></div>';
  },

  /**
   * Accept an @-mention selection: insert the name, close the picker.
   * @param {string} atPeep - Username to insert (without the @)
   */
  chooseAt: function (atPeep) {
    var chatText = document.getElementById('newchat');
    if (chatText) {
      // Remove the partial string the user typed after @
      if (firetable.atString.length > 0) {
        chatText.value = chatText.value.slice(0, firetable.atString.length * -1);
      }
      chatText.value = chatText.value + atPeep + " ";
    }
    firetable.utilities.exitAtLand();
  },

  /**
   * Exit @-mention mode: reset state and hide the picker.
   */
  exitAtLand: function () {
    firetable.atLand = false;
    firetable.atUsersFiltered = [];
    firetable.atString = "";
    var picker = document.getElementById('atPicker');
    if (picker) {
      picker.classList.remove('show');
      picker.replaceChildren();
    }
  }
});

/**
 * The picker's keys and clicks: Up and Down move through the names (from the
 * box, or from a name), Tab or Enter takes the selected one, Escape closes;
 * leaving the box closes it too (after a moment, so a click on a name lands).
 */
firetable.atPicker = {
  /** The names' buttons, in order. */
  buttons: function () {
    return Array.prototype.slice.call(document.querySelectorAll("#atPicker .butt"));
  },

  /** A name's button, without its @. */
  nameOf: function (btn) {
    return btn.textContent.replace("@", "");
  },

  /** Back to the chat box (after taking a name, or Escape). */
  focusBox: function () {
    var box = document.getElementById("newchat");
    if (box) box.focus();
  },

  /** Up and Down on a name: select the one above or below (round the ends) and move there. */
  step: function (btn, by) {
    var all = firetable.atPicker.buttons();
    var i = all.indexOf(btn) + by;
    var to = all[(i + all.length) % all.length];
    if (!to) return;
    all.forEach(function (b) { b.setAttribute("aria-selected", "false"); });
    to.setAttribute("aria-selected", "true");
    to.focus();
  },

  /** Keys on a name in the picker. */
  onNameKey: function (e, btn) {
    var A = firetable.atPicker;
    if (e.key === "ArrowUp") A.step(btn, -1);
    else if (e.key === "ArrowDown") A.step(btn, 1);
    else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      firetable.utilities.chooseAt(A.nameOf(btn));
      A.focusBox();
    } else if (e.key === "Escape") {
      firetable.utilities.exitAtLand();
      A.focusBox();
    }
  },

  /** Keys in the chat box while the picker is open: Down and Up into the names, Escape closes. */
  onBoxKey: function (e) {
    var all = firetable.atPicker.buttons();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      var sel = document.querySelector('#atPicker .butt[aria-selected="true"]') || all[0];
      if (sel) sel.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (all.length) all[all.length - 1].focus();
    } else if (e.key === "Escape") {
      firetable.utilities.exitAtLand();
    }
  },

  /** Backspace narrows less (or closes at the @); Up and Down move into the names. */
  onBoxKeyUp: function (e) {
    var all = firetable.atPicker.buttons();
    if (e.key === "Backspace") {
      if (!firetable.atString) {
        firetable.utilities.exitAtLand();
      } else {
        firetable.atString = firetable.atString.slice(0, -1);
        firetable.utilities.updateAtLand();
      }
    } else if (e.key === "ArrowUp") {
      if (all.length) all[all.length - 1].focus();
    } else if (e.key === "ArrowDown") {
      if (all[0]) all[0].focus();
    }
  },

  /** Tab in the box takes the selected name (or the first). */
  onBoxTab: function (e) {
    e.preventDefault();
    var active = document.querySelector('#atPicker .butt[aria-selected="true"]');
    var name = active ? firetable.atPicker.nameOf(active) : (firetable.atUsersFiltered[0] || null);
    if (name) firetable.utilities.chooseAt(name);
    else firetable.utilities.exitAtLand();
  },

  /** A click on a name takes it, then puts the caret back at the end of the box. */
  onNameClick: function (e, btn) {
    e.preventDefault();
    firetable.utilities.chooseAt(firetable.atPicker.nameOf(btn));
    setTimeout(function () {
      var box = document.getElementById("newchat");
      if (!box) return;
      var text = box.value;
      box.focus();
      box.value = "";
      box.value = text;
    }, 250);
  },

  /**
   * Listen. Called from chat.js after the box's own keydown (send, and @ to
   * open the picker), so Tab here comes after it as before.
   */
  init: function () {
    var A = firetable.atPicker;
    var box = document.getElementById("newchat");
    if (!box) return;
    box.addEventListener("blur", function () {
      if (!firetable.atLand) return;
      setTimeout(function () {
        var picker = document.getElementById("atPicker");
        if (!(picker && picker.matches(":focus-within")) && !document.querySelector("#atPicker .butt:focus")) {
          firetable.utilities.exitAtLand();
        }
      }, 150);
    });
    box.addEventListener("keyup", function (e) { if (firetable.atLand) A.onBoxKeyUp(e); });
    box.addEventListener("keydown", function (e) { if (firetable.atLand && e.key === "Tab") A.onBoxTab(e); });
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("#atPicker .butt");
      if (btn) A.onNameClick(e, btn);
    });
    document.addEventListener("keydown", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var btn = t.closest("#atPicker .butt");
      if (btn) return A.onNameKey(e, btn);
      if (t.id === "newchat" && firetable.atLand) A.onBoxKey(e);
    });
  }
};
