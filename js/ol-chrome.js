/**
 * ol-chrome.js — the email theme's own pieces, as markup (js/olskin.js puts
 * them in the page and makes them work): the apps down the left, the ribbon's
 * tabs, the folders, the list's heading, the message's header and the ribbon's
 * extra buttons.
 *
 * What something is called here is the disguise: "Inbox" is Recent, "Drafts"
 * your playlists, "Notes" your cards. Each one's real name is its tooltip and
 * what a screen reader says, so nothing is a guess. The pieces that only fill
 * the picture (Calendar, Junk Email) aren't buttons and are hidden from
 * screen readers.
 *
 * Loaded by js/lazy.js with the theme, before js/olskin.js.
 */
firetable.olChrome = (function () {
  "use strict";

  var esc = function (s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); };

  /** One of the theme's icons (css/olskin-icons.css). */
  function icon(name, cls) {
    return '<i class="ol-i oi-' + name + (cls ? " " + cls : "") + '" aria-hidden="true"></i>';
  }

  /** A button of the theme's: what it's drawn as, and what it really does. */
  function button(o) {
    return '<button type="button" class="' + (o.cls || "ol-btn") + '"' + (o.id ? ' id="' + o.id + '"' : "") +
      ' data-ol="' + o.act + '" title="' + esc(o.real) + '" aria-label="' + esc(o.real) + '"' + (o.attrs || "") + ">" +
      (o.icon ? icon(o.icon) : "") + (o.text ? '<span class="ol-lbl" aria-hidden="true">' + esc(o.text) + "</span>" : "") + (o.more || "") + "</button>";
  }

  /** Something that only fills the picture. */
  function decor(cls, iconName, text) {
    return '<span class="' + cls + ' ol-decor" aria-hidden="true">' + (iconName ? icon(iconName) : "") + (text ? '<span class="ol-lbl">' + esc(text) + "</span>" : "") + "</span>";
  }

  // ─── The bar along the top ────────────────────────────────────────────────

  /** The app launcher: the way to Discover. */
  function waffle() {
    return button({ id: "ol-waffle", cls: "ol-top", act: "discover", icon: "waffle", real: "Discover (leaves the email view until you're back in Live)" });
  }

  /** Search: filters the folder you're in as you type; Enter finds tracks to add. */
  function search() {
    return '<form id="ol-search" role="search" autocomplete="off">' + icon("search") +
      '<input type="search" id="ol-q" placeholder="Search" enterkeyhint="search" spellcheck="false" ' +
      'aria-label="Filter this list; Enter finds tracks to add to your playlist" title="Filter this list. Enter finds tracks to add." /></form>';
  }

  /** The way out, drawn as the switch between the old program and the new. */
  function exit() {
    return '<button type="button" id="ol-exit" class="ol-flat" role="switch" aria-checked="true" data-ol="exit" ' +
      'title="Back to Indie Discotheque (the music keeps playing)" aria-label="Email view: on. Turn it off to go back to the room">' +
      '<span class="ol-lbl" aria-hidden="true">New Outlook</span><span class="ol-switch" aria-hidden="true"></span></button>';
  }

  // ─── The apps down the left ───────────────────────────────────────────────

  function rail() {
    return button({ cls: "ol-app", act: "list:inbox", icon: "app-mail", real: "Mail: the room", attrs: ' data-ol-app="mail"' }) +
      decor("ol-app", "app-cal") +
      button({ cls: "ol-app", act: "list:people", icon: "app-people", real: "People: who's here, the decks and the waitlist", attrs: ' data-ol-app="people"' }) +
      decor("ol-app", "app-todo") + decor("ol-app", "app-cloud") +
      button({ cls: "ol-app", act: "discover", icon: "app-more", real: "Discover (leaves the email view until you're back in Live)" });
  }

  // ─── The ribbon's tabs ────────────────────────────────────────────────────

  function tabs() {
    var tab = function (name, text, real) {
      return '<button type="button" role="tab" class="ol-tab" id="ol-tab-' + name + '" data-ol="tab:' + name + '" aria-selected="false" title="' + esc(real) + '">' + text + "</button>";
    };
    return button({ id: "ol-menu", cls: "ol-btn ol-icononly", act: "nav", icon: "menu", real: "Show or hide the folders", attrs: ' aria-expanded="true" aria-controls="ol-folders"' }) +
      '<div class="ol-tablist" role="tablist" aria-label="Ribbon">' +
      tab("home", "Home", "This song: add it, fire it, skip it, reply") +
      tab("view", "View", "Sound, the screen, density and full screen") + "</div>" +
      button({ cls: "ol-tab", act: "help", text: "Help", real: "Shortcuts and commands" });
  }

  /** The ribbon's own buttons, among the room's (the player bar's) in css/olskin.css's order. */
  function ribbon() {
    return '<span id="ol-ribbon" class="ol-ribbonOwn">' +
      button({ id: "ol-new", cls: "ol-btn ol-primary", act: "new", icon: "mail", text: "New mail", real: "Find tracks to add to your playlist" }) +
      button({ id: "ol-reply", act: "reply", icon: "reply", text: "Reply", real: "Reply to the DJ in chat" }) +
      button({ id: "ol-replyall", act: "replyall", icon: "reply-all", text: "Reply all", real: "Chat with the room" }) +
      button({ id: "ol-media", act: "media", icon: "immersive", text: "Immersive reader", real: "Show the video and the cover in the message", attrs: ' aria-pressed="false"' }) +
      button({ id: "ol-density", act: "density", icon: "density", text: "Density", real: "Density: compact, cozy or comfortable" }) +
      button({ id: "ol-dark", act: "dark", icon: "moon", text: "Dark mode", real: "Dark mode, in the email view only (the room keeps its own look)", attrs: ' aria-pressed="false"' }) +
      '<span class="ol-sep ol-sep1" aria-hidden="true"></span><span class="ol-sep ol-sep2" aria-hidden="true"></span><span class="ol-sep ol-sep3" aria-hidden="true"></span>' +
      "</span>";
  }

  // ─── The folders ──────────────────────────────────────────────────────────

  function folder(list, iconName, text, real, countId) {
    return button({ cls: "ol-folder", act: "list:" + list, icon: iconName, text: text, real: real, attrs: ' data-ol-list="' + list + '"',
      more: countId ? '<span class="ol-count" id="' + countId + '" aria-hidden="true"></span>' : "" });
  }
  function group(text) {
    return '<div class="ol-group" aria-hidden="true">' + icon("chev-down") + "<span>" + esc(text) + "</span></div>";
  }

  /** @param {string} room - the room's name: the mailbox, and the group everyone's in */
  function folders(room) {
    return group("Favorites") +
      folder("inbox", "inbox", "Inbox", "Recent: what the room has played", "ol-nInbox") +
      folder("drafts", "drafts", "Drafts", "Your playlists", "ol-nDrafts") +
      group(room) +
      folder("inbox", "inbox", "Inbox", "Recent: what the room has played") +
      folder("drafts", "drafts", "Drafts", "Your playlists") +
      decor("ol-folder", "sent", "Sent Items") + decor("ol-folder", "trash", "Deleted Items") +
      decor("ol-folder", "junk", "Junk Email") + decor("ol-folder", "archive", "Archive") +
      folder("notes", "note", "Notes", "Your cards") +
      button({ id: "ol-fChat", cls: "ol-folder", act: "chat", icon: "folder", text: "Conversation History", real: "The chat: the room's conversation, under the song" }) +
      group("Groups") +
      folder("people", "group", room, "People: who's here, the decks and the waitlist", "ol-nPeople");
  }

  // ─── The list's heading, and the message ──────────────────────────────────

  function listHead() {
    return '<h2 id="ol-listTitle"><span id="ol-listName" aria-hidden="true"></span><span class="sr-only" id="ol-listReal"></span></h2>' +
      decor("ol-star", "star") +
      // Inbox's first message: the song playing now (on a narrow screen it opens the message)
      '<button type="button" id="ol-now" class="ol-flat ol-idle" data-ol="read">' +
        '<span class="ol-persona" id="ol-nowFace" aria-hidden="true"></span><span id="ol-nowFrom"></span><span id="ol-nowWhen"></span>' +
        '<span id="ol-nowSubject"></span><span id="ol-nowArtist"></span></button>';
  }

  /** The song as a message: who it's from (the DJ), who else it went to (the decks), and what to do with it. */
  function message() {
    return '<div id="ol-subjectRow">' +
        button({ id: "ol-back", cls: "ol-btn ol-icononly", act: "back", icon: "back", real: "Back to the list" }) +
        '<h2 id="ol-subject"></h2><span id="ol-cat"></span></div>' +
      '<div id="ol-msg">' +
        '<span class="ol-persona" id="ol-fromFace" aria-hidden="true"></span>' +
        '<div class="ol-who"><span id="ol-from"></span><span id="ol-to"></span></div>' +
        '<div class="ol-msgActs">' +
          button({ id: "ol-like", cls: "ol-btn ol-icononly", act: "like", icon: "like", real: "Fire", attrs: ' aria-pressed="false"', more: '<span id="ol-likes" aria-hidden="true"></span>' }) +
          button({ cls: "ol-btn ol-icononly", act: "reply", icon: "reply", real: "Reply to the DJ in chat" }) +
          button({ cls: "ol-btn ol-icononly", act: "replyall", icon: "reply-all", real: "Chat with the room" }) +
          button({ cls: "ol-btn ol-icononly", act: "forward", icon: "forward", real: "Open the song" }) +
        "</div>" +
        '<span id="ol-when"></span>' +
      "</div>" +
      '<button type="button" id="ol-attach" class="ol-flat" data-ol="forward" title="Open the song">' + icon("doc") +
        '<span class="ol-attName" id="ol-attName"></span><span class="ol-attMeta" id="ol-attMeta"></span>' +
        '<span class="ol-attBar" aria-hidden="true"><i id="ol-attBar"></i></span></button>';
  }

  return { icon: icon, waffle: waffle, search: search, exit: exit, rail: rail, tabs: tabs, ribbon: ribbon, folders: folders, listHead: listHead, message: message };
})();
