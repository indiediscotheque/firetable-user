/**
 * chat-edit.js — editing your own chat messages: what every visit needs.
 *
 * - Your messages get a ✎ (beside ↩ and ☺+; on touch screens, tap the
 *   message first). ↑ in an empty chat box edits your latest one. Either
 *   loads js/chat-edit-compose.js the first time: the bar over the chat box,
 *   the saving, and redrawing an edited line live there.
 * - An edit saves the new text with `edited` (when) on the message and on
 *   its feed entry, in one write (the hostbot's firebase-rules.json checks
 *   it's yours, not hidden, and not turned into a bot command). The feed
 *   entry changing tells everyone (firetable.js emits chatChanged): the line
 *   is drawn again, with "(edited)" after it. The bot's word filter reads an
 *   edited message again (the hostbot's lib/moderation.js).
 * - Quotes of the message in replies follow the edit (js/chat-reply.js).
 *
 * chat.js calls decorate() for each message and asks pending() while you
 * type; chat-commands.js sends through send(). Styles: looks.css (.editAdd,
 * .chatEdited, #editBar).
 */
firetable.chatEdit = (function () {
  var SAFE = /^[A-Za-z0-9_-]{1,40}$/;
  // what sits in a message's line besides its words (kept when it's redrawn)
  var CONTROLS = ".modDelete, .reactAdd, .replyAdd, .editAdd, .chatCard, .chat-grab-wrap, .chat-dance-wrap, .chatEdited";
  var mine = []; // your messages in the chat, oldest first (↑ edits the last)
  var E = { compose: null, CONTROLS: CONTROLS };

  /** Is one being edited now? */
  E.pending = function () { return !!(E.compose && E.compose.pending); };

  /** Can this message be edited by you? Yours, shown, and an ordinary message. */
  E.canEdit = function (chatData) {
    if (!chatData || !ftapi.uid || chatData.id !== ftapi.uid || chatData.hidden || chatData.botCmd) return false;
    if (!SAFE.test(chatData.chatID || "") || !SAFE.test(chatData.feedID || "")) return false;
    var txt = String(chatData.txt || "");
    return txt.charAt(0) !== "!" && !firetable.actions.isReactionText(txt);
  };

  /** "(edited)" after the words, with when on hover. */
  E.mark = function (line, at) {
    var old = line.querySelector(":scope > .chatEdited");
    if (old) old.remove();
    if (typeof at !== "number") return;
    var mark = document.createElement("span");
    mark.className = "chatEdited";
    mark.textContent = "(edited)";
    mark.title = "Edited " + firetable.chatGate.when(at);
    var first = line.querySelector(":scope > :is(" + CONTROLS + ")");
    line.insertBefore(mark, first);
  };

  /**
   * A message just drawn (chat.js): "(edited)" if it was, and ✎ if it's yours.
   * @param {Object} chatData - the message (chatID, feedID, id, edited…)
   * @param {Element} line - its .chatText
   */
  E.decorate = function (chatData, line) {
    if (!line || chatData.hidden) return;
    E.mark(line, chatData.edited);
    if (!E.canEdit(chatData)) return;
    line.setAttribute("data-feed", chatData.feedID);
    line.insertAdjacentHTML("beforeend", '<button type="button" class="editAdd material-symbols-outlined" title="Edit" aria-label="Edit your message">edit</button>');
    mine.push(chatData.chatID);
    if (mine.length > 200) mine.shift();
  };

  /** Your latest message still in the chat (for ↑), or "". */
  E.latest = function () {
    for (var i = mine.length - 1; i >= 0; i--) {
      var line = document.getElementById("chattxt" + mine[i]);
      if (line && line.querySelector(":scope > .editAdd")) return mine[i];
    }
    return "";
  };

  /** The editor and the redrawing (js/chat-edit-compose.js), loaded the first time either is needed. */
  function load() { return ftLazy.own("edit-js", "js/chat-edit-compose.js"); }

  /**
   * Draw a message's new words in its line (js/chat-edit-compose.js).
   * @param {Object} chatData - as read: chatID, txt, edited
   * @returns {Promise}
   */
  E.redraw = function (chatData) {
    return load().then(function () { E.compose.redraw(chatData); });
  };

  /** A feed entry changed (firetable.js): an edit is read and drawn again. */
  function changed(feedData) {
    var id = feedData && feedData.chatID;
    if (!SAFE.test(id || "") || typeof feedData.edited !== "number" || feedData.hidden) return;
    ftapi.lookup.chatData(id).then(function (d) {
      if (!d || typeof d !== "object" || typeof d.txt !== "string") return;
      d.chatID = id;
      E.redraw(d).then(function () {
        if (E.compose.pending === id) E.compose.cancel(); // saved elsewhere (another tab)
      }, function () { /* offline: the line keeps its old words until the chat reloads */ });
    });
  }

  /** Start editing a message of yours (the editor loads the first time). */
  E.start = function (chatID) {
    if (!SAFE.test(chatID || "") || !ftapi.uid) return;
    load().then(function () {
      E.compose.start(chatID);
    }, function () {
      firetable.ui.toast("Couldn't start editing. Check your connection and try again.", "error");
    });
  };

  /**
   * Save what's in the chat box as the edit.
   * @param {string} txt
   * @returns {boolean|undefined} false: not saved, keep the text
   */
  E.send = function (txt) {
    return E.compose.send(txt);
  };

  /** ↑ in an empty chat box: edit your latest message. */
  function upKey(e) {
    if (e.key !== "ArrowUp" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (this.value !== "" || E.pending() || firetable.atLand || (firetable.emojiSuggest && firetable.emojiSuggest.open)) return;
    var id = E.latest();
    if (!id) return;
    e.preventDefault();
    E.start(id);
  }

  ftapi.events.on("chatChanged", changed);
  ftapi.events.on("chatRemoved", function (data) {
    if (E.compose && data && E.compose.pending === data.chatID) E.compose.cancel();
  });
  ftapi.events.on("loggedOut", function () {
    mine = [];
    if (E.pending()) E.compose.cancel();
  });
  var chats = firetable.chatReply.byId("chats");
  if (chats) {
    chats.addEventListener("click", function (e) {
      var add = e.target.closest(".editAdd");
      var line = add && add.closest(".chatText");
      if (line) E.start(line.id.replace(/^chattxt/, ""));
    });
  }
  var box = firetable.chatReply.byId("newchat");
  if (box) box.addEventListener("keydown", upKey);

  return E;
})();
