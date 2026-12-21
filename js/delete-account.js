/**
 * delete-account.js — Delete my account (your account dialog, Account tab).
 *
 * Loaded the first time its button is pressed (js/account.js). It says what
 * goes and what stays, asks for the password (or Google's sign-in) again, and
 * then: the hostbot is asked to clear what the database holds
 * (deleteRequests/<uid>, its lib/goodbye.js), and the sign-in is deleted,
 * which only the member's own browser can do. If that fails, the request is
 * taken back and nothing is lost.
 *
 * Depends on: firetable.js (ftapi), ft-account.js (accountInfo,
 *   reauthenticate), auth-forms.js (authErrorMessage, busyButton),
 *   ui.js (formMessage), constants.js (STORAGE)
 */
(function () {
  "use strict";
  var byId = function (id) { return document.getElementById(id); };
  var FORM = "#ac-deleteForm";
  // its few styles come with it: the site's own sheet loads on every visit (tools/size-budget.json)
  var sheet = new CSSStyleSheet();
  sheet.replaceSync("#ac-deleteForm[hidden], #ac-deleteOpen[hidden], #accountSettingsTabs[hidden] { display: none; }" +
    ".ac-deleteList { display: grid; gap: var(--pad2); margin: 0; padding: 0; list-style: none; font-size: var(--fs-title); }" +
    ".ac-deleteList b { color: var(--color-text-light); }" +
    ".ac-gone p { margin: 0 0 var(--pad3); }");
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);

  var auth = function () { return firebase.app("firetable").auth(); };

  /** Prove it's you: your password, or Google's sign-in again. */
  function proveIt(password) {
    if (password !== null) return ftapi.actions.reauthenticate(password);
    return auth().currentUser.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
  }

  /** What this device keeps of the account (its look and volume stay). */
  function forgetDevice() {
    try {
      ["ft-has-account", STORAGE.lastfmSession, STORAGE.pushMentions, STORAGE.pushDevice, STORAGE.ttAvatar, STORAGE.ttLaptop, STORAGE.avatarStyle]
        .forEach(function (key) { localStorage.removeItem(key); });
      Object.keys(localStorage).forEach(function (key) { if (key.indexOf(STORAGE.listCounts) === 0) localStorage.removeItem(key); });
    } catch (e) { /* storage blocked: nothing kept */ }
  }

  /**
   * Delete the account that's signed in.
   * @param {string|null} password - null for a Google account
   * @returns {Promise} rejects with nothing deleted; error.asked: the hostbot couldn't be asked
   */
  ftapi.actions.deleteAccount = function (password) {
    return proveIt(password).then(function () {
      var user = auth().currentUser;
      var request = ftapi.db().ref("deleteRequests/" + user.uid);
      return request.set(firebase.database.ServerValue.TIMESTAMP).then(function () {
        return user.delete().catch(function (error) {
          return request.remove().then(function () { throw error; }, function () { throw error; });
        });
      }, function (error) { throw { asked: false, code: error && error.code }; });
    }).then(forgetDevice);
  };

  /** Why it didn't work, in words. */
  function why(error) {
    if (error && error.asked === false) return "Your account couldn't be deleted just now, so nothing was. Try again later, or write to us: the address is in the Privacy Policy.";
    if (error && /invalid-credential|invalid-login-credentials|wrong-password/.test(error.code || "")) return "That password isn't right.";
    if (error && error.code === "auth/user-mismatch") return "That's another Google account. Choose the one you sign in here with.";
    if (error && /popup-blocked|operation-not-supported/.test(error.code || "")) return "Google's window couldn't open here. Open the site in your browser and try there.";
    return firetable.ui.authErrorMessage(error, "delete your account");
  }

  /** It's done: the dialog says so, and closing it starts the site afresh, signed out. */
  function done() {
    var dlg = byId("accountSettingsBox"), tab = byId("account-tab");
    byId("accountSettingsTabs").hidden = true;
    tab.innerHTML = '<section class="ac-section ac-gone" role="status"><h3 class="ac-label">Your account is deleted</h3>' +
      "<p>Your playlists, listening stats and the rest are being cleared now. The public pages drop your name within a day or two.</p>" +
      '<p>Thanks for the songs.</p><div class="ac-actions"><button type="button" class="butt darkbutt" id="ac-goneClose">Close</button></div></section>';
    var leave = function () { location.replace(location.pathname); };
    byId("ac-goneClose").addEventListener("click", leave);
    dlg.addEventListener("close", leave);
    byId("ac-goneClose").focus();
  }

  function submit(e) {
    e.preventDefault();
    var pass = byId("ac-deletePass"), go = byId("ac-deleteGo");
    firetable.ui.formMessage(FORM, "");
    if (pass && !pass.value) {
      firetable.ui.formMessage(FORM, "Enter your password.");
      return pass.focus();
    }
    firetable.ui.busyButton(go, "Deleting…");
    ftapi.actions.deleteAccount(pass ? pass.value : null).then(done, function (error) {
      firetable.ui.busyButton(go);
      if (pass) pass.value = "";
      if (error && /popup-closed|cancelled-popup/.test(error.code || "")) return; // they changed their mind
      firetable.ui.formMessage(FORM, why(error));
    });
  }

  var PASS = '<div class="field"><label for="ac-deletePass">Your password</label><span class="passField"><input type="password" id="ac-deletePass" autocomplete="current-password" />' +
    '<button type="button" class="showPass material-symbols-outlined" aria-label="Show password" aria-pressed="false">visibility</button></span></div>';

  function html(hasPassword) {
    return '<ul class="ac-deleteList">' +
      "<li><b>Goes for good:</b> your profile, playlists, listening stats, wish list, trades and messages. To keep a playlist, export it first (Library, a playlist's menu).</li>" +
      "<li><b>Stays, without your name:</b> the songs you played. Cards you own go back to the room, and cards of your songs say “A former DJ”.</li>" +
      "<li><b>Your username stays taken,</b> so nobody else can be you. You couldn't use it again either.</li></ul>" +
      (hasPassword ? PASS : '<p class="fieldNote">Google asks you to sign in again first, to be sure it\'s you.</p>') +
      '<div class="formMessage" role="alert"></div>' +
      '<div class="ac-actions"><button type="submit" class="butt redbutt" id="ac-deleteGo" data-label="Delete my account for good">Delete my account for good</button>' +
      '<button type="button" class="linkButton" id="ac-deleteCancel">Keep my account</button></div>';
  }

  /** Show the form in place of its button, or put it away. */
  firetable.ui.deleteAccountForm = function (open) {
    var form = byId("ac-deleteForm"), btn = byId("ac-deleteOpen");
    var info = ftapi.actions.accountInfo();
    if (!form || (open && !info)) return;
    form.innerHTML = open ? html(info.providers.indexOf("password") !== -1) : "";
    form.hidden = !open;
    btn.hidden = open;
    if (!open) return btn.focus();
    form.onsubmit = submit;
    byId("ac-deleteCancel").addEventListener("click", function () { firetable.ui.deleteAccountForm(false); });
    (byId("ac-deletePass") || byId("ac-deleteCancel")).focus();
    byId("ac-deleteGo").scrollIntoView({ block: "nearest" });
  };

  // signed out, or another account: not left open
  ftapi.events.on("loggedOut", function () { if (!byId("ac-goneClose")) firetable.ui.deleteAccountForm(false); });
})();
