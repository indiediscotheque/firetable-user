/**
 * chat.js — the chat: messages as they arrive, the chat box, and typing.
 *
 * Handles:
 * - Rendering incoming chat messages (newChat event), grouped by sender
 * - Inline images (when the setting is on), links, emoji shortnames
 * - The mod's delete button on messages, and removed messages
 * - Editing your own messages: js/chat-edit.js
 * - The chat box: Enter sends (js/chat-commands.js: messages and slash
 *   commands), @ starts a mention (js/at-picker.js), :emoji suggestions
 * - "is typing" under the chat, private notices from the bot as toasts
 *
 * Elsewhere: 🔥 / 🌧 (js/fire-reactions.js), emoji reactions on messages
 * (js/chat-reactions.js), GRAB on printed cards (js/card-grabs.js), the
 * @mentions inbox (js/mentions-inbox.js).
 */

firetable.actions = firetable.actions || {};

/** The bot's DANCE buttons in chat (js/chat-lines.js): pressed while the room dances. */
firetable.actions.syncDanceCtaButtons = function () {
  var deckEl = document.getElementById('deck');
  var danceOn = document.body.classList.contains('dance-mode') || !!(deckEl && deckEl.classList.contains('dance'));
  document.querySelectorAll('.chat-dance-btn').forEach(function (b) {
    b.classList.toggle('is-pressed', danceOn);
    b.setAttribute('aria-pressed', danceOn ? 'true' : 'false');
    b.disabled = danceOn;
  });
};

// (🔥 / 🌧 on the song: js/fire-reactions.js)

/**
 * Display a local-only response in chat (not sent to server).
 * Used for command feedback like block/unblock confirmations.
 * @param {string} txt - Message text
 */
firetable.actions.localChatResponse = function (txt) {
  if (txt.length) {
    firetable.chatView.booted();
    var chats = document.getElementById("chats");
    if (chats) {
      var line = document.createElement("div");
      line.className = "newChat";
      line.innerHTML = '<div class="lcrsp"></div>';
      line.firstChild.textContent = txt;
      chats.appendChild(line);
    }
    firetable.utilities.scrollToBottom();
  }
};

// ─── Typing indicator (#33) ──────────────────────────────────────────────────
// typing/<uid> = {name, at}: written when you start typing, then only its
// time (at) refreshed, at most every 5 s (every write goes to everyone in the
// room, and the database bills what it sends); removed when you send, clear
// the box, leave it, go quiet for 5 s or disconnect. Entries older than 11 s
// (a refresh's 5 s, plus 5 s quiet, plus a second) are ignored, so a crashed
// tab can't leave someone "typing" forever.
var TYPING_REFRESH_MS = 5000;
var TYPING_STALE_MS = 11000;

firetable.typing = { others: {}, active: false, last: 0, idle: null };

/** Tell the room you're typing (or that you stopped). */
firetable.actions.setTyping = function (on) {
  var t = firetable.typing;
  if (!ftapi.uid) return;
  var ref = ftapi.db().ref('typing/' + ftapi.uid);
  clearTimeout(t.idle);
  if (!on || !firetable.shareTyping || firetable.chatEdit.pending()) { // (an edit isn't typing)
    if (t.active) {
      t.active = false;
      ref.remove().catch(function () { /* rules not deployed yet */ });
    }
    return;
  }
  var now = Date.now();
  if (!t.active) {
    t.active = true;
    t.last = now;
    ref.onDisconnect().remove();
    ref.set({ name: ftapi.uname, at: firebase.database.ServerValue.TIMESTAMP })
      .catch(function () { t.active = false; });
  } else if (now - t.last > TYPING_REFRESH_MS) {
    // still typing: just the time (the name is there already)
    t.last = now;
    ref.child('at').set(firebase.database.ServerValue.TIMESTAMP)
      .catch(function () { t.active = false; }); // gone (a reconnect): the next keystroke writes it whole
  }
  t.idle = setTimeout(function () { firetable.actions.setTyping(false); }, 5000);
};

/** "alice is typing…" under the chat, from typing/ (fresh entries only). */
firetable.ui.renderTyping = function () {
  var names = [];
  var others = firetable.typing.others || {};
  for (var uid in others) {
    if (!others.hasOwnProperty(uid) || uid === ftapi.uid) continue;
    if (ftapi.blockedUsers && ftapi.blockedUsers[uid]) continue;
    var e = others[uid];
    if (!e || !e.name || ftapi.now() - Number(e.at || 0) > TYPING_STALE_MS) continue;
    names.push(String(e.name));
  }
  var el = document.getElementById('typingIndicator');
  if (!el) return;
  var text = !names.length ? '' : names.length === 1 ? names[0] + ' is typing'
    : names.length === 2 ? names[0] + ' and ' + names[1] + ' are typing'
    : names.length + ' people are typing';
  // the same as shown (the 2-second sweep): leave it, so the dots keep their beat
  if (text === firetable.typing.shown && el.classList.contains('show') === !!text) return;
  firetable.typing.shown = text;
  el.classList.toggle('show', !!text);
  if (!text) { el.replaceChildren(); return; }
  el.innerHTML = '<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="typing-text"></span>';
  el.lastChild.textContent = text;
};

// (Emoji reactions on messages: js/chat-reactions.js. The @mentions inbox:
// js/mentions-inbox.js.)

// ─── Private notices from the bot (#231) ─────────────────────────────────────
// What the bot has to tell just you (you got a card, a mod put you on the bus,
// your track can't play, "are you there?") arrives under notices/<your uid>
// instead of an @ping in chat. Each shows as a toast, one after another, and
// is removed once shown. Your phone gets the same as a push when you're away.

firetable.notices = { ref: null, fn: null, queue: [], showing: false,
  QUIET: { track: true, swap: true } }; // notice kinds that play no sound

firetable.ui.showNextNotice = function () {
  var n = firetable.notices;
  if (n.showing || !n.queue.length) return;
  var v = n.queue.shift();
  n.showing = true;
  // the toast shows plain text: emoji as characters, not the chat's <span> markup
  var txt = firetable.utilities.emojiShortnamesToText
    ? firetable.utilities.emojiShortnamesToText(String(v.txt || "")) : String(v.txt || "");
  var opts = {
    duration: Math.min(12000, 4000 + txt.length * 40),
    onHide: function () { n.showing = false; firetable.ui.showNextNotice(); }
  };
  if (v.card && v.kind !== "grab-missed") {
    opts.action = { label: "See it", fn: function () { firetable.nav.setView("cards"); } };
  } else if (v.kind === "swap") {
    // the bot found YouTube Music copies of broken tracks (#swap)
    opts.action = { label: "Show me", fn: function () {
      if (firetable.nav.view !== "playlists") firetable.nav.setView("playlists");
      var f = document.getElementById("queueFilterBrokenOnly");
      if (f && !f.checked) {
        f.checked = true;
        f.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } };
  }
  firetable.ui.toast(txt, "notice", opts);
  // playlist upkeep (a broken/unplayable track, swaps found) shows without a sound
  if (!firetable.notices.QUIET[v.kind]) firetable.utilities.playSound && firetable.utilities.playSound("sound");
};

firetable.actions.watchNotices = function () {
  firetable.actions.unwatchNotices();
  if (!ftapi.uid) return;
  var ref = ftapi.db().ref("notices/" + ftapi.uid).orderByChild("time").limitToLast(20);
  firetable.notices.ref = ref;
  firetable.notices.fn = ref.on("child_added", function (snap) {
    var v = snap.val();
    snap.ref.remove().catch(function () {});
    if (!v || !v.txt) return;
    var now = Date.now() + (ftapi.serverTimeOffset || 0);
    if (v.expires && v.expires < now) return; // "are you there?" after you came back
    if (v.time && now - v.time > 6 * 60 * 60 * 1000) return; // stale
    if (v.kind === "grab-missed" && v.card) firetable.actions.settleGrab(v.card, "gone");
    firetable.notices.queue.push(v);
    firetable.ui.showNextNotice();
  }, function () { /* rules not deployed yet: the bot pings in chat instead */ });
};

firetable.actions.unwatchNotices = function () {
  var n = firetable.notices;
  if (n.ref && n.fn) n.ref.off("child_added", n.fn);
  n.ref = n.fn = null;
  n.queue = [];
};

// (GRAB on printed cards: js/card-grabs.js)

/**
 * Add "@name " to the chat box and put the cursor after it. On phones the
 * chat can be on another tab (People, Playlists): switch to it, then focus
 * once it has faded in, since a hidden box can't take focus.
 * @param {string} name - Username to mention
 */
firetable.ui.mentionInChat = function (name) {
  var el = document.getElementById("newchat");
  if (!name || !el || el.disabled) return;
  var v = el.value;
  el.value = (v && !/\s$/.test(v) ? v + " " : v) + "@" + name + " ";
  el.dispatchEvent(new Event("input", { bubbles: true }));
  var focus = function () {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  };
  var chat = document.getElementById("actualChat");
  if (chat && (chat.offsetWidth || chat.offsetHeight || chat.getClientRects().length)) return focus();
  firetable.nav.setMobileTab("mmchat");
  setTimeout(focus, firetable.nav._fadeMs * 2 + 50);
};

// ─── Text Processing Helpers ─────────────────────────────────────────────────

firetable.ui = firetable.ui || {};
firetable.ui.ROOM_SONG = /^https:\/\/www\.last\.fm\/user\/tt_discotheque\/library\/music\/[^/?#]+\/_\/[^/?#]+$/i;

/**
 * Convert URLs in plain text to clickable <a> links. All other text is
 * HTML-escaped, so the result is safe to insert as HTML.
 * @param {string} text - Raw plain text
 * @param {boolean} [themeBox=false] - unused, kept for API compat
 * @returns {string} Escaped HTML with URLs wrapped in anchor tags
 */
firetable.ui.textToLinks = function (text, themeBox) {
  // Without linkify, still escape: callers insert the result as HTML.
  if (typeof linkifyStr !== 'function') return firetable.utilities.htmlEscape(text);
  return linkifyStr(text, {
    target: '_blank',
    rel: 'noopener noreferrer',
    className: 'userLink', // "Open this link?" (js/link-guard.js) knows them by it
    // The words "Last.fm" name the service: no link to its front page
    validate: { url: function (value) { return !/^last\.fm$/i.test(value); } },
    // A song's page in the room's Last.fm profile (the countdown's lines, from the bot)
    format: { url: function (value) { return firetable.ui.ROOM_SONG.test(value) ? 'our plays on Last.fm' : value; } },
    attributes: { tabindex: '-1' }
  });
};

/**
 * Strip HTML from a string using DOMParser.
 * @param {string} html - Raw HTML string
 * @returns {string} Plain text content
 */
firetable.ui.strip = function (html) {
  var doc = firetable.parser.parseFromString(html, 'text/html');
  return doc.body.textContent || "";
};

/**
 * Process raw chat text into safe HTML:
 * strip HTML → set aside code spans → escape + linkify → set aside links →
 * inline markdown → emoji → put links (or inline images) back → newlines → code.
 * Markdown runs after escaping so its tags aren't escaped away, and links are
 * set aside so markdown or emoji never touch a URL.
 * @param {string} rawTxt - Unprocessed chat text
 * @returns {string} Formatted HTML string safe for insertion
 */
firetable.ui.formatChatText = function (rawTxt) {
  // \x01 and \x02 are reserved as placeholder markers below
  var txt = firetable.ui.strip(rawTxt).replace(/[\x01\x02]/g, '');

  // Inline code spans: content is escaped and immune to markdown, links, emoji.
  // strip() decodes entities (e.g. "&lt;" -> "<"), so escaping here matters.
  var codeSpans = [];
  txt = txt.replace(/`([^`\n]+)`/g, function (_, inner) {
    codeSpans.push('<code>' + firetable.utilities.htmlEscape(inner) + '</code>');
    // Spaces keep linkify from treating the marker as part of a URL
    return ' \x01' + (codeSpans.length - 1) + '\x01 ';
  });

  // Escape everything and wrap URLs in <a> tags
  txt = firetable.ui.textToLinks(txt);

  // Set links aside so markdown and emoji can't change them
  var links = [];
  txt = txt.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, function (anchor) {
    links.push(anchor);
    return '\x02' + (links.length - 1) + '\x02';
  });

  // Inline markdown on escaped text — bold before italic so ** is consumed first
  txt = txt.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  txt = txt.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  txt = txt.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');

  txt = firetable.utilities.emojiShortnamestoUnicode(txt);

  // Restore links, upgrading image links when "Show images" is on (js/chat-images.js)
  txt = txt.replace(/\x02(\d+)\x02/g, function (_, i) {
    return firetable.chatImages.upgrade(links[parseInt(i, 10)]);
  });

  // Newlines → <br> (for bot/system messages)
  txt = txt.replace(/\n/g, '<br>');

  // Restore code spans (dropping the spaces added around the markers)
  txt = txt.replace(/ ?\x01(\d+)\x01 ?/g, function (_, i) {
    return codeSpans[parseInt(i, 10)];
  });

  return txt;
};

// ─── Messages as they arrive ─────────────────────────────────────────────────
// Elements are built and found by id, never by pasting message keys into
// markup or selectors (where "," or "*" would match other elements).

firetable.chatView = (function () {
  var V = { template: null, MAX: 200 };
  var byId = function (id) { return document.getElementById(id); };

  /** A message longer than 7 lines folds behind "show more". */
  V.collapse = function (el) {
    if (!el || (el.innerHTML.match(/<br>/gi) || []).length < 7) return;
    el.classList.add('is-collapsed');
    var btn = document.createElement('button');
    btn.className = 'chat-expand-btn';
    btn.type = 'button';
    btn.textContent = 'show more';
    el.after(btn);
    btn.addEventListener('click', function () {
      var collapsed = el.classList.contains('is-collapsed');
      el.classList.toggle('is-collapsed', !collapsed);
      btn.textContent = collapsed ? 'show less' : 'show more';
    });
  };

  /** Who sent it: their name, and their role (as the people list has them). */
  V.sender = function (chatData) {
    var u = ftapi.users[chatData.id];
    if (u) return { name: u.username || chatData.id, title: firetable.people.roleOf(u) };
    return { name: chatData.name || chatData.id, title: "" };
  };

  /**
   * Does it @mention you (or reply to you)? "@name" must be the whole name
   * (@bob isn't @bobby); any case. Only mods, supermods and the bot can ping
   * the whole room with @everyone. A recent one sounds (and notifies, if asked).
   */
  V.mentionsYou = function (chatData, senderName) {
    var you = (ftapi.users[ftapi.uid] && ftapi.users[ftapi.uid].username) || ftapi.uid;
    var nameRe = new RegExp("@" + String(you).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![A-Za-z0-9_])", "i");
    var sender = ftapi.users[chatData.id] || {};
    var canPingAll = !!(sender.mod || sender.supermod || sender.hostbot);
    var hit = nameRe.test(chatData.txt || "") || (canPingAll && /@everyone(?![A-Za-z0-9_])/i.test(chatData.txt || "")) ||
      firetable.chatReply.toYou(chatData); // a reply to your message (js/chat-reply.js)
    // older messages from history are marked, but only recent ones alert
    if (hit && ftapi.now() - chatData.time < 10 * 1000) {
      firetable.utilities.playSound("sound");
      if (firetable.desktopNotifyMentions) firetable.utilities.desktopNotify(chatData, senderName);
    }
    return hit;
  };

  /** Can you (a mod) delete it? Not another mod's, and not one already removed. */
  V.canDelete = function (chatData) {
    var me = ftapi.users[ftapi.uid], them = ftapi.users[chatData.id];
    if (!me || (!me.mod && !me.supermod)) return false;
    if (them && (them.mod || them.supermod)) return false;
    return !chatData.hidden;
  };

  /** The mod's × on a message. */
  V.deleteButton = function (chatData) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'modDelete';
    btn.setAttribute('aria-label', 'Delete message');
    btn.textContent = '×';
    btn.addEventListener('click', function () { ftapi.actions.deleteChat(chatData.feedID, chatData); });
    return btn;
  };

  /** Where a message's reaction chips go (js/chat-reactions.js). */
  V.reactionsBar = function (chatID) {
    var bar = document.createElement('div');
    bar.className = 'chatReactions';
    bar.id = 'reactions' + chatID;
    return bar;
  };

  /** Another line under the sender's last message. */
  V.addToGroup = function (chatData, html) {
    var block = byId("chat" + firetable.lastChatId);
    var content = block && block.querySelector(".chatContent");
    var line = document.createElement('div');
    line.className = 'chatText';
    line.id = "chattxt" + chatData.chatID;
    line.innerHTML = html;
    if (!content) return;
    content.appendChild(line);
    if (ftapi.users[chatData.id] && ftapi.users[chatData.id].hostbot) block.classList.add('ch-bot'); // (1.13)
    var time = byId("chatTime" + firetable.lastChatId);
    if (time) {
      time.textContent = firetable.utilities.format_time(chatData.time);
      time.setAttribute('data-time', chatData.time);
    }
    line.after(V.reactionsBar(chatData.chatID));
    if (V.canDelete(chatData)) {
      line.classList.add("deleteMe");
      line.appendChild(V.deleteButton(chatData));
    }
    twemoji.parse(line);
    V.collapse(line);
    firetable.chatLines.mark(line, chatData); // a fire, a command, the bot's DANCE button
  };

  /** A new block: the sender's face, name (click to @ them), role, time, and the message. */
  V.newBlock = function (chatData, html, who, mention) {
    var block = V.template.cloneNode(true);
    block.id = "chat" + chatData.chatID;
    var avatar = block.querySelector('.ft-avatar');
    avatar.setAttribute('data-avatar-uid', chatData.id);
    avatar.style.backgroundImage = "url(" + firetable.utilities.avatarURL(chatData.id, who.name) + ")";
    // the sender's role: a picture named for it, as in the people list (none: nothing to read, aria-hidden)
    var ut = block.querySelector('.utitle');
    if (who.title) { ut.textContent = who.title.icon; ut.removeAttribute('aria-hidden'); ut.setAttribute('role', 'img'); ut.setAttribute('aria-label', who.title.name); ut.title = who.title.name; }
    var time = block.querySelector('.chatTime');
    time.id = "chatTime" + chatData.chatID;
    time.setAttribute('data-time', chatData.time);
    time.textContent = firetable.utilities.format_time(chatData.time);
    if (mention) block.classList.add('badoop');
    // the room's bot: its lines are quieter, so people's talk stands out (1.13)
    if (ftapi.users[chatData.id] && ftapi.users[chatData.id].hostbot) block.classList.add('ch-bot');
    var text = block.querySelector(".chatText");
    text.innerHTML = html;
    text.id = "chattxt" + chatData.chatID;
    text.after(V.reactionsBar(chatData.chatID));
    var name = block.querySelector(".chatName");
    name.textContent = who.name;
    name.setAttribute('role', 'button');
    name.setAttribute('tabindex', '0');
    name.setAttribute('aria-label', "Mention " + who.name);
    // Click-to-@ on avatar and name
    firetable.utilities.chatAt(avatar);
    firetable.utilities.chatAt(name);
    twemoji.parse(text);
    byId("chats").appendChild(block);
    V.booted();
    V.collapse(text);
    firetable.chatLines.mark(text, chatData);
    if (V.canDelete(chatData)) {
      text.classList.add("deleteMe");
      text.appendChild(V.deleteButton(chatData));
    }
    firetable.lastChatPerson = chatData.id;
    firetable.lastChatId = chatData.chatID;
  };

  /** The first message (or an empty room): the loading placeholders go. */
  V.booted = function () {
    if (firetable._chatBooted) return;
    firetable._chatBooted = true;
    document.querySelectorAll('#chats .ft-skeleton').forEach(function (el) { el.remove(); });
  };

  /** A shared card, its GRAB button, and the ☺+ for reactions. */
  V.extras = function (chatData, grabAsk) {
    var text = byId("chattxt" + chatData.chatID);
    if (!text) return;
    if (chatData.card) {
      text.insertAdjacentHTML('beforeend', '<canvas width="225" height="300" class="chatCard" role="button" tabindex="0" aria-label="View card larger" title="View larger"></canvas>');
      text.lastChild.id = "cardMaker" + chatData.chatID;
      firetable.actions.showCard(chatData.card, chatData.chatID);
    }
    // GRAB on a newly printed card (the database rules let only the bot add
    // grab; history can arrive before the people list, so this doesn't wait
    // to check who sent it)
    if (chatData.grab && !chatData.hidden) firetable.ui.addGrabButton(text, String(chatData.grab));
    else if (grabAsk) firetable.ui.addGrabButton(text, "");
    else if (chatData.card && firetable.cardGrab.GRABBED_RE.test(chatData.txt || "")) firetable.actions.claimGrab(String(chatData.card));
    // Reactions (not on removed messages)
    if (!chatData.hidden && ftapi.uid) {
      text.setAttribute('data-chat', chatData.chatID);
      text.insertAdjacentHTML('beforeend', '<button type="button" class="reactAdd material-symbols-outlined" title="Add reaction" aria-label="Add reaction" aria-haspopup="menu">add_reaction</button>');
      firetable.actions.watchReactions(chatData.chatID);
    }
    firetable.chatReply.decorate(chatData, text); // its ↩, and what it answers (js/chat-reply.js)
    firetable.chatEdit.decorate(chatData, text); // ✎ on yours, "(edited)" (js/chat-edit.js)
  };

  /**
   * The oldest messages go past 200, with their listeners: canvases (card
   * shares), avatars and twemoji all hold memory that's never freed otherwise.
   */
  V.prune = function () {
    var all = byId('chats').children;
    if (all.length <= V.MAX) return;
    Array.prototype.slice.call(all, 0, all.length - V.MAX).forEach(function (gone) {
      gone.querySelectorAll('.chatText[data-chat]').forEach(function (t) { firetable.actions.unwatchReactions(t.getAttribute('data-chat')); });
      gone.querySelectorAll('.chat-grab-btn').forEach(function (b) { firetable.actions.unwatchGrab(b.getAttribute('data-card')); });
      gone.remove();
    });
    // the next message starts a fresh block
    firetable.lastChatPerson = false;
    firetable.lastChatId = false;
  };

  /** A message arrives (newChat): shown, grouped with the sender's last unless it mentions you. */
  V.render = function (chatData) {
    if (chatData.botCmd) return;
    // The message's key becomes element ids (ftapi only passes on safe ones)
    if (!ftapi.utilities.isSafeKey(chatData.chatID)) return;
    if (firetable.actions.processFireReactionMessage(chatData)) return;
    var atBottom = firetable.utilities.isChatPrettyMuchAtBottom();
    var who = V.sender(chatData);
    var mention = V.mentionsYou(chatData, who.name);
    // A heading when the day changes (js/chat-lines.js), then the message's text
    firetable.chatLines.day(chatData.time);
    var ask = firetable.cardGrab.ASK_RE;
    var grabAsk = !chatData.grab && !chatData.hidden && ask.test(chatData.txt || "");
    var html = chatData.hidden ? "[message removed]" : firetable.ui.formatChatText(grabAsk ? chatData.txt.replace(ask, "") : chatData.txt);
    if (chatData.id === firetable.lastChatPerson && !mention) V.addToGroup(chatData, html);
    else V.newBlock(chatData, html, who, mention);
    V.extras(chatData, grabAsk);
    // Follow it if you were at the bottom or sent it
    firetable.utilities.chatAdded(atBottom || ftapi.uid === chatData.id);
    V.prune();
  };

  /** A mod removed a message (chatRemoved). */
  V.removed = function (data) {
    if (!ftapi.utilities.isSafeKey(data.chatID)) return;
    var text = byId("chattxt" + data.chatID);
    if (text) {
      text.querySelectorAll('.chat-grab-btn').forEach(function (b) { firetable.actions.unwatchGrab(b.getAttribute('data-card'), true); });
      text.textContent = "[message removed]";
    }
    firetable.actions.unwatchReactions(data.chatID);
    var bar = byId("reactions" + data.chatID);
    if (bar) bar.remove();
    var me = ftapi.users[ftapi.uid];
    if (text && me && (me.mod || me.supermod)) text.classList.remove("deleteMe");
  };

  return V;
})();

// ─── The chat box ────────────────────────────────────────────────────────────

/** Auto-grow the box (for browsers without field-sizing: content), up to 8rem. */
firetable.ui.growChatInput = function () {
  var el = document.getElementById('newchat');
  if (!el) return;
  el.style.height = 'auto';
  var maxH = 128; // matches max-height: 8rem
  el.style.height = Math.min(el.scrollHeight, maxH) + 'px';
  el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
};

/**
 * The box's keys: Enter sends (js/chat-commands.js), Shift+Enter a new line,
 * @ starts a mention and letters after it narrow the names (js/at-picker.js).
 */
firetable.ui.chatBoxKey = function (e) {
  var box = this;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    var txt = box.value;
    if (txt === "") return;
    if (firetable.chatCommands.send(txt) === false) return; // held back (js/chat-gate.js): the text stays
    box.value = "";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    firetable.actions.setTyping(false);
    firetable.emojis.close(true);
    firetable.utilities.exitAtLand();
  } else if (e.key === "Enter" && e.shiftKey) {
    // Shift+Enter: a new line (the box does it)
    return;
  } else if (e.key === "@") {
    if (firetable.atLand) {
      firetable.utilities.exitAtLand(); // double @@ cancels
    } else {
      firetable.utilities.initAtLand();
      var atPicker = document.getElementById('atPicker');
      if (atPicker) atPicker.classList.add('show');
      firetable.utilities.drawAtPicker();
    }
  } else if (firetable.atLand) {
    // Modifier keys alone (Shift, Control, Alt, CapsLock…) change nothing
    if (e.key.length > 1 && !e.key.match(/^[0-9a-zA-Z_]$/)) return;
    if (!e.key.match(/^[0-9a-zA-Z_]$/)) {
      firetable.utilities.exitAtLand(); // a space or punctuation ends the name
    } else {
      firetable.atString += e.key;
      firetable.utilities.updateAtLand();
    }
  }
};

// ─── Chat Event Binding ──────────────────────────────────────────────────────

/** The typing indicator: others' from typing/, yours from the box. */
firetable.ui.setupTyping = function (box) {
  // Others' typing is followed only where it can be seen: signed in (a
  // visitor has no chat) with the tab showing. Each burst of typing was sent
  // to every open page, hidden ones too, and the database bills every byte.
  var ref = ftapi.db().ref('typing'), on = false;
  var got = function (snap) {
    firetable.typing.others = snap.val() || {};
    firetable.ui.renderTyping();
  };
  var follow = function () {
    var want = !!ftapi.uid && !document.hidden;
    if (want === on) return;
    on = want;
    if (on) return ref.on('value', got, function () { /* rules not deployed yet: no indicator */ });
    ref.off('value', got);
    firetable.typing.others = {};
    firetable.ui.renderTyping();
  };
  document.addEventListener('visibilitychange', follow);
  ftapi.events.on('loggedIn', follow);
  ftapi.events.on('loggedOut', follow);
  setInterval(firetable.ui.renderTyping, 2000); // drop stale entries
  box.addEventListener('input', function () {
    var v = box.value;
    // bot commands and slash commands aren't chat
    firetable.actions.setTyping(!!v.trim() && !/^[!\/]/.test(v));
  });
  box.addEventListener('blur', function () { firetable.actions.setTyping(false); });
  ftapi.events.on('loggedOut', function () { firetable.typing.active = false; });
};

/** Signing in watches your mentions and notices; a notification's link lands where it points. */
firetable.ui.setupChatInbox = function () {
  firetable.inbox.init();
  ftapi.events.on('loggedIn', firetable.actions.watchNotices);
  ftapi.events.on('loggedOut', firetable.actions.unwatchNotices);
  // A tapped mention notification opens the app at #mentions/<id>: Live, at
  // that message in the chat once you're signed in and it has loaded (js/lazy.js).
  ftapi.events.on('chatHistoryLoaded', firetable.mentionJump.resume);
  ftapi.events.on('loggedIn', firetable.mentionJump.resume);
  // A card notice opens it at #cards: show the card case once signed in.
  var wantsCards = location.hash === '#cards';
  if (wantsCards) history.replaceState(null, '', location.pathname + location.search);
  ftapi.events.on('loggedIn', function () {
    if (!wantsCards) return;
    wantsCards = false;
    setTimeout(function () { firetable.nav.setView('cards'); }, 800);
  });
};

/** Clicks in the chat: hide an inline image, a shared card larger, the bot's DANCE, more chats below. */
firetable.ui.setupChatClicks = function () {
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    var hide = t.closest('.hideImage');
    if (hide) {
      e.stopPropagation();
      e.preventDefault();
      var text = hide.closest('.chatText');
      if (text) text.classList.toggle('hideImg');
      return;
    }
    var card = t.closest('#chats .chatCard');
    if (card) return firetable.actions.viewLargerCard(card.id.replace("cardMaker", ""));
    var dance = t.closest('.chat-dance-btn');
    if (dance && !dance.classList.contains('is-pressed')) {
      ftapi.actions.sendBotCommand('!dance');
      dance.classList.add('is-pressed');
      dance.setAttribute('aria-pressed', 'true');
      dance.disabled = true;
    }
  });
  document.querySelectorAll("#morechats .butt").forEach(function (b) {
    b.addEventListener("click", function () { firetable.utilities.scrollToBottom(); });
  });
};

/**
 * Set up all chat-related ftapi event listeners and keyboard handlers.
 * Called once from firetable.ui.init().
 */
firetable.ui.setupChatEvents = function () {
  var template = document.getElementById('chatKEY');
  if (template) firetable.chatView.template = template.parentNode.removeChild(template);
  ftapi.events.on("newChat", firetable.chatView.render);
  ftapi.events.on("chatRemoved", firetable.chatView.removed);
  var box = document.getElementById("newchat");
  firetable.ui.setupTyping(box);
  box.addEventListener('input', firetable.ui.growChatInput);
  box.addEventListener("keydown", firetable.ui.chatBoxKey);
  firetable.atPicker.init(); // the @ picker's keys, clicks and closing (js/at-picker.js)
  firetable.emojiSuggestBox.init(); // :emoji suggestions (js/emoji-suggest.js)
  firetable.chatReactions.init(); // the reaction picker and chips (js/chat-reactions.js)
  ftapi.events.on('chatHistoryLoaded', firetable.chatView.booted); // an empty room: the placeholders go
  firetable.ui.setupChatInbox();
  firetable.ui.setupChatClicks();
  firetable.fire.init(); // Fire on the stage (js/fire-reactions.js)
};
