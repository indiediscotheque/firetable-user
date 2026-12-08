/**
 * chat-edit-compose.js — editing a message: loaded the first time a ✎ is
 * pressed, ↑ in an empty chat box, or someone's edit arrives (js/chat-edit.js).
 *
 * - The message's words go in the chat box, with a bar over it ("Editing
 *   your message", × or Escape to stop). What you were writing is set aside
 *   and comes back when the edit is saved or dropped.
 * - Enter (or the send button) saves: the new text and when, on the message
 *   and its feed entry, in one write. Unchanged: nothing is written. Empty:
 *   nothing happens (the box's Enter ignores it). A mute, or a link while
 *   links are for mods only, holds it back with the reason, as a new message
 *   would be (js/chat-gate.js); slow mode doesn't apply to edits.
 * - A reply being written is dropped first (its bar goes).
 * - An edit arriving (anyone's, yours too) is drawn in its line: redraw().
 */
(function () {
  var E = firetable.chatEdit, R = firetable.chatReply;
  var C = { pending: null }; // the message being edited
  var was = null;            // {txt, draft}: its words, and what the box had before

  /** The bar (made the first time). */
  function bar() {
    var el = R.byId("editBar");
    if (el) return el;
    var bottom = R.byId("chatbottom");
    if (!bottom) return null;
    bottom.insertAdjacentHTML("beforebegin",
      '<div id="editBar" hidden><i class="material-symbols-outlined" aria-hidden="true">edit</i>' +
      '<span class="editBarText">Editing your message <span class="editBarKeys">Enter to save, Esc to cancel</span></span>' +
      '<button type="button" class="editBarX material-symbols-outlined" aria-label="Cancel editing" title="Cancel editing (Esc)">close</button></div>');
    el = R.byId("editBar");
    el.querySelector(".editBarX").addEventListener("click", function () {
      C.cancel();
      var box = R.byId("newchat");
      if (box) box.focus();
    });
    return el;
  }

  /** The box shows text, cursor at the end, sized to fit. */
  function fill(box, txt) {
    box.value = txt;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.setSelectionRange(txt.length, txt.length);
  }

  /** Mark (or unmark) the message's line as the one being edited. */
  function lit(chatID, on) {
    var line = chatID && document.getElementById("chattxt" + chatID);
    if (line) line.classList.toggle("is-editing", on);
  }

  /** Start editing one of your messages: its words go in the box. */
  C.start = function (chatID) {
    var box = R.byId("newchat"), el = bar();
    var line = document.getElementById("chattxt" + chatID);
    if (!box || box.disabled || !el || !line || !line.querySelector(":scope > .editAdd")) return;
    if (C.pending) C.cancel();
    if (R.compose && R.compose.pending) R.compose.cancel();
    R.info(chatID).then(function (m) {
      if (!m || m.hidden || m.id !== ftapi.uid) return firetable.ui.toast("That message can't be edited any more.");
      C.pending = chatID;
      was = { txt: String(m.txt || ""), draft: box.value };
      lit(chatID, true);
      el.hidden = false;
      box.setAttribute("aria-describedby", "editBar");
      fill(box, was.txt);
      box.focus();
    });
  };

  /** Stop editing: the bar goes and what you were writing comes back. */
  C.cancel = function () {
    var id = C.pending, draft = was ? was.draft : "";
    C.pending = null;
    was = null;
    lit(id, false);
    var el = R.byId("editBar"), box = R.byId("newchat");
    if (el) el.hidden = true;
    if (!box || !id) return;
    if (box.getAttribute("aria-describedby") === "editBar") box.removeAttribute("aria-describedby");
    fill(box, draft);
  };

  /** Why this edit can't be saved ("" when it can). */
  function why(txt) {
    if (txt.charAt(0) === "!" || txt.charAt(0) === "/") return "A message can't be edited into a command. Send it as a new one.";
    if (firetable.actions.isReactionText(txt)) return "A message can't be edited into a 🔥 or 🌧. Send it as a new one.";
    return firetable.chatGate.blocked(txt, "edit");
  }

  /** Save the new words: the message and its feed entry, in one write. */
  function save(chatID, feedID, txt) {
    var at = firebase.database.ServerValue.TIMESTAMP, updates = {};
    updates["chatData/" + chatID + "/txt"] = txt;
    updates["chatData/" + chatID + "/edited"] = at;
    updates["chatFeed/" + feedID + "/edited"] = at;
    return ftapi.db().ref().update(updates)
      .catch(ftapi.saveFailed("an edit", "Couldn't save your edit. Try again in a moment."));
  }

  /**
   * Save the edit (the bar goes, and what you were writing comes back).
   * @param {string} txt - the chat box's text (not empty)
   * @returns {boolean|undefined} false: not saved, keep the text
   */
  C.send = function (txt) {
    var id = C.pending, before = was ? was.txt : "";
    var line = document.getElementById("chattxt" + id), feedID = line && line.getAttribute("data-feed");
    if (!line || !feedID) {
      firetable.ui.toast("That message is no longer in the chat.");
      return false;
    }
    var reason = txt === before ? "" : why(txt);
    if (reason) {
      firetable.ui.toast(reason, "notice");
      return false;
    }
    // chat.js empties the box once this returns: put the draft back after
    Promise.resolve().then(C.cancel);
    if (txt !== before) save(id, feedID, txt);
  };

  /**
   * Draw a message's new words in its line, keeping its buttons, card and
   * reactions. Folding (show more), what kind of line it is, and its emoji
   * are worked out again.
   * @param {Object} chatData - as read: chatID, txt, edited
   */
  C.redraw = function (chatData) {
    var line = document.getElementById("chattxt" + chatData.chatID);
    if (!line || line.textContent === "[message removed]") return;
    Array.prototype.slice.call(line.childNodes).forEach(function (n) {
      if (!(n.nodeType === 1 && n.matches(E.CONTROLS))) n.remove();
    });
    line.insertAdjacentHTML("afterbegin", firetable.ui.formatChatText(String(chatData.txt || "")));
    E.mark(line, chatData.edited);
    if (typeof twemoji !== "undefined") twemoji.parse(line);
    var more = line.nextElementSibling;
    if (more && more.classList.contains("chat-expand-btn")) more.remove();
    line.classList.remove("is-collapsed", "ch-cmd");
    firetable.chatView.collapse(line);
    firetable.chatLines.mark(line, chatData);
    firetable.chatReply.edited(chatData);
  };

  // Escape stops editing (capture: before the :emoji suggestions take Escape for themselves)
  var box = R.byId("newchat");
  if (box) {
    box.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !C.pending) return;
      if (firetable.emojiSuggest && firetable.emojiSuggest.open) return;
      e.preventDefault();
      C.cancel();
    }, true);
  }

  E.compose = C;
})();
