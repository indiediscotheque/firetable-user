/**
 * chat-commands.js — what Enter (or the send button) does with the chat box.
 *
 * A message goes to the room; 🔥 or 🌧 on its own is a reaction to the song
 * (js/fire-reactions.js). A slash command does something instead of being
 * sent: /mod and /unmod a name, /block and /unblock someone, /hot and /storm
 * (fire and rain), /shrug, /tableflip and /unflip (sent with their faces),
 * /turntable (or /tt) the Turntable theme, /email (or /outlook) the email
 * theme (the room drawn as a mail program, for listening at work), /light, /dark and /auto
 * the look (only here, never sent). An unknown command does nothing.
 *
 * Mods also have /mute name [5m|15m|1h|1d], /unmute name, /slow [seconds|off],
 * /lock, /unlock, /move name 2 and /maxlength 10|off (js/mod-kit.js, loaded
 * with the mod tools).
 *
 * A message the room's moderation holds back (muted, slow mode, a new
 * account, links from mods only: js/chat-gate.js) isn't sent: the reason
 * shows, and what was written stays in the box (send returns false).
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), fire-reactions.js,
 *   chat.js (localChatResponse), head.js (ftLook), chat-gate.js, lazy.js
 *   (loadModTools)
 */

firetable.chatCommands = {
  /** Each command, given what was typed after it (and its own name). */
  run: {
    mod: function (args) {
      var uid = firetable.actions.uidLookup(args);
      if (uid) ftapi.actions.modUser(uid);
    },
    unmod: function (args) {
      var uid = firetable.actions.uidLookup(args);
      if (uid) ftapi.actions.unmodUser(uid);
    },
    block: function (args) {
      if (args) ftapi.actions.blockUser(args, firetable.actions.localChatResponse);
    },
    unblock: function (args) {
      if (args) ftapi.actions.unblockUser(args, firetable.actions.localChatResponse);
    },
    hot: function () {
      firetable.actions.sendReaction(":fire:");
      firetable.fire.mark(true);
    },
    storm: function () {
      firetable.actions.sendReaction(":cloud_with_rain:");
      firetable.fire.mark(false);
    },
    shrug: function (args) { ftapi.actions.sendChat((args ? args + " " : "") + "¯\\_(ツ)_/¯"); },
    tableflip: function (args) { ftapi.actions.sendChat((args ? args + " " : "") + "(╯°□°）╯︵ ┻━┻"); },
    unflip: function (args) { ftapi.actions.sendChat((args ? args + " " : "") + "┬─┬ ノ( ゜-゜ノ)"); },
    turntable: function () { if (firetable.tt) firetable.tt.toggle(); },
    tt: function () { if (firetable.tt) firetable.tt.toggle(); },
    email: function () { if (firetable.ol) firetable.ol.toggle(); },
    outlook: function () { if (firetable.ol) firetable.ol.toggle(); },
    // light mode, the dark site, or the device's own setting (js/head.js): only here, never sent
    light: function (args, name) { firetable.chatCommands.look(name); },
    dark: function (args, name) { firetable.chatCommands.look(name); },
    auto: function (args, name) { firetable.chatCommands.look(name); }
  },

  /** /light, /dark or /auto: the look on this device, and a word on what changed. */
  look: function (name) {
    ftLook.set(name);
    firetable.actions.localChatResponse(name === "auto" ? "The site now follows this device: " + ftLook.current() + " for now."
      : (name === "light" ? "Light mode is on." : "Light mode is off.") + " Only you see it, on this device.");
  },

  /**
   * Send what was written: a slash command, a 🔥 / 🌧 reaction, or a message.
   * @param {string} txt - the chat box's text (not empty)
   * @returns {boolean|undefined} false: not sent (held back), keep the text
   */
  send: function (txt) {
    if (firetable.chatEdit.pending()) return firetable.chatEdit.send(txt); // saving an edit (js/chat-edit.js)
    var why = txt.charAt(0) === "/" ? "" : firetable.chatGate.blocked(txt);
    if (why) {
      firetable.ui.toast(why, "notice");
      return false;
    }
    // Fire on the stage shows yours at once (the room's count follows)
    if (txt === ":fire:" || txt === "🔥") firetable.fire.mark(true);
    else if (txt === ":cloud_with_rain:" || txt === "🌧") firetable.fire.mark(false);
    var m = txt.match(/^\/(\w+)\s*(.*)/i);
    if (m) {
      var name = m[1].toLowerCase(), run = firetable.chatCommands.run;
      if (Object.prototype.hasOwnProperty.call(run, name)) run[name](m[2], name);
      return;
    }
    // Regular chat message (🔥 / 🌧 typed on their own are reactions)
    if (firetable.actions.isReactionText(txt)) firetable.actions.sendReaction(txt);
    else firetable.chatReply.send(txt); // a reply while one is started (js/chat-reply.js)
  }
};

// The mods' commands: done by js/mod-kit.js (loaded with the mod tools)
["mute", "unmute", "slow", "lock", "unlock", "move", "maxlength"].forEach(function (name) {
  firetable.chatCommands.run[name] = function (args) {
    if (!ftapi.isMod) return firetable.actions.localChatResponse("/" + name + " is for mods.");
    firetable.ui.loadModTools().then(function () { firetable.modKit.command(name, args); }, function () {
      firetable.ui.toast("Couldn't load the mod tools. Check your connection and try again.", "error");
    });
  };
});
