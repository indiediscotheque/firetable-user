/**
 * users.js — signing in and out, and who's in the room.
 *
 * Handles:
 * - Log in, sign up, log out (the forms themselves are js/auth-forms.js)
 * - Post-login UI setup (loggedIn: playlist picker, grab button, etc.)
 * - Logout + "show login screen" transition
 * - User lookup by name → UID (uidLookup)
 * - Grab current song to a playlist
 * - Unban
 * - The logged-out room preview: "N people here now", and who's in the room
 * - ftapi events: usersChanged (the people list itself is js/people.js)
 *
 * Your account's menu and dialog are js/account.js (loaded once you're signed in).
 */

firetable.actions = firetable.actions || {};
firetable.ui = firetable.ui || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };

  // ─── Authentication Actions ────────────────────────────────────────────────

  /**
   * Log in with email+password via Firebase Auth.
   * @param {string} email
   * @param {string} password
   */
  firetable.actions.logIn = function (email, password) {
    firetable.debug && console.log("login");
    firetable.ui._authIntent = "login";
    firetable.ui.formMessage("#loginFormShell", "");
    ftapi.actions.logIn(email, password, function (error) {
      firetable.ui.authIdle();
      var pass = byId("loginpass");
      if (pass) pass.value = "";
      firetable.ui.formMessage("#loginFormShell", firetable.ui.authErrorMessage(error, "log in"));
      firetable.debug && console.log("log in error:", error);
    });
  };

  /** Sign out. */
  firetable.actions.logOut = function () {
    document.querySelectorAll("dialog[open]").forEach(function (d) { d.close(); });
    // Stop this device's push notifications for the account first (needs the
    // sign-in); they come back on their own when the same account signs in here.
    var forget = firetable.push ? firetable.push.forget() : Promise.resolve();
    var done = false;
    var out = function () {
      if (done) return;
      done = true;
      ftapi.actions.logOut();
      firetable.ui.toast("You're logged out. See you soon.", "success");
    };
    forget.then(out, out);
    setTimeout(out, 2000);
    firetable.debug && console.log("logout");
  };

  /**
   * Create a new account via Firebase Auth.
   * @param {string} email
   * @param {string} password
   * @param {string} username - Display name
   */
  firetable.actions.signUp = function (email, password, username) {
    firetable.debug && console.log("signup");
    firetable.ui._authIntent = "create";
    firetable.ui.formMessage("#createAccountFormShell", "");
    ftapi.actions.signUp(email, password, username, function (error) {
      firetable.ui.authIdle();
      var text = firetable.ui.authErrorMessage(error, "create your account");
      if (/username is not available/i.test(text)) {
        firetable.ui.fieldNote("#newusername", username + " is taken. Try another.", "bad");
        byId("newusername").focus();
        text = "";
      }
      firetable.ui.formMessage("#createAccountFormShell", text);
    });
  };

  /** Your face in the header, as `name` gives it (`fresh`: from the name itself, not the one on record). */
  firetable.ui.headerFace = function (name, fresh) {
    document.querySelectorAll("#loggedInUser .ft-avatar").forEach(function (a) {
      a.style.backgroundImage = "url(" + firetable.utilities.avatarURL(ftapi.uid, name, null, null, fresh) + ")";
    });
  };

  /** Put the menu under the header avatar away. */
  firetable.ui.hideAccountMenu = function () {
    var menu = byId("nav-accountMenu");
    try { if (menu && menu.matches(":popover-open")) menu.hidePopover(); } catch (e) { /* no popovers */ }
  };

  /** You're a supermod: the Mod tab, and its place in the menu. */
  firetable.ui.showSupermodTools = function () {
    var tab = byId("modTab"), item = byId("nav-acctMod");
    if (tab) tab.style.display = "inline-block";
    if (item) item.hidden = false;
  };

  /** The Log out button in Settings, shown or put away (and bound once). */
  function logOutButton(show) {
    var btn = byId("logOutButton");
    if (!btn) return;
    btn.style.display = show ? "" : "none";
    if (!btn._ftBound) {
      btn._ftBound = true;
      btn.addEventListener("click", function () { if (ftapi.uid) firetable.actions.logOut(); });
    }
  }

  /**
   * Show the login screen — called on logout or when not authenticated.
   * Puts the room's panels away, and the welcome back from its saved copy.
   */
  firetable.actions.showLoginScreen = function () {
    // Detach all logged-in panels so they're not in the DOM while logged out
    var shell = byId("appShell");
    if (shell) { shell.remove(); firetable.appShell = shell; }

    // Re-run boot reveal next time the authenticated shell appears.
    firetable.ui._hasRunBootReveal = false;
    firetable.ui._isShellBooting = false;

    logOutButton(false);
    firetable.ui.hideAccountMenu();
    var grid = byId("mainGrid");
    grid.className = "login";
    firetable.ui.labelSignIn();
    var grab = byId("grab");
    if (grab) grab.style.display = "none";

    var login = byId("login");
    if (firetable.loginForm && !(login && login.innerHTML)) {
      grid.insertAdjacentHTML("beforeend", '<div id="login" class="scroll-view" role="region" aria-label="Join or log in">' + firetable.loginForm + "</div>");
      firetable.ui.loginEventsInit();
    }
    firetable.ui.renderRoomPulse();
  };

  // ─── Signed in ─────────────────────────────────────────────────────────────

  /** Is there an option for this list in Your playlists' picker? */
  function hasList(id) {
    var picker = byId("listpicker");
    return !!picker && Array.prototype.some.call(picker.options, function (o) { return o.value === String(id); });
  }

  /** The list to show first: the one you had open here, or your default list. */
  function firstViewList(key, defaultList) {
    try {
      var stored = localStorage.getItem(key);
      return stored && stored !== "1" && hasList(stored) ? stored : defaultList;
    } catch (e) {
      return defaultList;
    }
  }

  /** Your playlists' picker switches the list shown (not what you DJ from), and remembers it here. */
  function onListPicked(key) {
    var val = byId("listpicker").value;
    var del = byId("plDeleteLauncher");
    if (del) del.disabled = !val || val === "0";
    firetable.ui.showQueuePanel();
    var manager = byId("plmanager"), wrap = byId("listpickerWrap"), icon = document.querySelector("#plAddLauncher i"), controls = byId("queueControls");
    if (manager) manager.style.display = "none";
    if (wrap) wrap.style.display = "";
    if (icon) icon.textContent = "add";
    if (controls) controls.classList.remove("cr-creating");
    try { localStorage.setItem(key, val); } catch (e) { /* private window */ }
    firetable.actions.switchViewList(val);
    firetable.ui.matchSearchSource(val);
  }
  var listPicked = null; // the picker's listener, swapped for each sign-in

  /** Load your playlists into the pickers, and open the list you had open. */
  function loadPlaylists() {
    firetable.actions.restoreListCounts();
    firetable.actions.loadPlaylistPrefs().then(function () {
      ftapi.lookup.listNames(function (allPlaylists) {
        var key = "firetable.viewList." + ftapi.uid;
        var picker = byId("listpicker");
        if (listPicked && picker) picker.removeEventListener("change", listPicked);
        firetable.ui.fillPlaylistPickers(allPlaylists);
        firetable.actions.loadListCounts(allPlaylists);
        var defaultList = hasList(firetable.plPrefs.defaultList) ? firetable.plPrefs.defaultList : "0";
        ftapi.lookup.selectedList(function (selectedList) {
          var viewSelected = firstViewList(key, defaultList); // your default list opens first
          listPicked = function () { onListPicked(key); };
          if (picker) picker.addEventListener("change", listPicked);
          // Initialize both pickers after handlers are attached (the stage's "You DJ from ▾" has its own: js/dj-switch.js).
          var dj = byId("djlistpicker");
          if (dj) dj.value = (selectedList && selectedList !== "1") ? selectedList : "0";
          firetable.ui.pickList(viewSelected);
        });
      });
    });
  }

  /** A brand-new Google account has no username yet (userByID stands the uid in for a missing name, so read the field itself). */
  function askForNameIfNone() {
    if (ftapi.pendingSignUpName) return;
    var askedFor = ftapi.uid;
    ftapi.db().ref("users/" + askedFor + "/username").once("value").then(function (snap) {
      if (!snap.val() && !ftapi.pendingSignUpName && ftapi.uid === askedFor) firetable.actions.promptForUsername();
    });
  }

  /**
   * Post-login setup: load playlists, show grab button, hide login form.
   * @param {Object} user - Firebase user object
   */
  firetable.actions.loggedIn = function (user) {
    firetable.debug && console.log("user signed in!");
    firetable.ui.rememberAuth();
    firetable.ui.closeAuth();

    // Keep the welcome's HTML (it comes back on signing out), then take it away
    var login = byId("login");
    if (login && login.innerHTML) {
      firetable.loginForm = login.innerHTML;
      firetable.ui.loginEventsDestroy();
      login.remove();
    }
    // Re-attach logged-in panels if they were detached
    var grid = byId("mainGrid");
    if (firetable.appShell && !byId("appShell")) grid.appendChild(firetable.appShell);

    // Set display name and avatar
    var me = ftapi.users[ftapi.uid];
    var displayName = (me && me.username) || user.uid;
    document.querySelectorAll("#loggedInUser .ft-avatar").forEach(function (a) { a.classList.remove("skel"); });
    firetable.ui.headerFace(displayName);
    var style = byId("avatarStylePicker");
    if (style) style.value = firetable.avatarStyle || "robohash:" + firetable.avatarset;

    loadPlaylists();
    askForNameIfNone();

    logOutButton(true);
    grid.classList.remove("login", "pre-auth");
    firetable.nav._cardsShown = false; // fresh login → reload the card collection
    firetable.nav.restore();
    firetable.nav.apply();
    var grab = byId("grab");
    if (grab) grab.style.display = ""; // back to the stylesheet's (the player decides where it shows)
    firetable.ui.greet();
  };

  /**
   * Say hello once a sign-in this page asked for works (not on a return
   * visit, where the person was already signed in).
   */
  firetable.ui.greet = function () {
    var intent = firetable.ui._authIntent;
    firetable.ui._authIntent = null;
    if (!intent) return;
    setTimeout(function () {
      if (!ftapi.uid) return;
      var me = ftapi.users && ftapi.users[ftapi.uid];
      var name = ftapi.pendingSignUpName || (me && me.username) || (ftapi.uname !== ftapi.uid ? ftapi.uname : "");
      // a new Google account picks its name first, and is welcomed then
      if (!name) return;
      firetable.ui.toast(intent === "create" ? "Welcome to the room, " + name + "!" : "Welcome back, " + name + ".", "success");
    }, 400);
  };
})();

// ─── User Lookup ─────────────────────────────────────────────────────────────

/**
 * Find a user's UID by their display name.
 * Falls back to checking if `name` is itself a valid UID.
 * @param {string} name - Display name to search for
 * @returns {string|false} UID if found, false otherwise
 */
firetable.actions.uidLookup = function (name) {
  var match = false;
  var usrs = ftapi.users;
  for (var key in usrs) {
    if (usrs.hasOwnProperty(key) && ftapi.users[key].username === name) {
      match = key;
    }
  }
  if (!match && ftapi.users[name]) match = name;
  return match;
};

/**
 * Grab (copy) the currently-playing song into the user's queue.
 */
firetable.actions.grab = function () {
  if (firetable.song.cid !== 0) {
    var title = firetable.utilities.decodeEntities(firetable.song.artist + " - " + firetable.song.title);
    var isSC = firetable.song.type == MEDIA_SOUNDCLOUD;
    firetable.actions.queueTrack(firetable.song.cid, title, firetable.song.type, true, {
      url: isSC ? firetable.utilities.soundCloudPageUrl(firetable.song.url) : '',
      img: isSC && /^https:\/\//.test(firetable.song.image || '') ? firetable.song.image : ''
    });
  }
};

/**
 * Unban a user by UID.
 * @param {string} userid
 */
firetable.actions.unban = function (userid) {
  ftapi.actions.unbanUser(userid);
};

// ─── Logged-out room preview ─────────────────────────────────────────────────

/**
 * "N people here now" with their avatars and who's DJing, above the sign-up
 * form, so visitors see the room is alive before joining (#9).
 */
firetable.ui.renderRoomPulse = function () {
  var el = document.getElementById("roomPulse");
  firetable.ui.renderRoomPeople(!!el);
  if (!el) return;
  var people = [];
  for (var uid in ftapi.users || {}) {
    if (ftapi.users.hasOwnProperty(uid) && !ftapi.users[uid].hostbot) {
      people.push({ id: uid, name: ftapi.users[uid].username || uid });
    }
  }
  var djs = [];
  for (var k in firetable.tableData || {}) {
    if (firetable.tableData.hasOwnProperty(k) && firetable.tableData[k]) djs.push(firetable.tableData[k].name);
  }
  el.textContent = "";
  if (!people.length) return;
  var faces = document.createElement("div");
  faces.className = "pulse-faces";
  faces.setAttribute("aria-hidden", "true");
  people.slice(0, 8).forEach(function (u) {
    var face = document.createElement("span");
    face.className = "ft-avatar";
    face.style.backgroundImage = "url(" + firetable.utilities.avatarURL(u.id, u.name, "40x40") + ")";
    face.title = u.name;
    faces.appendChild(face);
  });
  var text = firetable.utilities.pluralize(people.length, "person", "people") + " here now";
  var heard = firetable.audience && firetable.audience.data();
  if (heard && heard.stream && heard.stream.listeners) text += " · " + heard.stream.listeners + " on the radio";
  if (djs.length) text += " · DJing: " + djs.join(", ");
  var line = document.createElement("span");
  line.className = "pulse-text";
  line.textContent = text;
  el.append(faces, line);
};

/** One person in a visitor's list of who's here (their role and DJ tag beside the name). */
function roomPersonRow(id, name, u, dj) {
  var esc = firetable.utilities.htmlEscape;
  var role = u.hostbot ? ["smart_toy", "Room bot"] : u.supermod ? ["local_police", "Supermod"] : u.mod ? ["shield", "Mod"] : null;
  return '<li class="pe-row' + (dj ? " is-dj" : "") + (u.idle && u.idle.isIdle && !u.hostbot ? " is-idle" : "") + '">' +
    '<span class="ft-avatar" aria-hidden="true" style="background-image:url(' + esc(firetable.utilities.avatarURL(id, name)) + ')"></span>' +
    '<span class="pe-name">' + esc(name) + '</span>' +
    (role ? '<span class="material-symbols-filled pe-role" role="img" title="' + role[1] + '" aria-label="' + role[1] + '">' + role[0] + '</span>' : '') +
    (dj ? '<span class="pe-tag">DJ</span>' : '') +
    '</li>';
}

/**
 * Who is in the room, for a visitor on a wide screen: the left column of Live
 * is the members' people list, and a visitor's was empty. Names only, nothing
 * to press: DJs first, then the rest, the bot last.
 * @param {boolean} visitor - false empties it (a member has the real list)
 */
firetable.ui.renderRoomPeople = function (visitor) {
  var el = document.getElementById("pe-here");
  if (!el) return;
  el.textContent = "";
  if (!visitor) return;
  var users = ftapi.users || {};
  var seen = {};
  var rows = [];
  var add = function (id, name, dj) {
    if (!id || seen[id]) return;
    seen[id] = true;
    var u = users[id] || {};
    rows.push({ bot: !!u.hostbot, html: roomPersonRow(id, name, u, dj) });
  };
  for (var k in firetable.tableData || {}) {
    var dj = firetable.tableData.hasOwnProperty(k) && firetable.tableData[k];
    if (dj) add(dj.id, dj.name, true);
  }
  Object.keys(users)
    .map(function (id) { return { id: id, name: users[id].username || id }; })
    .sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; })
    .forEach(function (u) { add(u.id, u.name, false); });
  // the radio's listeners by country and the guests (js/audience.js), under the members
  var elsewhere = firetable.audience ? firetable.audience.html("pe") : "";
  if (!rows.length && !elsewhere) return;
  rows.sort(function (a, b) { return a.bot - b.bot; }); // stable: the bot goes last
  var count = rows.filter(function (r) { return !r.bot; }).length;
  el.innerHTML = (rows.length ? '<h2 class="pe-head">In the room <span class="pe-count">' + count + '</span></h2>' +
    '<ul class="pe-list">' + rows.map(function (r) { return r.html; }).join("") + '</ul>' : '') +
    (elsewhere ? '<div class="pe-audience">' + elsewhere + '</div>' : '') +
    '<p class="pe-foot">Members chat with the room and take a turn on the decks.</p>';
  if (elsewhere) firetable.audience.emojify(el);
};

// ─── User Event Binding ──────────────────────────────────────────────────────

/**
 * Set up the ftapi user-related event handlers.
 * Called once from firetable.ui.init().
 */
firetable.ui.setupUserEvents = function () {

  // guests and the radio's listeners by country, beside the members (js/audience.js)
  firetable.audience.start();

  // the members' list itself: DJs first, then everyone else (js/people.js)
  firetable.people.start();

  // Several updates can land at once (presence, idle, blocks): follow them
  // at most once per frame, with the latest data.
  ftapi.events.on("usersChanged", firetable.utilities.oncePerFrame(function (okdata) {
    var me = ftapi.uid && ftapi.users[ftapi.uid];
    // your face follows your name
    if (me && me.username) firetable.ui.headerFace(me.username);
    // a supermod's tools
    if (me && me.supermod) firetable.ui.showSupermodTools();
    firetable.debug && console.log('users:', okdata);
    firetable.ui.renderRoomPulse();
  }));
};
