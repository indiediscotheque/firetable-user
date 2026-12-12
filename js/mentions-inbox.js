/**
 * mentions-inbox.js — the @mentions inbox (#96).
 *
 * The bot files every @you under mentions/<your uid> (kept 30 days), so you
 * see them even if you were away. Unread ones light up the @ in the top bar
 * (and the installed app's icon). The @ opens the inbox (#inboxPopover, a
 * native popover); opening it reads them. Each mention: Show (at it in the
 * chat, js/mention-jump.js), Reply, or delete; Clear deletes them all.
 *
 * What it costs: the database bills every byte it sends, and this runs on
 * every page load. Until the inbox is opened, only the mentions newer than
 * the newest one this device has seen read are followed (none, most visits):
 * enough for the badge, since every older one was read when the inbox was
 * opened. Opening the inbox follows the latest 50, as before.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), helpers.js
 *   (avatarURL, format_date, format_time), chat.js (formatChatText,
 *   mentionInChat), ui.js (positionPopover)
 */

firetable.actions = firetable.actions || {};

firetable.inbox = { ref: null, fn: null, items: [], full: false };

/** Where this device keeps the time of the newest mention it has seen read. */
firetable.inbox.seenKey = function () { return "ft-inbox-seen:" + ftapi.uid; };

/** Follow these mentions (newest first in firetable.inbox.items). */
firetable.inbox.follow = function (ref) {
  var i = firetable.inbox;
  if (i.ref && i.fn) i.ref.off("value", i.fn);
  i.ref = ref;
  i.fn = ref.on("value", function (snap) {
    var items = [];
    snap.forEach(function (c) { var v = c.val(); if (v) { v.id = c.key; items.push(v); } });
    i.items = items.reverse(); // newest first
    firetable.ui.renderInbox();
  }, function () { /* rules not deployed yet */ });
};

/** For the badge: only the mentions since the newest one this device saw read (every older one is read). */
firetable.actions.watchInbox = function () {
  firetable.actions.unwatchInbox();
  if (!ftapi.uid) return;
  var seen = 0;
  try { seen = Number(localStorage.getItem(firetable.inbox.seenKey())) || 0; } catch (e) { /* storage blocked: all 50 */ }
  var ref = ftapi.db().ref("mentions/" + ftapi.uid).orderByChild("time");
  firetable.inbox.follow((seen ? ref.startAt(seen + 1) : ref).limitToLast(50));
};

/** The inbox opened: the latest 50, read or not. */
firetable.actions.openInbox = function () {
  if (!ftapi.uid || firetable.inbox.full) return;
  firetable.inbox.full = true;
  firetable.inbox.follow(ftapi.db().ref("mentions/" + ftapi.uid).orderByChild("time").limitToLast(50));
};

firetable.actions.unwatchInbox = function () {
  var i = firetable.inbox;
  if (i.ref && i.fn) i.ref.off("value", i.fn);
  i.ref = i.fn = null;
  i.items = [];
  i.full = false;
  firetable.ui.renderInbox();
};

/** Mark every mention in the inbox read (opening the inbox reads them). */
firetable.actions.markInboxRead = function () {
  if (!ftapi.uid) return;
  var updates = {}, newest = 0;
  firetable.inbox.items.forEach(function (m) {
    if (!m.read) updates[m.id + "/read"] = true;
    newest = Math.max(newest, Number(m.time) || 0);
  });
  if (Object.keys(updates).length) ftapi.db().ref("mentions/" + ftapi.uid).update(updates).catch(function () {});
  // the next visit follows only what's newer (all of these are read now)
  if (newest) try { localStorage.setItem(firetable.inbox.seenKey(), String(newest)); } catch (e) { /* storage blocked */ }
};

/** One mention: who, when, what they said, and Show / Reply / delete. */
firetable.inbox.row = function (m) {
  var row = document.createElement("div");
  row.className = "inboxItem";
  row.classList.toggle("unread", !m.read);
  row.setAttribute("data-id", m.id);
  row.innerHTML = '<span class="ft-avatar" data-avatar-size="40x40"></span>' +
    '<div class="inboxBody"><div class="inboxMeta"><b></b><span></span></div><div class="inboxText"></div></div>' +
    '<div class="inboxActions">' +
    '<button type="button" class="butt graybutt small inboxGo" title="Show it in the chat">Show</button>' +
    '<button type="button" class="butt graybutt small inboxReply">Reply</button>' +
    '<button type="button" class="row-icon material-symbols-outlined inboxDelete" title="Delete" aria-label="Delete">close</button>' +
    '</div>';
  var avatar = row.querySelector(".ft-avatar");
  avatar.setAttribute("data-avatar-uid", m.fromId);
  avatar.style.backgroundImage = "url(" + firetable.utilities.avatarURL(m.fromId, m.from, "40x40") + ")";
  row.querySelector(".inboxMeta b").textContent = m.from;
  row.querySelector(".inboxMeta span").textContent = (m.reply ? " replied to you" : "") + " · " + firetable.utilities.format_date(m.time) + " " + firetable.utilities.format_time(m.time);
  row.querySelector(".inboxText").innerHTML = firetable.ui.formatChatText(String(m.txt || "")); // escaped and linked there
  return row;
};

/** The @'s count (and the app icon's), and the inbox's list. */
firetable.ui.renderInbox = function () {
  var items = firetable.inbox.items || [];
  var unread = items.filter(function (m) { return !m.read; }).length;
  var badge = document.getElementById("inboxBadge"), trigger = document.getElementById("inboxTrigger");
  var list = document.getElementById("inboxList"), clear = document.getElementById("inboxClear");
  if (badge) {
    badge.hidden = !unread;
    badge.textContent = unread > 9 ? "9+" : unread;
  }
  if (trigger) trigger.setAttribute("aria-label", unread ? "Mentions, " + unread + " unread" : "Mentions");
  // the number on the installed app's icon (push notifications set it too)
  if (ftapi.uid && navigator.setAppBadge) {
    (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(function () {});
  }
  if (clear) clear.hidden = !items.length;
  if (!list) return;
  if (!items.length) {
    list.innerHTML = '<p class="inboxEmpty">When someone @mentions you, it shows up here.</p>';
    return;
  }
  list.replaceChildren.apply(list, items.map(firetable.inbox.row));
  if (typeof twemoji !== "undefined") twemoji.parse(list);
  // new mentions that arrive while you're reading the inbox are read too
  var pop = document.getElementById("inboxPopover");
  if (unread && pop && pop.matches(":popover-open")) firetable.actions.markInboxRead();
};

/** The inbox's popover, Reply, delete and Clear (from chat.js setupChatEvents). */
firetable.inbox.init = function () {
  var pop = document.getElementById("inboxPopover"), trigger = document.getElementById("inboxTrigger");
  ftapi.events.on("loggedIn", firetable.actions.watchInbox);
  ftapi.events.on("loggedOut", firetable.actions.unwatchInbox);
  if (!pop || !trigger) return;
  // The @ button opens and closes the inbox natively (popovertarget). A click
  // handler that reopened it fought the popover's own tap-outside close, so
  // tapping @ again could never shut it (it closed, then reopened at once).
  pop.addEventListener("beforetoggle", function (e) {
    if (e.newState !== "open") return;
    if (!ftapi.uid) { e.preventDefault(); return; }
    firetable.actions.openInbox(); // the latest 50 (until now, only the unread few)
    pop.style.visibility = "hidden"; // until it's placed under the @
  });
  pop.addEventListener("toggle", function (e) {
    var open = e.newState === "open";
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    firetable.ui.positionPopover(trigger, pop, document.getElementById("inboxArrow"), "bottom");
    firetable.actions.markInboxRead();
  });
  pop.addEventListener("click", function (e) {
    var row = e.target.closest(".inboxItem");
    if (!row) return;
    var id = row.getAttribute("data-id");
    if (e.target.closest(".inboxReply")) {
      var m = firetable.inbox.items.filter(function (x) { return x.id === id; })[0];
      pop.hidePopover();
      if (m) firetable.chatReply.start(id); // a reply to it (js/chat-reply.js)
    } else if (e.target.closest(".inboxDelete")) {
      ftapi.db().ref("mentions/" + ftapi.uid + "/" + id).remove().catch(function () {});
    }
  });
  var clear = document.getElementById("inboxClear");
  if (clear) clear.addEventListener("click", function () {
    ftapi.db().ref("mentions/" + ftapi.uid).remove().catch(function () {});
  });
};
