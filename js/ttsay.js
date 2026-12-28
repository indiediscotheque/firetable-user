/**
 * ttsay.js — the Turntable theme's speech bubbles: what someone says in chat
 * shows over their head for a few seconds, on the floor and at the decks, as
 * Turntable had it. So the room talks with the chat behind another tab.
 *
 * It's the chat's own messages as they arrive (nothing more is read or
 * downloaded, and blocked people's never come): words and emoji, and a
 * picture or GIF when the chat shows them (js/chat-images.js). Not the
 * history that loads with the page, commands to the bot, or printed cards. A
 * message a mod removes goes from here too. Screen readers have the chat
 * itself: the bubbles are hidden from them.
 *
 * Not in the page's scripts: js/lazy.js loads it just before js/ttskin.js.
 */
firetable.ttSay = (function () {
  "use strict";

  var NEW = 10000;                          // older than this when it arrives: history
  var STAY = 3500, A_LETTER = 45, MOST = 8000; // how long one shows, by how long it takes to read
  var LONG = 160;                           // letters kept (the bubble shows three lines)

  /**
   * What a bubble holds: a picture, or the message's words.
   * @returns {{ text: string, img: HTMLImageElement|null }|null}
   */
  function content(txt) {
    var box = document.createElement("template");
    box.innerHTML = firetable.ui.formatChatText(txt); // escaped there, as the chat has it
    var img = box.content.querySelector("img.inlineImage");
    if (img) return { text: "", img: img };
    // a link as the place it goes: its whole address says nothing over a head
    box.content.querySelectorAll("a[href]").forEach(function (a) {
      var host = "";
      try { host = new URL(a.href).hostname.replace(/^www\./, ""); } catch (e) { /* not an address: no words for it */ }
      a.textContent = host;
    });
    box.content.querySelectorAll("br").forEach(function (br) { br.replaceWith(" "); });
    var text = box.content.textContent.replace(/\s+/g, " ").trim();
    if (text.length > LONG) text = Array.from(text).slice(0, LONG).join("") + "…";
    return text ? { text: text, img: null } : null;
  }

  function bubble(what, chatID) {
    var el = document.createElement("span");
    el.className = "tt-says";
    el.setAttribute("aria-hidden", "true");
    el.dataset.chat = chatID;
    if (what.img) {
      el.classList.add("tt-saysPic");
      var pic = document.createElement("img");
      pic.alt = "";
      pic.referrerPolicy = "no-referrer"; // as in the chat: other sites don't learn where it's shown
      pic.addEventListener("error", function () { el.remove(); });
      pic.src = what.img.src;
      el.appendChild(pic);
    } else {
      el.textContent = what.text;
      if (window.twemoji) window.twemoji.parse(el);
    }
    return el;
  }

  /** The figure of someone in the room, on the floor or at the decks. */
  function figureOf(uid) {
    return document.querySelector('#tt-room .tt-person[data-uid="' + CSS.escape(String(uid)) + '"]:not(.tt-leaving)');
  }

  function say(chat) {
    var txt = String((chat && chat.txt) || "");
    if (!txt || chat.hidden || chat.card || /^!/.test(txt) || !(ftapi.now() - chat.time < NEW)) return;
    var person = figureOf(chat.id), what = person && content(txt);
    if (!what) return;
    var before = person.querySelector(".tt-says");
    if (before) before.remove();
    var el = bubble(what, chat.chatID);
    person.appendChild(el);
    setTimeout(function () { el.remove(); }, what.img ? MOST : Math.min(MOST, STAY + what.text.length * A_LETTER));
  }

  /** @param {function(): boolean} isOn - is the theme showing? */
  function init(isOn) {
    ftapi.events.on("newChat", function (chat) { if (isOn() && !document.hidden) say(chat); });
    ftapi.events.on("chatRemoved", function (gone) {
      document.querySelectorAll("#tt-room .tt-says").forEach(function (el) { if (gone && el.dataset.chat === gone.chatID) el.remove(); });
    });
  }

  return { init: init };
})();
