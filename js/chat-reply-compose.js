/**
 * chat-reply-compose.js — writing a reply: loaded the first time a message's
 * ↩ is pressed (js/chat-reply.js).
 *
 * - A bar over the chat box says who and what you're answering, with ×
 *   (or Escape) to drop it. What you've typed stays either way.
 * - Sending saves the message with `replyTo`. Until the rules with it are
 *   published (the hostbot's firebase-rules.json), a reply goes as an
 *   ordinary message starting "@name", so it still reaches them.
 */
(function () {
  var R = firetable.chatReply;
  var C = { pending: null }; // the message being answered, while the bar is up

  /** The bar (made the first time). */
  function bar() {
    var el = R.byId("replyBar");
    if (el) return el;
    var bottom = R.byId("chatbottom");
    if (!bottom) return null;
    bottom.insertAdjacentHTML("beforebegin",
      '<div id="replyBar" hidden><i class="material-symbols-outlined" aria-hidden="true">reply</i>' +
      '<span class="replyBarText">Replying to <b></b> <span class="replyBarSnip"></span></span>' +
      '<button type="button" class="replyBarX material-symbols-outlined" aria-label="Cancel reply" title="Cancel reply (Esc)">close</button></div>');
    el = R.byId("replyBar");
    el.querySelector(".replyBarX").addEventListener("click", function () {
      C.cancel();
      var box = R.byId("newchat");
      if (box) box.focus();
    });
    return el;
  }

  /**
   * Focus the chat box. When the chat isn't on screen (Discover, or another
   * tab on phones: a reply from the @ inbox), Live's chat is shown first,
   * scrolled to the message being answered (js/mention-jump.js).
   */
  function focusBox(box, chatID) {
    var chat = R.byId("actualChat");
    if (chat && chat.getClientRects().length) return box.focus();
    firetable.mentionJump.show(chatID).then(function () { box.focus(); });
  }

  /** Start answering a message: the bar goes up and the chat box takes the focus. */
  C.start = function (chatID) {
    var box = R.byId("newchat"), el = bar();
    if (!box || box.disabled || !el) return;
    if (firetable.chatEdit.pending()) firetable.chatEdit.compose.cancel(); // an edit is dropped first (js/chat-edit.js)
    C.pending = chatID;
    el.querySelector("b").textContent = "…";
    el.querySelector(".replyBarSnip").textContent = "";
    R.info(chatID).then(function (m) {
      if (C.pending !== chatID) return;
      el.querySelector("b").textContent = R.nameOf(m);
      el.querySelector(".replyBarSnip").textContent = R.snippet(m);
    });
    el.hidden = false;
    box.setAttribute("aria-describedby", "replyBar");
    focusBox(box, chatID);
  };

  /** Drop the reply (the bar goes; what's typed stays). */
  C.cancel = function () {
    C.pending = null;
    var el = R.byId("replyBar"), box = R.byId("newchat");
    if (el) el.hidden = true;
    if (box && box.getAttribute("aria-describedby") === "replyBar") box.removeAttribute("aria-describedby");
  };

  /** Save a message and its feed entry in one write (as ftapi.actions.postChat, js/chat-gate.js, but failing out loud). */
  function post(data) {
    var db = ftapi.db(), chatID = db.ref("chatData").push().key, feedID = db.ref("chatFeed").push().key;
    var updates = {};
    updates["chatData/" + chatID] = Object.assign({}, data, { feedID: feedID });
    updates["chatFeed/" + feedID] = { chatID: chatID };
    updates["lastChat/" + ftapi.uid] = firebase.database.ServerValue.TIMESTAMP; // slow mode's clock (js/chat-gate.js)
    return db.ref().update(updates).then(function () { firetable.chatGate.sent(); });
  }

  /** Rules without replyTo yet (or the message just went): the reply as "@name …". */
  function asMention(id, txt) {
    return R.info(id).then(function (m) {
      var at = m && m.id !== ftapi.uid ? "@" + R.nameOf(m) : "";
      var plain = at && txt.toLowerCase().indexOf(at.toLowerCase()) === -1 ? (at + " " + txt).slice(0, 240) : txt;
      return ftapi.actions.sendChat(plain);
    });
  }

  /**
   * Send the reply (the bar goes).
   * @param {string} txt
   * @returns {Promise}
   */
  C.send = function (txt) {
    var id = C.pending;
    C.cancel();
    var data = { time: firebase.database.ServerValue.TIMESTAMP, id: ftapi.uid, txt: txt, name: ftapi.uname, replyTo: id };
    return post(data).catch(function (err) {
      if (!err || !/permission/i.test(err.code || err.message)) throw err;
      return asMention(id, txt);
    }).catch(ftapi.saveFailed("a chat message", "Couldn't send that message. Try again in a moment."));
  };

  // Escape drops the reply (capture: before the :emoji suggestions take Escape for themselves)
  var box = R.byId("newchat");
  if (box) {
    box.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !C.pending) return;
      if (firetable.emojiSuggest && firetable.emojiSuggest.open) return;
      e.preventDefault();
      C.cancel();
    }, true);
  }

  R.compose = C;
})();
