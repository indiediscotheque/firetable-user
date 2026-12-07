/**
 * ft-account.js — signing in and out, and the account, as ftapi.actions
 * (js/firetable.js): email and password or a provider's sign-in, resetting
 * and changing the password or email, and signing up with a username.
 *
 * Depends on: firetable.js (ftapi)
 */
Object.assign(ftapi.actions, {
  logOut: function() {
    if (!ftapi.uid) return;
    var me = ftapi.db().ref("users/" + ftapi.uid);
    ftapi.markClosed(); // signing out is leaving, like closing the browser
    // Let go of the account before saying you're offline: the people list
    // answers that write at once, and while it still saw you signed in it
    // marked you online again (and cleared "closed", so the bot kept a DJ's
    // seat as if the connection had only dropped)
    ftapi.detachSession();
    ftapi.uid = null;
    ftapi.loggedIn = false;
    me.child("offlineAt").set(firebase.database.ServerValue.TIMESTAMP).catch(function() {});
    me.child("status").set(false);
    ftapi.events.emit("loggedOut");
    firebase.app("firetable").auth().signOut();
  },
  logIn: function(email, password, errorCallback) {
    ftapi.nameChangeAfterSignUp = null; // a failed sign-up must not rename this account
    firebase.app("firetable").auth().signInWithEmailAndPassword(email, password).catch(function(error) {
      return errorCallback(error);
    });
  },
  /**
   * Sign in (or sign up) with Google. Uses a popup, or a full-page redirect
   * where popups can't open (blocked, or an installed web app).
   * @param {"google"} name
   * @param {Function} errorCallback - (error)
   */
  logInWithProvider: function(name, errorCallback) {
    ftapi.nameChangeAfterSignUp = null;
    var provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    var auth = firebase.app("firetable").auth();
    var standalone = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
    if (standalone) return auth.signInWithRedirect(provider).catch(errorCallback);
    auth.signInWithPopup(provider).catch(function(error) {
      if (error && (error.code === "auth/popup-blocked" || error.code === "auth/operation-not-supported-in-environment")) {
        return auth.signInWithRedirect(provider).catch(errorCallback);
      }
      return errorCallback(error);
    });
  },
  /** Errors from a redirect sign-in that came back to this page (resolves null if none). */
  redirectSignInError: function() {
    return firebase.app("firetable").auth().getRedirectResult().then(function() { return null; }, function(error) { return error; });
  },
  resetPassword: function(email, errorCallback) {
    firebase.app("firetable").auth().sendPasswordResetEmail(email).catch(function(error) {
      return errorCallback(error);
    });
  },
  /**
   * Who's signed in: their email and how they sign in.
   * @returns {{email: string, providers: string[]}|null} providers: "password", "google.com"
   */
  accountInfo: function() {
    var user = firebase.app("firetable").auth().currentUser;
    if (!user) return null;
    return {
      email: user.email || "",
      providers: (user.providerData || []).map(function(p) { return p && p.providerId; }).filter(Boolean)
    };
  },
  /** Prove it's you again (changing a password or email needs a fresh sign-in). */
  reauthenticate: function(password) {
    var user = firebase.app("firetable").auth().currentUser;
    if (!user || !user.email) return Promise.reject({ code: "auth/no-current-user" });
    return user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, password));
  },
  /**
   * Change the password of an email account.
   * @returns {Promise} rejects with a Firebase Auth error
   */
  changePassword: function(currentPassword, newPassword) {
    return ftapi.actions.reauthenticate(currentPassword).then(function() {
      return firebase.app("firetable").auth().currentUser.updatePassword(newPassword);
    });
  },
  /**
   * Change an email account's address: sends a link to the new address, and
   * the address changes when it's opened.
   * @returns {Promise} rejects with a Firebase Auth error
   */
  changeEmail: function(newEmail, password) {
    return ftapi.actions.reauthenticate(password).then(function() {
      return firebase.app("firetable").auth().currentUser.verifyBeforeUpdateEmail(newEmail);
    });
  },
  signUp: function(email, password, username, errorCallback) {
    var validateName = ftapi.utilities.validateUsername(username);
    if (!validateName.valid) {
      return errorCallback(validateName.reason);
    }
    ftapi.lookup.usernameTaken(username, function(taken) {
      if (taken) {
        return errorCallback("This username is not available.");
      } else {
        ftapi.nameChangeAfterSignUp = {
          username: username
        };
        firebase.app("firetable").auth().createUserWithEmailAndPassword(email, password).catch(function(error) {
          ftapi.nameChangeAfterSignUp = null;
          return errorCallback(error);
        });
      }
    })
  }
});
