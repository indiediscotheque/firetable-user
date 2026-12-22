/*
firetable.js
firetable API wrapper (ftapi). Its actions on playlists are js/ft-lists.js,
signing in and the account js/ft-account.js, mods' js/mod-actions.js.
*/

var ftapi = {
  started: false,
  loggedIn: false,
  banned: false,
  isMod: false,
  presenceDetectRef: null,
  presenceDetectEvent: null,
  blockEvent: null,
  blockRef: null,
  nameChangeAfterSignUp: null,
  pendingSignUpName: null, // set while a new email account's username is being saved
  chatEvent: null,
  chatChangedEvent: null,
  connectedRef: null,
  superCopBanUpdates: null,
  uname: null,
  uid: null,
  selectedListThing: "0",
  queueBind: null,
  queueRef: null,
  queue: null,
  users: {},
  blockedUsers: {},
  roomTagCache: {} // "<type><cid>" -> {name, at}: roomTags' answers
};

/*
PRESENCE
Idle DJs keep their seat for as long as the room is open in their browser.
The bot tells "closed the browser" (step down soon) from "the connection
dropped" (computer asleep, tab frozen: keep the seat) by two marks:
- offlineAt: when the connection dropped (set by the database itself)
- closed: set as the page closes, cleared when it's back online
*/
var quietly = function() {}; // these marks need the hostbot's current database rules
ftapi.markOnline = function() {
  if (!ftapi.uid || ftPopout) return; // a popped-out chat leaves presence to the room's own window
  var me = ftapi.db().ref("users/" + ftapi.uid);
  ftapi.presenceDetectRef = me.child("status");
  ftapi.presenceDetectEvent = ftapi.presenceDetectRef.onDisconnect().set(false);
  me.child("offlineAt").onDisconnect().set(firebase.database.ServerValue.TIMESTAMP).catch(quietly);
  ftapi.presenceDetectRef.set(true);
  me.child("closed").remove().catch(quietly);
  ftapi.keepAwake.update();
};
ftapi.markClosed = function() {
  if (!ftapi.uid || ftapi.banned || ftPopout) return;
  ftapi.db().ref("users/" + ftapi.uid + "/closed").set(firebase.database.ServerValue.TIMESTAMP).catch(quietly);
};
// The tab or browser is closing, or the page is being left (a reload clears
// it again a moment later)
window.addEventListener("pagehide", function() { ftapi.markClosed(); });

// While you're on deck or in line, the page holds a Web Lock: Chrome doesn't
// freeze a background tab that holds one, so the room keeps its connection
// (and you your seat) while you're idle in another tab.
ftapi.keepAwake = {
  table: null,
  waitlist: null,
  wanted: false,
  requested: false,
  release: null,
  has: function(list) {
    var people = list ? Object.values(list) : [];
    return people.some(function(p) { return p && p.id === ftapi.uid; });
  },
  update: function() {
    var self = ftapi.keepAwake;
    self.wanted = !!ftapi.uid && !ftPopout && (self.has(self.table) || self.has(self.waitlist));
    if (!self.wanted && self.release) {
      self.release();
      self.release = null;
    }
    if (!self.wanted || self.release || self.requested || !navigator.locks) return;
    self.requested = true;
    navigator.locks.request("firetable-on-deck", { mode: "shared" }, function() {
      self.requested = false;
      if (!self.wanted) return null; // stepped down while it was being granted
      return new Promise(function(resolve) { self.release = resolve; });
    }).catch(function() { self.requested = false; });
  }
};

/** The room's Realtime Database (the "firetable" Firebase app). */
ftapi.db = function() {
  return firebase.app("firetable").database();
};

/** Server clock minus this device's clock, in ms (kept current from .info/serverTimeOffset). */
ftapi.serverTimeOffset = 0;

/**
 * Current time on the server's clock, in ms. Use this (not Date.now()) when
 * comparing against server timestamps like song.started or chat time.
 * @returns {number}
 */
ftapi.now = function() {
  return Date.now() + ftapi.serverTimeOffset;
};

/**
 * A .catch handler for a save that failed: logs it and tells the person.
 * Firebase keeps writes made while offline and sends them once the room is
 * back, so this is for saves the database refused (the rules, a ban), not
 * for a dropped connection. The same message shows at most once every few
 * seconds, so a refused import doesn't stack up a toast per track.
 * @param {string} what - what wasn't saved, e.g. "the new order"
 * @param {string} [message] - what to say instead of "Couldn't save <what>…"
 * @returns {Function} (error) => undefined (the error is handled here)
 */
ftapi.saveFailed = function(what, message) {
  return function(err) {
    console.error("[firetable] couldn't save " + what + ":", err);
    var msg = message || "Couldn't save " + what + ". Try again in a moment.";
    var now = Date.now(), last = ftapi._saveFailedShown || {};
    if (last.msg === msg && now - last.at < 4000) return;
    ftapi._saveFailedShown = { msg: msg, at: now };
    if (window.firetable && firetable.ui && firetable.ui.toast) firetable.ui.toast(msg, "error");
  };
};

/**
 * Stop everything tied to the signed-in user (presence, ban check, blocks,
 * playlist, supermod ban list), so logging out and back in — even as someone
 * else — never leaves old listeners running or stacks duplicates. The chat
 * feed stays: it's the room's, and its history is kept on screen.
 */
ftapi.detachSession = function() {
  var pairs = [
    ["connectedRef", "connectedEvent"],
    ["banRef", "banEvent"],
    ["blockRef", "blockEvent"],
    ["queueRef", "queueBind"],
    ["superCopRef", "superCopBanUpdates"]
  ];
  pairs.forEach(function(p) {
    if (ftapi[p[0]] && ftapi[p[1]]) ftapi[p[0]].off("value", ftapi[p[1]]);
    ftapi[p[1]] = null;
  });
  if (ftapi.presenceDetectRef) {
    ftapi.presenceDetectRef.onDisconnect().cancel();
    ftapi.presenceDetectRef.parent.child("offlineAt").onDisconnect().cancel().catch(function() {});
    ftapi.presenceDetectRef = null;
  }
  ftapi.keepAwake.update();
  ftapi.isMod = false;
  ftapi.banned = false;
  ftapi.blockedUsers = {};
};

/*
RECENT AND FRESH
Each is about a hundred tracks, so they download the first time their tab
opens (or something else needs them), not on every page load. After that
they stay live.
*/
ftapi.historyLoaded = 0;
ftapi.feeds = {
  // the latest plays only; older ones load on request (ftapi.lookup.olderHistory)
  history: {
    query: function() { return ftapi.db().ref("songHistory").limitToLast(HISTORY_LIVE); },
    bind: function(query) {
      query.on('child_added', function(dataSnapshot) {
        var data = dataSnapshot.val();
        data.histID = dataSnapshot.key;
        if (!ftapi.oldestHistoryKey || dataSnapshot.key < ftapi.oldestHistoryKey) ftapi.oldestHistoryKey = dataSnapshot.key;
        ftapi.historyLoaded++;
        ftapi.events.emit("newHistory", data);
      });
      query.on('child_changed', function(dataSnapshot) {
        var data = dataSnapshot.val();
        data.histID = dataSnapshot.key;
        ftapi.events.emit("editedHistory", data);
      });
    }
  },
  fresh: {
    query: function() { return ftapi.db().ref("newMusic"); },
    bind: function(query) {
      query.on('child_added', function(dataSnapshot) {
        var data = dataSnapshot.val();
        data.histID = dataSnapshot.key;
        ftapi.events.emit("newProduce", data);
      });
    }
  }
};

/**
 * Start Recent ("history") or Fresh ("fresh"), once.
 * @param {string} name
 * @returns {Promise} resolves when its tracks have arrived
 */
ftapi.watchFeed = function(name) {
  var feed = ftapi.feeds[name];
  if (!feed) return Promise.resolve();
  if (feed.ready) return feed.ready;
  if (!ftapi.started) {
    // asked for before Firebase started: ftapi.init starts it
    feed.wanted = true;
    return new Promise(function(resolve) {
      (feed.waiting = feed.waiting || []).push(resolve);
    });
  }
  var query = feed.query();
  feed.bind(query);
  // the same query, so this is answered from what the listeners downloaded
  feed.ready = query.once('value').then(function() {}, function() {});
  (feed.waiting || []).forEach(function(resolve) { feed.ready.then(resolve); });
  feed.waiting = null;
  return feed.ready;
};

/** True once Recent or Fresh has been started. */
ftapi.feedStarted = function(name) {
  return !!(ftapi.feeds[name] && ftapi.feeds[name].ready);
};

ftapi.ready = function() {
  ftapi.events = new EventEmitter();
};

ftapi.init = function(firebaseConfig) {
  console.log("Powered by firetable. \n" +
    "For more information, head to firetable.org");
  ftapi.started = true;

  // init firebase app
  firebase.initializeApp(firebaseConfig, "firetable");
  ftapi.connection.start(firebaseConfig); // a robot's page, or one nobody has looked at yet, waits for a person (js/ft-connection.js)

  // Track how far this device's clock is from Firebase's, so song positions
  // and timers don't drift on devices whose clock is off.
  ftapi.db().ref(".info/serverTimeOffset").on("value", function(snap) {
    ftapi.serverTimeOffset = Number(snap.val()) || 0;
  });


  /*
  NON-AUTHENTICATED FIRETABLE EVENT BINDINGS
  All realtime events for the non-authenticated user
  These will persist regardless of auth state changes
  */
  // users change event emitter
  var ref2 = ftapi.db().ref("users");
  ref2.orderByChild('status').equalTo(true).on('child_added', function(dataSnapshot) {
    var okdata = dataSnapshot.val();
    okdata.userid = dataSnapshot.key;
    if (ftapi.blockedUsers[okdata.userid]) {
      okdata.blocked = true;
    }
    ftapi.events.emit("userJoined", okdata);
  });
  ref2.orderByChild('status').equalTo(true).on('child_removed', function(dataSnapshot) {
    var okdata = dataSnapshot.val();
    okdata.userid = dataSnapshot.key;
    if (ftapi.blockedUsers[okdata.userid]) {
      okdata.blocked = true;
    }
    ftapi.events.emit("userLeft", okdata);
  });
  ref2.orderByChild('status').equalTo(true).on('child_changed', function(dataSnapshot) {
    var okdata = dataSnapshot.val();
    okdata.userid = dataSnapshot.key;
    if (ftapi.blockedUsers[okdata.userid]) {
      okdata.blocked = true;
    }
    ftapi.events.emit("userChanged", okdata);
  });
  ref2.orderByChild('status').equalTo(true).on('value', function(dataSnapshot) {
    var okdata = dataSnapshot.val();
    for (var key in okdata) {
      if (ftapi.blockedUsers[key]) {
        okdata[key].blocked = true;
      }
    }
    // No one online => Firebase returns null; keep users an object (as it
    // starts out) so lookups like ftapi.users[id] don't throw.
    ftapi.users = okdata || {};
    if (window.firetable && firetable.utilities && firetable.utilities.trackNames) {
      firetable.utilities.trackNames(ftapi.users);
    }
    if (ftapi.users[ftapi.uid]) {
      if (ftapi.users[ftapi.uid].username) {
        ftapi.uname = ftapi.users[ftapi.uid].username;
      }
    }
    ftapi.events.emit("usersChanged", okdata);
    if (ftapi.uid) {
      if (!ftapi.users[ftapi.uid]) {
        //Firebase thinks you are not here (but you are totally here!)
        ftapi.markOnline();
      } else {
        if (ftapi.users[ftapi.uid].supermod) {
          if (!ftapi.superCopBanUpdates) {
            //begin event listener for ban updates
            ftapi.superCopRef = ftapi.db().ref("banned");
            ftapi.superCopBanUpdates = ftapi.superCopRef.on('value', function(dataSnapshot) {
              ftapi.events.emit("banListChanged", dataSnapshot.val());
            });
          }
        }
      }
    }
  });

  // new song event emitter
  var s2p = ftapi.db().ref("songToPlay");
  s2p.on('value', function(dataSnapshot) {
    var songData = dataSnapshot.val();
    ftapi.events.emit("newSong", songData);
  });

  // song tempo emitter (the bot looks it up after a song starts)
  ftapi.db().ref("songBpm").on('value', function(dataSnapshot) {
    ftapi.events.emit("songBpm", dataSnapshot.val());
  });

  // song tag update emitter
  var tagUpdate = ftapi.db().ref("tagUpdate");
  tagUpdate.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    if (!data) return;
    ftapi.events.emit("tagUpdate", data);
  });

  // Recent and Fresh load when first needed (ftapi.watchFeed), not here
  Object.keys(ftapi.feeds).forEach(function(name) {
    if (ftapi.feeds[name].wanted) ftapi.watchFeed(name);
  });


  // table change emitter
  var tbl = ftapi.db().ref("table");
  tbl.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.keepAwake.table = data;
    ftapi.keepAwake.update();
    ftapi.events.emit("tableChanged", data);
  });

  // spotlight state changed emitter
  var pldx = ftapi.db().ref("playdex");
  pldx.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("spotlightStateChanged", data);
  });

  // playlimit change emitter
  var plc = ftapi.db().ref("playlimit");
  plc.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("playLimitChanged", data);
  });

  // waitlist change emitter
  var wl = ftapi.db().ref("waitlist");
  wl.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.keepAwake.waitlist = data;
    ftapi.keepAwake.update();
    ftapi.events.emit("waitlistChanged", data);
  });

  // new theme emitter
  var themeChange = ftapi.db().ref("theme");
  themeChange.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("newTheme", data);
  });

  // dance state emitter
  var danceCheck = ftapi.db().ref("dance");
  danceCheck.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("danceStateChanged", data);
  });

  // the room's settings that supermods change in Mod tools (roomSettings/*)
  ftapi.db().ref("roomSettings").on("value", function (dataSnapshot) {
    ftapi.roomSettings = dataSnapshot.val() || {};
    ftapi.events.emit("roomSettingsChanged", ftapi.roomSettings);
  }, function () {
    // older hostbot rules have no roomSettings to read: everything stays off
    ftapi.roomSettings = {};
    ftapi.events.emit("roomSettingsChanged", ftapi.roomSettings);
  });

  // festive lights emitter
  var lightsCheck = ftapi.db().ref("lights");
  lightsCheck.on('value', function(dataSnapshot) {
    ftapi.events.emit("lightsChanged", dataSnapshot.val());
  });

  // screen sync change emitter
  var thescreen = ftapi.db().ref("thescreen");
  thescreen.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("screenStateChanged", data);
  });

  var colors = ftapi.db().ref("colors");
  colors.on('value', function(dataSnapshot) {
    var data = dataSnapshot.val();
    ftapi.events.emit("colorsChanged", data);
  });

  /*
  AUTHENTICATED FIRETABLE EVENT BINDINGS
  Realtime events for the authenticated user
  */
  firebase.app("firetable").auth().onAuthStateChanged(function(user) {
    if (!ftapi.loggedIn) {
      // YOU ARE NOT LOGGED IN YET. IF AUTHENTICATED, INIT LOGIN
      if (user) {
        ftapi.loggedIn = true; // this stays true until the logout function is called
        ftapi.detachSession(); // in case an earlier session left anything behind
        // Set the uid first: .info/connected is usually known already, so its
        // first event can fire right away and must see who is signed in.
        ftapi.uid = user.uid;
        ftapi.uname = user.uid;
        ftapi.connectedRef = ftapi.db().ref('.info/connected');
        ftapi.connectedEvent = ftapi.connectedRef.on('value', function(snap) {
          if (snap.val() === true && ftapi.uid) ftapi.markOnline();
        });
        var returnData = {
          email: user.email,
          uid: user.uid
        };
        ftapi.lookup.userByID(user.uid, function(data) {
          if (data) {
            returnData.user = data;
            if (data.username) ftapi.uname = data.username;
            if (data.avatarStyle) {
              firetable.avatarStyle = data.avatarStyle;
              localStorage[STORAGE.avatarStyle] = data.avatarStyle;
            }
            if (data.mod || data.supermod) {
              ftapi.isMod = true;
              ftapi.events.emit("modCheck", true);
            }
          }

          ftapi.events.emit("loggedIn", returnData);
        });

        ftapi._lastIdleState = null; // always write the first status of a session
        ftapi.actions.changeIdleStatus(false, 1);

        // setup ban check event emitters
        ftapi.banRef = ftapi.db().ref("banned/" + ftapi.uid);
        ftapi.banEvent = ftapi.banRef.on('value', function(dataSnapshot) {
          var data = dataSnapshot.val();
          if (data) {
            if (!ftapi.banned) {
              ftapi.banned = true;
              var ref0 = ftapi.db().ref("users/" + ftapi.uid + "/status");
              ftapi.uid = null;
              ref0.set(false);
              ftapi.events.emit("userBanned");
            }
          } else if (ftapi.banned) {
            ftapi.events.emit("userUnbanned");
          }
        });

        // chat event emitter
        if (!ftapi.chatEvent) {
          // Only the latest messages; the chat shows a limited history anyway
          var chatRef = ftapi.db().ref("chatFeed").limitToLast(CHAT_HISTORY_LIMIT);
          var chatChain = Promise.resolve();
          ftapi.chatEvent = chatRef.on('child_added', function(childSnapshot) {
            var feedData = childSnapshot.val() || {};
            var chatID = feedData.chatID;
            // Keys go into element ids: skip any the site wouldn't have made
            if (!ftapi.utilities.isSafeKey(chatID) || !ftapi.utilities.isSafeKey(childSnapshot.key)) return;
            // Fetch messages in parallel, but show them strictly in feed order
            var lookup = ftapi.lookup.chatData(chatID);
            chatChain = chatChain.then(function() { return lookup; }).then(function(chatData) {
              if (!chatData || typeof chatData !== "object") return; // pruned, or from someone you blocked
              chatData.chatID = chatID;
              chatData.feedID = childSnapshot.key;
              if (feedData.hidden) chatData.hidden = feedData.hidden;
              ftapi.events.emit("newChat", chatData);
            }).catch(function(err) {
              console.error("[firetable] showing a chat message failed:", err);
            });
          });
          // Once the history is in, say so (an empty room has no messages to replace the placeholders)
          chatRef.once('value').then(function() { return chatChain; }).then(function() {
            ftapi.events.emit("chatHistoryLoaded");
          });
          ftapi.chatChangedEvent = chatRef.on('child_changed', function(childSnapshot, prevChildKey) {
            var feedData = childSnapshot.val();
            if (!feedData || !ftapi.utilities.isSafeKey(feedData.chatID) || !ftapi.utilities.isSafeKey(childSnapshot.key)) return;
            feedData.feedID = childSnapshot.key;
            ftapi.events.emit(feedData.hidden ? "chatRemoved" : "chatChanged", feedData); // hidden by a mod, or edited (js/chat-edit.js)
          });
        }

        // fire users changed event on blocked users changes
        if (ftapi.blockEvent) {
          ftapi.blockRef.off("value", ftapi.blockEvent);
        }
        ftapi.blockRef = ftapi.db().ref("blocks/" + ftapi.uid);
        ftapi.blockEvent = ftapi.blockRef.on("value", function(snap) {
          var data = snap.val();
          if (data) {
            ftapi.blockedUsers = data;
          } else {
            ftapi.blockedUsers = {};
          }
          for (var key in ftapi.users) {
            var isBlocked = !!ftapi.blockedUsers[key];
            if (isBlocked !== !!ftapi.users[key].blocked) {
              ftapi.users[key].blocked = isBlocked;
              ftapi.users[key].userid = key;
              ftapi.events.emit("userChanged", ftapi.users[key]);
            }
          }
          if (ftapi.users) {
            ftapi.events.emit("usersChanged", ftapi.users);
          }
        });

        /*
        SET UP QUEUE BIND
        */
        ftapi.lookup.selectedList(function(data) {
          ftapi.selectedListThing = data;
          // The list this device had open is the one the page shows a moment
          // later (js/users.js loadPlaylists): followed from the start, the
          // list you DJ from isn't downloaded first for nobody to see.
          var open = ftapi.listOpenHere();
          ftapi.followList(open || data, function() { return open || ftapi.selectedListThing; });
        });

        // set username if needed
        if (ftapi.nameChangeAfterSignUp) {
          var name = ftapi.nameChangeAfterSignUp.username;
          ftapi.nameChangeAfterSignUp = null;
          ftapi.pendingSignUpName = name;
          ftapi.actions.changeName(name, function() { ftapi.pendingSignUpName = null; });
        }

        // set join date if needed
        var joinRef = ftapi.db().ref("users/" + user.uid + "/joined");
        joinRef.once('value')
          .then(function(joinsnap) {
            var data = joinsnap.val();
            if (!data) {
              joinRef.set(firebase.database.ServerValue.TIMESTAMP);
            }
          });

      } else {
        // not logged in, not authenticated..
        // emit logged out state
        ftapi.events.emit("loggedOut");
      }
    } else {
      // user is already logged in.. treat these as disconnects and reconnects
      // authReconnected/authDisconnected emitters
      if (user) {
        ftapi.events.emit("authReconnected");
      } else {
        ftapi.events.emit("authDisconnected");
      }
    }
  });
};

/*
ACTIONS
*/
ftapi.actions = {
  /*
  GENERAL USER ACTIONS
  */
  /**
   * @param {string} txt
   * @param {string} [cardid] - Trading card shared with the message
   * @param {Object} [extra] - More fields to save with it (e.g. forSong)
   */
  sendChat: function(txt, cardid, extra) {
    var data = {
      time: firebase.database.ServerValue.TIMESTAMP,
      id: ftapi.uid,
      txt: txt,
      name: ftapi.uname
    };
    if (cardid) data.card = cardid;
    if (extra) {
      for (var k in extra) {
        if (extra.hasOwnProperty(k) && extra[k] !== undefined && extra[k] !== null) data[k] = extra[k];
      }
    }
    return ftapi.actions.postChat(data);
  },
  // postChat (a message and its feed entry, in one write): js/chat-gate.js,
  // with what the room's moderation holds back
  // A DJ's playlists (switchList, addToList, moveTracks, ...): js/ft-lists.js
  // Signing in and out, and the account (logIn, signUp, ...): js/ft-account.js
  sendBotCommand: function(txt) {
    return ftapi.actions.postChat({
      time: firebase.database.ServerValue.TIMESTAMP,
      id: ftapi.uid,
      txt: txt,
      name: ftapi.uname,
      botCmd: true
    });
  },
  blockUser: function(username, callback) {
    ftapi.lookup.userByName(username, function(data) {
      if (!data) return callback("There is no " + username);
      var response;
      if (data.mod || data.supermod || data.hostbot) {
        response = "You can not block this person.";
      } else {
        return ftapi.blockRef.child(data.userid).set(true).then(function() {
          callback(username + " blocked. They will not see your chats, and you will not see their chats.");
        }, function(err) {
          console.error("[firetable] block failed:", err);
          callback("Couldn't block " + username + ". Try again in a moment.");
        });
      }
      return callback(response);
    });
  },
  unblockUser: function(username, callback) {
    ftapi.lookup.userByName(username, function(data) {
      if (!data) return callback("There is no " + username);
      var response;
      if (ftapi.blockedUsers[data.userid]) {
        return ftapi.blockRef.child(data.userid).remove().then(function() {
          callback(username + " has been unblocked. You will now see their chats, and they will see your chats.");
        }, function(err) {
          console.error("[firetable] unblock failed:", err);
          callback("Couldn't unblock " + username + ". Try again in a moment.");
        });
      } else {
        response = username + " wasn't even blocked to begin with...";
      }
      return callback(response);
    });
  },
  /*
  AUTH ACTIONS
  */
  changeIdleStatus: function(idle, audio) {
    if (!ftapi.uid || ftPopout) return;
    // Every write reaches everyone in the room, so skip what it already says.
    // That's the record itself, not only what this window said last: your other
    // tabs and devices write it too.
    var state = ftapi.uid + "|" + idle + "|" + audio;
    var mine = ftapi._lastIdleState && (ftapi.users[ftapi.uid] || {}).idle;
    if (mine ? mine.isIdle === idle : state === ftapi._lastIdleState) return;
    ftapi._lastIdleState = state;
    ftapi.db().ref("users/" + ftapi.uid + "/idle").set({
      isIdle: idle,
      audio: audio,
      since: firebase.database.ServerValue.TIMESTAMP
    });
  },
  changeName: function(newName, callback) {
    if (!newName) return;
    // locally validate name for length and char requirements before sending to firebase
    callback = callback || function() {};
    var validateName = ftapi.utilities.validateUsername(newName);
    if (!validateName.valid) return callback(validateName.reason);
    // claim before we can change. Claims are lowercase, so a name is unique
    // whatever its case: "Boss" can't be taken while "boss" is in use.
    var claimRef = ftapi.db().ref("nameClaim/" + newName.toLowerCase());
    claimRef.set(ftapi.uid, function(error) {
      if (error) return callback("This username is not available");
      // name claimed, now we can set it
      var setRef = ftapi.db().ref("users/" + ftapi.uid + "/username");
      setRef.set(newName, function(error) {
        callback(error ? "This username is not available" : undefined);
      });
    });
  },
  /*
  ADMIN ACTIONS: banUser, unbanUser, modUser, unmodUser, deleteChat,
  setRoomSetting and the rest are js/mod-actions.js (loaded with the mod
  tools, js/lazy.js), each writing its mod log entry beside it
  */
  /**
   * Correct a play's "Artist - Title" (mods). Saves the history entry and the
   * track's global tags in one atomic write, then emits "editedHistory" so the
   * row updates even when it's an older play outside the live window. The
   * tag log entry carries the tags it replaced (fa, ft): the hostbot gives
   * every other copy of them the fix, and when the artist was respelled
   * ("POOLSIDE" -> "Poolside") writes all their songs that way.
   * @param {string|number} type - MEDIA_YOUTUBE / MEDIA_SOUNDCLOUD
   * @param {string} cid
   * @param {string} tag - "Artist - Title"
   * @param {string} histID - Row key
   * @param {string} [list="songHistory"] - Where the row came from; rows from
   *   Fresh (newMusic) only update the global tags (only the bot writes there)
   * @param {Function} [callback] - (error)
   */
  editTag: function(type, cid, tag, histID, list, callback) {
    // Split on the FIRST " - " only, so titles that contain " - "
    // (e.g. "Song - Live Version") keep everything after it.
    var sep = tag.indexOf(" - ");
    var theartist = sep === -1 ? tag : tag.slice(0, sep);
    var thetitle = sep === -1 ? "" : tag.slice(sep + 3);
    var isHistory = !list || list === "songHistory";
    // The bot keeps only the latest plays; writing to a play it has already
    // removed would create a bogus entry in Recent (#147), so check first.
    var row = isHistory && histID
      ? ftapi.db().ref("songHistory/" + histID).once("value").then(function(snap) { return snap.val(); })
      : Promise.resolve(null);
    // the tags being replaced: the hostbot puts the fix on every other copy
    // of them, and on all the artist's songs when the artist was respelled
    var before = ftapi.db().ref("globalTracks/" + type + cid).once("value").then(function(snap) { return snap.val(); }, function() { return null; });
    Promise.all([row, before]).then(function(found) {
      var hist = found[0];
      var inHistory = !!(hist && hist.cid != null);
      var old = found[1] && typeof found[1].artist === "string" ? found[1] : hist;
      var updates = {};
      if (inHistory) {
        updates["songHistory/" + histID + "/artist"] = theartist;
        updates["songHistory/" + histID + "/title"] = thetitle;
      }
      updates["globalTracks/" + type + cid + "/artist"] = theartist;
      updates["globalTracks/" + type + cid + "/title"] = thetitle;
      // keep every fix: the hostbot's play history trusts these most, and the
      // spelling joins the same song when another copy of it turns up
      // (needs the hostbot's current database rules; older rules refuse it,
      // so the fix is retried without the log entry)
      var logKey = /^[12][A-Za-z0-9_-]{1,64}$/.test(String(type) + cid) ? "tagLog/" + ftapi.db().ref("tagLog").push().key : null;
      if (logKey) {
        updates[logKey] = { k: String(type) + cid, a: theartist, t: thetitle, by: ftapi.uid, at: firebase.database.ServerValue.TIMESTAMP };
        if (old && typeof old.artist === "string") {
          updates[logKey].fa = old.artist.slice(0, 500);
          updates[logKey].ft = String(old.title || "").slice(0, 500);
        }
      }
      return ftapi.db().ref().update(updates).catch(function(err) {
        if (!logKey || !/permission/i.test(String(err && (err.code || err.message)))) throw err;
        delete updates[logKey]; // database rules from before the tag log: save the fix without it
        return ftapi.db().ref().update(updates);
      });
    }).then(function() {
      ftapi.roomTagCache[String(type) + cid] = { name: ftapi.utilities.tagName({ artist: theartist, title: thetitle }), at: Date.now() };
      ftapi.events.emit("editedHistory", { histID: histID, artist: theartist, title: thetitle, list: list || "songHistory" });
      if (callback) callback(null);
    }, function(error) {
      console.error("[firetable] tag edit failed:", error);
      if (callback) callback(error);
    });
  }
};

ftapi.lookup = {
  /*
  DATA LOOKUP FUNCTIONS
  */
  /**
   * Database ref for one of the user's lists: "0" (or 0) is the Default
   * playlist (queues/<uid>), anything else is playlists/<uid>/<id>/list.
   * @param {string|number} listID
   */
  listRef: function(listID) {
    var db = ftapi.db();
    return (listID === undefined || listID === null || String(listID) === "0")
      ? db.ref("queues/" + ftapi.uid)
      : db.ref("playlists/" + ftapi.uid + "/" + listID + "/list");
  },
  /**
   * A chat message's data. Resolves null when it can't be read (deleted, or
   * the rules hide it because one of you blocked the other).
   * @param {string} chatID
   * @param {Function} [callback] - Also called with the data (or null)
   * @returns {Promise<Object|null>}
   */
  chatData: function(chatID, callback) {
    if (!ftapi.utilities.isSafeKey(chatID)) {
      if (callback) callback(null);
      return Promise.resolve(null);
    }
    var chatData = ftapi.db().ref("chatData/" + chatID);
    return chatData.once('value')
      .then(function(snap) { return snap.val(); }, function() { return null; })
      .then(function(data) {
        if (callback) callback(data);
        return data;
      });
  },
  /**
   * Load the page of plays just before the oldest one shown.
   * @param {Function} callback - (plays, hasMore): plays oldest-first, each with histID
   */
  olderHistory: function(callback) {
    var before = ftapi.oldestHistoryKey;
    if (!before) return callback([], false);
    ftapi.db().ref("songHistory")
      .orderByKey().endBefore(before).limitToLast(HISTORY_PAGE_SIZE).once("value")
      .then(function(snap) {
        var plays = [];
        snap.forEach(function(child) {
          var data = child.val();
          if (!data) return;
          data.histID = child.key;
          plays.push(data);
        });
        if (plays.length) ftapi.oldestHistoryKey = plays[0].histID;
        callback(plays, plays.length === HISTORY_PAGE_SIZE);
      }, function(err) {
        console.error("[firetable] loading older plays failed:", err);
        callback([], true);
      });
  },
  card: function(cardid, callback) {
    ftapi.utilities.read(ftapi.db().ref("cards/" + cardid), null, "a card").then(callback);
  },
  cardCollection: function(callback) {
    ftapi.utilities.read(ftapi.db().ref("cards").orderByChild('owner').equalTo(ftapi.uid), null, "your cards").then(callback);
  },
  /**
   * Is this username in use by someone else, in any case ("Boss" counts as
   * "boss")? Checks the lowercase name claim, then (for accounts from before
   * claims were lowercase) the exact name.
   * @param {string} name
   * @param {Function} callback - (taken)
   */
  usernameTaken: function(name, callback) {
    var db = ftapi.db();
    var lower = String(name).toLowerCase();
    var claimHolder = /^[0-9a-z_]{1,22}$/.test(lower)
      ? db.ref("nameClaim/" + lower).once("value").then(function(snap) { return snap.val(); }, function() { return null; })
      : Promise.resolve(null);
    claimHolder.then(function(holder) {
      // "-gone": the name of someone who deleted their account (the hostbot's lib/goodbye.js), taken for good
      if (typeof holder !== "string" || holder === ftapi.uid || holder === "-gone") return holder === "-gone";
      // a claim only counts while its holder still goes by that name
      return db.ref("users/" + holder + "/username").once("value").then(function(snap) {
        return typeof snap.val() === "string" && snap.val().toLowerCase() === lower;
      });
    }).then(function(taken) {
      if (taken) return true;
      return db.ref("users").orderByChild('username').equalTo(name).once("value").then(function(snapshot) {
        var exact = false;
        snapshot.forEach(function(child) {
          if (child.key !== ftapi.uid) exact = true;
        });
        return exact;
      });
    }).then(callback, function(err) {
      console.error("[firetable] username check failed:", err);
      callback(false); // the claim itself still refuses a taken name
    });
  },
  /**
   * A user by name, in any case ("@boss" finds "Boss"), or by user id.
   * @param {string} name
   * @param {Function} callback - (user with .userid, or null)
   */
  userByName: function(name, callback) {
    var db = ftapi.db();
    var lower = String(name).toLowerCase();
    db.ref("users").orderByChild('username').equalTo(name).once("value")
      .then(function(snapshot) {
        var found = null;
        snapshot.forEach(function(child) {
          if (found) return;
          found = child.val();
          found.userid = child.key;
        });
        if (found) return callback(found);
        if (!/^[0-9a-z_]{1,22}$/.test(lower)) return ftapi.lookup.userByID(name, callback);
        return db.ref("nameClaim/" + lower).once("value").then(function(snap) { return snap.val(); }, function() { return null; })
          .then(function(uid) {
            if (typeof uid !== "string") return ftapi.lookup.userByID(name, callback);
            ftapi.lookup.userByID(uid, function(person) {
              if (person && String(person.username).toLowerCase() === lower) return callback(person);
              ftapi.lookup.userByID(name, callback);
            });
          });
      }, function(err) {
        console.error("[firetable] looking up " + name + " failed:", err);
        callback(null);
      });
  },
  userByID: function(userid, callback) {
    // ids and names can't hold . # $ [ ] (not valid in a database path)
    if (!userid || /[.#$[\]]/.test(String(userid))) return callback(null);
    ftapi.utilities.read(ftapi.db().ref("users/" + userid), null, "a profile").then(function(person) {
      if (person) {
        person.userid = userid;
        if (!person.username) person.username = userid;
      }
      return callback(person || null);
    });
  },
  selectedList: function(callback) {
    // can't be read: the Default playlist
    ftapi.utilities.read(ftapi.db().ref("users/" + ftapi.uid + "/selectedList"), "0", "your selected playlist").then(function(data) {
      return callback(data || "0");
    });
  },
  /**
   * Your playlists' names without their tracks, as {listID: {name}}: the
   * database's REST "shallow" read lists the ids, then only each name is
   * read. The pickers and menus need nothing more, and a big list would
   * otherwise download in full every time one opens. Falls back to
   * ftapi.lookup.allLists if the shallow read fails.
   * @param {Function} callback
   */
  listNames: function(callback) {
    var uid = ftapi.uid;
    ftapi.utilities.shallowKeys("playlists/" + uid).then(function(ids) {
      var db = ftapi.db();
      return Promise.all(Object.keys(ids).map(function(id) {
        return db.ref("playlists/" + uid + "/" + id + "/name").once("value").then(function(snap) {
          return [id, snap.val()];
        });
      }));
    }).then(function(pairs) {
      var names = {};
      pairs.forEach(function(p) { names[p[0]] = { name: p[1] }; });
      callback(names);
    }).catch(function(err) {
      console.warn("[firetable] listing playlists by name failed (" + (err && err.message) + "); reading them in full");
      ftapi.lookup.allLists(callback);
    });
  },
  /**
   * How many tracks a list has, and how many are flagged, without
   * downloading it: a shallow read gives the track keys, and the
   * flagged/date index gives just the flagged tracks.
   * @param {string} listID - "0" is the built-in list (queues/<uid>)
   * @returns {Promise<{n:number, broken:number, swaps:number}>}
   */
  listCount: function(listID) {
    var path = String(listID) === "0" ? "queues/" + ftapi.uid : "playlists/" + ftapi.uid + "/" + listID + "/list";
    return Promise.all([ftapi.utilities.shallowKeys(path), ftapi.lookup.listFlagged(listID)]).then(function(res) {
      return { n: Object.keys(res[0]).length, broken: res[1].broken, swaps: res[1].swaps };
    });
  },
  /**
   * Just a list's flagged tracks, counted (the flagged/date index: only those
   * download). For a recount when the length can't have changed.
   * @param {string} listID
   * @returns {Promise<{broken:number, swaps:number}>}
   */
  listFlagged: function(listID) {
    var path = String(listID) === "0" ? "queues/" + ftapi.uid : "playlists/" + ftapi.uid + "/" + listID + "/list";
    return ftapi.db().ref(path).orderByChild("flagged/date").startAt(1).once("value").then(function(snap) {
      var s = firetable.utilities.listStats(snap.val() || {}, listID);
      return { broken: s.broken, swaps: s.swaps };
    });
  },
  /** Every playlist with all its tracks (the playlist overview counts them). */
  allLists: function(callback) {
    ftapi.utilities.read(ftapi.db().ref("playlists/" + ftapi.uid), null, "your playlists").then(callback);
  }
};

/*
UTILITY FUNCTIONS
*/
ftapi.utilities = {
  /**
   * A track as it's saved: without what follows from it. Every member
   * downloads their whole open playlist on every visit (and the database
   * bills what it sends), so a YouTube track doesn't keep its thumbnail
   * (https://i.ytimg.com/vi/<id>/...) or watch page
   * (https://www.youtube.com/watch?v=<id>): everything that shows them builds
   * them from the id. Anything else is kept (a SoundCloud track's artwork and
   * page, another image, a link with a start time). The same rules as the
   * hostbot's lib/tracks.js.
   * @param {Object} track
   * @returns {Object} a copy
   */
  /**
   * "Artist - Title" from an upload's saved tags (globalTracks), by the
   * hostbot's rule: none without a title, or with an "Unknown" artist.
   * @param {Object|null} up
   * @returns {string|null}
   */
  tagName: function(up) {
    if (!up || typeof up.artist !== "string" || typeof up.title !== "string") return null;
    var artist = up.artist.trim(), title = up.title.trim();
    if (!artist || !title || artist === "Unknown") return null;
    return (artist + " - " + title).slice(0, 1000);
  },
  /**
   * Give tracks the room's tags for their uploads: "Artist - Title" as the
   * room saved them (globalTracks: a mod's fix, or what its plays saved),
   * as the hostbot writes them into a DJ's list when the song plays. A track
   * the room has no tags for keeps its name. Answers are remembered for a
   * few minutes; lookups that don't answer in time (offline) leave the
   * names as they are.
   * @param {Object[]} tracks - [{type, cid, name}]; names are replaced in place
   * @returns {Promise<Object[]>} the same tracks (never rejects)
   */
  roomTags: function(tracks) {
    var cache = ftapi.roomTagCache;
    var keyOf = function(t) {
      var k = t && t.cid != null ? String(t.type) + t.cid : "";
      return /^[12][A-Za-z0-9_-]{1,64}$/.test(k) ? k : null;
    };
    var now = Date.now(), want = [], seen = {};
    (tracks || []).forEach(function(t) {
      var k = keyOf(t);
      if (!k || seen[k]) return;
      seen[k] = true;
      var c = cache[k];
      if (!c || now - c.at > ftapi.utilities.ROOM_TAGS_MS) want.push(k);
    });
    var batches = [];
    for (var i = 0; i < want.length; i += 200) batches.push(want.slice(i, i + 200));
    var gaveUp = false;
    var read = function(batch) {
      if (gaveUp) return Promise.resolve();
      return new Promise(function(resolve) {
        var timer = setTimeout(function() { gaveUp = true; resolve(); }, ftapi.utilities.ROOM_TAGS_WAIT);
        Promise.all(batch.map(function(k) {
          return ftapi.db().ref("globalTracks/" + k).once("value").then(function(snap) {
            cache[k] = { name: ftapi.utilities.tagName(snap.val()), at: Date.now() };
          }, function() { /* unreadable: the name stays */ });
        })).then(function() { clearTimeout(timer); resolve(); });
      });
    };
    return batches.reduce(function(chain, batch) {
      return chain.then(function() { return read(batch); });
    }, Promise.resolve()).then(function() {
      (tracks || []).forEach(function(t) {
        var c = cache[keyOf(t)];
        if (c && c.name) t.name = c.name;
      });
      return tracks;
    }, function() { return tracks; });
  },
  ROOM_TAGS_MS: 5 * 60 * 1000, // how long roomTags trusts an answer
  ROOM_TAGS_WAIT: 2500, // how long it waits for one
  /**
   * Rename a saved track, only if its slot still holds that track under the
   * name it was saved with (it may have been taken back, moved or renamed).
   * @returns {Promise}
   */
  renameIfStill: function(ref, cid, was, name) {
    return ref.transaction(function(t) {
      if (t === null) return null; // not cached yet (asked again with what's saved), or gone
      if (String(t.cid) !== String(cid) || t.name !== was) return; // changed meanwhile: leave it
      t.name = name;
      return t;
    }).catch(function() { /* the name it was saved with stays */ });
  },
  leanTrack: function(track) {
    if (!track || typeof track !== "object") return track;
    var out = Object.assign({}, track);
    if (Number(out.type) === MEDIA_YOUTUBE && out.cid != null) {
      var id = String(out.cid);
      var thumb = /^https?:\/\/i\d?\.ytimg\.com\/vi(?:_webp)?\/([\w-]{6,64})\/[\w-]+\.(?:jpg|webp)$/i.exec(String(out.img || ""));
      if (thumb && thumb[1] === id) delete out.img;
      var page = /^https?:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{6,64})$/i.exec(String(out.url || "")) ||
        /^https?:\/\/youtu\.be\/([\w-]{6,64})$/i.exec(String(out.url || ""));
      if (page && page[1] === id) delete out.url;
    }
    return out;
  },
  /**
   * Is this a database key as the site makes them (push keys: letters,
   * digits, "-" and "_")? Chat keys end up in element ids, so a key someone
   * wrote by hand with other characters (quotes, "<", ",", "*") is never
   * shown: it could inject markup or match the wrong elements.
   * @param {*} key
   * @returns {boolean}
   */
  isSafeKey: function(key) {
    return typeof key === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(key);
  },
  /**
   * The child keys under a path, without their data, via the database's
   * REST "shallow" read. Rejects if it can't be done (signed out, no fetch,
   * network, rules).
   * @param {string} path
   * @returns {Promise<Object>} {key: true}
   */
  shallowKeys: function(path) {
    var app = firebase.app("firetable");
    var user = app.auth().currentUser;
    var base = app.options.databaseURL;
    if (!ftapi.uid || !user || !base || typeof fetch !== "function") return Promise.reject(new Error("can't read shallow"));
    return user.getIdToken().then(function(token) {
      var url = new URL(base);
      url.pathname = url.pathname.replace(/\/?$/, "/") + path.split("/").map(encodeURIComponent).join("/") + ".json";
      url.searchParams.set("shallow", "true");
      url.searchParams.set("auth", token);
      return fetch(url.toString(), { cache: "no-store" });
    }).then(function(res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function(keys) {
      return keys && typeof keys === "object" ? keys : {};
    });
  },
  /**
   * Read a ref or query once. Resolves its value, or `fallback` when it can't
   * be read (network, or the rules refuse it), so callers always get an answer.
   * @param {Object} ref - Database ref or query
   * @param {*} fallback
   * @param {string} what - For the console message
   * @returns {Promise}
   */
  read: function(ref, fallback, what) {
    return ref.once("value").then(function(snap) {
      return snap.val();
    }, function(err) {
      console.error("[firetable] couldn't read " + what + ":", err);
      return fallback;
    });
  },
  /**
   * Firebase's child-key order: keys that are 32-bit integers first
   * (numerically), then everything else as plain strings.
   */
  compareKeys: function(a, b) {
    var intA = /^-?\d{1,10}$/.test(a), intB = /^-?\d{1,10}$/.test(b);
    if (intA && intB) return Number(a) - Number(b);
    if (intA) return -1;
    if (intB) return 1;
    return a < b ? -1 : (a > b ? 1 : 0);
  },
  /**
   * Reorder a playlist atomically.
   *
   * A list plays in key order. `arrange(items)` gets the tracks in that order
   * as [{key, track}] and returns them in the new order (it may also add one
   * entry under `newKey`, from ref.push().key); returning nothing changes
   * nothing. The tracks are written back into the list's slots in key order.
   *
   * It runs as a transaction: if the bot plays a track (removing it and
   * re-adding it at the bottom) or another tab edits the list at the same
   * moment, it re-runs on the fresh data instead of overwriting that change.
   *
   * @param {Object} ref - Playlist ref
   * @param {Function} arrange - (items) => items in the new order, or undefined
   * @param {Function} [onDone] - (error, moves) — moves maps old key → new key
   * @param {string|string[]} [newKey] - Key(s) of the track(s) `arrange` adds
   */
  rearrangeList: function(ref, arrange, onDone, newKey) {
    var moves = null;
    var added = newKey ? [].concat(newKey) : [];
    ref.transaction(function(current) {
      if (!current && !added.length) return current; // nothing cached yet: let Firebase fetch
      current = current || {};
      var keys = Object.keys(current).sort(ftapi.utilities.compareKeys);
      var items = keys.map(function(k) { return { key: k, track: current[k] }; });
      var ordered = arrange(items.slice());
      if (!ordered) return; // abort: nothing to change
      var slots = keys.slice();
      added.forEach(function(k) { if (slots.indexOf(k) === -1) slots.push(k); });
      slots.sort(ftapi.utilities.compareKeys);
      if (ordered.length !== slots.length) return; // shouldn't happen; never drop tracks
      var out = {};
      moves = {};
      for (var i = 0; i < slots.length; i++) {
        out[slots[i]] = ordered[i].track;
        moves[ordered[i].key] = slots[i];
      }
      return out;
    }, function(err, committed) {
      if (err) ftapi.saveFailed("the new order")(err);
      if (onDone) onDone(err, committed ? moves : null);
    });
  },
  /**
   * Index of a row in rearrangeList items: the slot `key` if it still holds
   * track `cid` (or no cid is given), otherwise the first slot holding `cid`.
   * @returns {number} -1 when not found
   */
  findTrack: function(items, key, cid) {
    var i;
    for (i = 0; i < items.length; i++) {
      if (items[i].key === key) {
        if (!cid || !items[i].track || String(items[i].track.cid) === String(cid)) return i;
        break;
      }
    }
    if (!cid) return -1;
    for (i = 0; i < items.length; i++) {
      if (items[i].track && String(items[i].track.cid) === String(cid)) return i;
    }
    return -1;
  },
  /** onDone for rearrangeList that keeps a running preview pointed at its track. */
  previewMover: function(preview, pvChangeCallback) {
    return function(err, moves) {
      if (preview && pvChangeCallback && moves && moves[preview] && moves[preview] !== preview) {
        pvChangeCallback(moves[preview]);
      }
    };
  },
  // Modern Fisher-Yates shuffle
  shuffle: function(a) {
    var j, x, i;
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      x = a[i];
      a[i] = a[j];
      a[j] = x;
    }
    return a;
  },
  size: function(obj) {
    var size = 0;
    for (var key in obj) {
      if (obj.hasOwnProperty(key)) size++;
    }
    return size;
  },
  validateUsername: function(username) {
    var reason = null;
    if (username.length > 22) {
      var diff = username.length - 22;
      reason = "Name too long... Remove at least " + diff + " character(s).";
    } else if (!username.match(/^[0-9a-zA-Z_]{1,22}$/)) {
      reason = "Invalid name... Only use a combination of letters, numbers, and underscores.";
    }
    var valid = true;
    if (reason) {
      valid = false;
    }
    return {
      valid: valid,
      reason: reason
    };
  }
};

/*
EVENT EMITTER
*/
var EventEmitter = function() {
  this.events = {};
};

EventEmitter.prototype.on = function(event, listener) {
  if (typeof this.events[event] !== 'object') {
    this.events[event] = [];
  }

  this.events[event].push(listener);
};

EventEmitter.prototype.removeListener = function(event, listener) {
  var idx;

  if (typeof this.events[event] === 'object') {
    idx = this.events[event].indexOf(listener);

    if (idx > -1) {
      this.events[event].splice(idx, 1);
    }
  }
};

EventEmitter.prototype.emit = function(event) {
  var i, listeners, length, args = [].slice.call(arguments, 1);

  if (typeof this.events[event] === 'object') {
    listeners = this.events[event].slice();
    length = listeners.length;

    // A listener that throws is logged; the others still run (one broken
    // panel mustn't stop the song, chat or deck from updating)
    for (i = 0; i < length; i++) {
      try {
        listeners[i].apply(this, args);
      } catch (err) {
        console.error('[firetable] a "' + event + '" listener failed:', err);
      }
    }
  }
};

EventEmitter.prototype.once = function(event, listener) {
  this.on(event, function g() {
    this.removeListener(event, g);
    listener.apply(this, arguments);
  });
};

ftapi.ready();