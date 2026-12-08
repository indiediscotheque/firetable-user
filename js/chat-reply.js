/**
 * chat-reply.js — replies in the chat: what every visit needs to show them.
 *
 * - Each message gets a ↩ (beside its ☺+; on touch screens, tap the message
 *   first). Pressing it loads js/chat-reply-compose.js the first time: the
 *   bar over the chat box and the sending live there.
 * - A reply (chatData/<id>/replyTo, the id of the message it answers; the
 *   hostbot's firebase-rules.json checks it exists) shows that message above
 *   it: who, and the start of what they said. Pressing it takes you to the
 *   message in the chat and lights it (js/mention-jump.js).
 * - Quotes follow an edit of the message they answer (js/chat-edit.js).
 * - A reply to your message lights up and sounds as an @mention does. The
 *   bot also files it in your @ inbox and pushes it ("<name> replied", the
 *   hostbot's lib/mentions.js).
 *
 * chat.js calls decorate() for each message and toYou() for mentions;
 * chat-commands.js sends through send(). Styles: looks.css (.chatQuote,
 * .replyAdd, #replyBar).
 */
firetable.chatReply = (function () {
  var SAFE = /^[A-Za-z0-9_-]{1,40}$/;
  var SNIP = 90;          // characters of the answered message shown
  var KEEP = 400;         // messages remembered (the chat shows at most 200)
  var seen = new Map();   // chatID -> {id, name, txt, hidden}, oldest first
  var R = { compose: null };

  /** An element of the page, or of the members' part while it's set aside for a visitor (users.js). */
  R.byId = function (id) {
    return document.getElementById(id) || (firetable.appShell && firetable.appShell.querySelector("#" + id)) || null;
  };

  /** Remember a message that came in (and forget the oldest past KEEP). */
  function remember(chatData) {
    if (!chatData || !SAFE.test(chatData.chatID || "")) return;
    seen.set(chatData.chatID, { id: chatData.id, name: chatData.name, txt: chatData.txt, hidden: !!chatData.hidden });
    if (seen.size > KEEP) seen.delete(seen.keys().next().value);
  }

  /** A message's sender and words: remembered, else read (null: gone, or hidden by a block). */
  R.info = function (chatID) {
    if (seen.has(chatID)) return Promise.resolve(seen.get(chatID));
    return ftapi.lookup.chatData(chatID).then(function (d) {
      return d && typeof d === "object" ? { id: d.id, name: d.name, txt: d.txt, hidden: false } : null;
    });
  };

  /** The name to show for a sender: their name now, else the one on the message. */
  R.nameOf = function (m) {
    var u = m && ftapi.users[m.id];
    return (u && u.username) || (m && m.name) || "someone";
  };

  /** The start of what they said, as plain text on one line. */
  R.snippet = function (m) {
    if (!m) return "a message no longer in the chat";
    if (m.hidden) return "[message removed]";
    // as the chat shows it (markdown, emoji names and markup gone), on one line
    var html = firetable.ui.formatChatText(String(m.txt || "")).replace(/<br\s*\/?>/gi, " ");
    var t = firetable.ui.strip(html).replace(/\s+/g, " ").trim();
    return t.length > SNIP ? t.slice(0, SNIP - 1) + "…" : t;
  };

  /** The quote above a reply: who and what it answers; pressing it goes there. */
  function quote(chatData, line) {
    var q = document.createElement("button");
    q.type = "button";
    q.className = "chatQuote";
    q.setAttribute("data-reply", chatData.replyTo);
    q.innerHTML = '<i class="material-symbols-outlined" aria-hidden="true">reply</i><b></b><span></span>';
    line.before(q);
    R.info(chatData.replyTo).then(function (m) {
      var who = m ? R.nameOf(m) : "", what = R.snippet(m);
      q.querySelector("b").textContent = who;
      q.querySelector("span").textContent = what;
      q.setAttribute("aria-label", "In reply to " + (who ? who + ": " : "") + what + ". Show that message");
      q.title = "Show the message it replies to";
      if (typeof twemoji !== "undefined") twemoji.parse(q);
    });
  }

  /**
   * A message just drawn (chat.js): its ↩, and if it's a reply, what it answers.
   * @param {Object} chatData - the message (chatID, replyTo, hidden…)
   * @param {Element} line - its .chatText
   */
  R.decorate = function (chatData, line) {
    if (!line || chatData.hidden) return;
    if (SAFE.test(String(chatData.replyTo || ""))) quote(chatData, line);
    if (ftapi.uid) line.insertAdjacentHTML("beforeend", '<button type="button" class="replyAdd material-symbols-outlined" title="Reply" aria-label="Reply">reply</button>');
  };

  /** Does this message answer one of yours? (The chat lights it as an @mention.) */
  R.toYou = function (chatData) {
    var m = chatData.replyTo && seen.get(String(chatData.replyTo));
    return !!(m && ftapi.uid && m.id === ftapi.uid && chatData.id !== ftapi.uid);
  };

  /** Start a reply to a message (the composer loads the first time). */
  R.start = function (chatID) {
    if (!SAFE.test(chatID || "") || !ftapi.uid) return;
    ftLazy.own("reply-js", "js/chat-reply-compose.js").then(function () {
      R.compose.start(chatID);
    }, function () {
      firetable.ui.toast("Couldn't start a reply. Check your connection and try again.", "error");
    });
  };

  /**
   * Send what's in the chat box: as a reply while one is started, otherwise
   * as an ordinary message.
   * @param {string} txt
   */
  R.send = function (txt) {
    if (R.compose && R.compose.pending) return R.compose.send(txt);
    return ftapi.actions.sendChat(txt);
  };

  /** A message was edited (js/chat-edit.js): remembered as it is now, and quotes of it follow. */
  R.edited = function (chatData) {
    var m = seen.get(chatData.chatID);
    if (m) m.txt = chatData.txt;
    var what = R.snippet({ txt: chatData.txt });
    document.querySelectorAll(".chatQuote[data-reply]").forEach(function (q) {
      if (q.getAttribute("data-reply") !== chatData.chatID) return;
      q.querySelector("span").textContent = what;
      q.setAttribute("aria-label", "In reply to " + q.querySelector("b").textContent + ": " + what + ". Show that message");
      if (typeof twemoji !== "undefined") twemoji.parse(q);
    });
  };

  /** Go to the message a reply answers, if the chat still has it. */
  function jump(id) {
    if (document.getElementById("chattxt" + id)) return firetable.mentionJump.show(id);
    firetable.ui.toast("That message is older than the chat goes back.");
  }

  /** A mod removed a message: a reply loses its quote, and quotes of it say so. */
  function removed(data) {
    var id = data && data.chatID;
    if (!SAFE.test(id || "")) return;
    var m = seen.get(id), line = document.getElementById("chattxt" + id);
    if (m) m.hidden = true;
    if (R.compose && R.compose.pending === id) R.compose.cancel();
    var prev = line && line.previousElementSibling;
    if (prev && prev.classList.contains("chatQuote")) prev.remove();
    document.querySelectorAll('.chatQuote[data-reply="' + id + '"] span').forEach(function (s) { s.textContent = "[message removed]"; });
  }

  ftapi.events.on("newChat", remember);
  ftapi.events.on("chatRemoved", removed);
  var chats = R.byId("chats");
  if (chats) {
    chats.addEventListener("click", function (e) {
      var add = e.target.closest(".replyAdd");
      var line = add && add.closest(".chatText");
      if (line) return R.start(line.id.replace(/^chattxt/, ""));
      var q = e.target.closest(".chatQuote");
      if (q) jump(q.getAttribute("data-reply"));
    });
  }

  return R;
})();
