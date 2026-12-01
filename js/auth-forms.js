/**
 * auth-forms.js — joining and logging in: the sign-in dialog (#joinBox) and
 * its forms, Sign in with Google, and the first visit's "Pick a username".
 *
 * - The sign-in dialog: Join / Log in from anywhere (openAuth), its tabs,
 *   show password, checks as you type, and the three forms' submits
 *   (loginEventsInit / loginEventsDestroy)
 * - Friendly words for Firebase Auth's errors (authErrorMessage)
 * - Sign in with Google (#128): its button, and a redirect's error
 * - A new Google account picks the name people see (#pickNameBox)
 *
 * What happens once someone is in (loggedIn, logOut) is js/users.js.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js (formMessage,
 *   toast), users.js (headerFace)
 */

firetable.actions = firetable.actions || {};
firetable.ui = firetable.ui || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  /** Someone has signed in on this device before: open on Log in next time. */
  var AUTH_KNOWN_KEY = "ft-has-account";
  var authNote = null; // a line for this opening (Discover: your crate comes with you)
  var authEvents = null; // the sign-in forms' listeners, taken off together

  /** Listen on `root` for events from inside it that match `sel` (not root itself). */
  function delegate(root, type, sel, fn, opts) {
    root.addEventListener(type, function (e) {
      var hit = e.target.closest && e.target.closest(sel);
      if (hit && hit !== root && root.contains(hit)) fn.call(hit, e);
    }, opts);
  }

  var shown = function (el) { return el.getClientRects().length > 0; };
  var val = function (id) { var el = byId(id); return el ? el.value : ""; };
  var focus = function (id) { var el = byId(id); if (el) el.focus(); };

  /** The room's name, for "Join …". */
  function roomTitle() {
    return (typeof ftconfigs !== "undefined" && (ftconfigs.roomNameShort || ftconfigs.roomName)) || "the room";
  }

  /** What a username's rules say about it, in words ("" when it's fine). */
  function nameProblem(check) {
    return check.valid ? "" : /long/.test(check.reason) ? "Up to 22 characters." : "Only letters, numbers and underscores.";
  }

  // ─── Firebase Auth's errors, in words ─────────────────────────────────────

  var AUTH_ERRORS = [
    [["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password", "auth/user-not-found"],
      "That email and password don't match. Check them, or reset your password."],
    [["auth/invalid-email", "auth/missing-email"], "That doesn't look like a valid email address."],
    [["auth/missing-password"], "Enter your password."],
    [["auth/email-already-in-use"], "That email already has an account. Try logging in, or reset your password."],
    [["auth/weak-password", "auth/password-does-not-meet-requirements"], "Choose a stronger password (at least 6 characters)."],
    [["auth/user-disabled"], "This account has been disabled."],
    [["auth/too-many-requests"], "Too many attempts. Wait a few minutes and try again."],
    [["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"], ""],
    [["auth/account-exists-with-different-credential"], "That email already has an account here. Log in with your email and password instead."],
    [["auth/operation-not-allowed"], "That sign-in option isn't turned on for this site yet."],
    [["auth/unauthorized-domain"], "Signing in with that service isn't set up for this web address yet."],
    [["auth/network-request-failed"], "Couldn't reach the server. Check your connection and try again."],
    [["auth/requires-recent-login"], "For your safety, log out and back in, then try again."],
    [["auth/no-current-user"], "You're not signed in any more. Log in and try again."]
  ];

  /**
   * Turn a Firebase Auth error (or a plain message string) into friendly text.
   * Sign-in failures share one message so the form never reveals whether an
   * email address has an account. An error it doesn't know still says what
   * failed (`doing`: "log in", "send the reset link"...) and Firebase's code.
   * @param {Object|string} error
   * @param {string} [doing] - what was being done, after "Couldn't"
   * @returns {string}
   */
  firetable.ui.authErrorMessage = function (error, doing) {
    if (!error) return "Couldn't " + (doing || "finish that") + ". Check your connection and try again.";
    if (typeof error === "string") return error;
    for (var i = 0; i < AUTH_ERRORS.length; i++) {
      if (AUTH_ERRORS[i][0].indexOf(error.code) !== -1) return AUTH_ERRORS[i][1];
    }
    return "Couldn't " + (doing || "finish that") + " (" + (error.code || error.message || "no reason given") + "). Check your connection and try again.";
  };

  // ─── Sign in with Google (#128) ─────────────────────────────────────────────

  /** Providers this site has turned on (ftconfigs.signInProviders). */
  firetable.utilities.signInProviders = function () {
    var list = (typeof ftconfigs !== "undefined" && ftconfigs.signInProviders) || [];
    return (Array.isArray(list) ? list : []).filter(function (p) { return p === "google"; });
  };

  /** Show a button for each provider that's turned on. */
  firetable.ui.setupProviderSignIn = function () {
    var providers = firetable.utilities.signInProviders();
    var box = byId("oauthBox");
    if (!box) return;
    var msg = box.querySelector(".formMessage");
    var say = function (error) { if (msg) msg.textContent = firetable.ui.authErrorMessage(error, "sign in with Google"); };
    box.querySelectorAll(".oauthBttn").forEach(function (b) { b.hidden = providers.indexOf(b.getAttribute("data-provider")) === -1; });
    box.hidden = !providers.length;
    if (box._ftOauth) return; // bound once
    box._ftOauth = true;
    delegate(box, "click", ".oauthBttn", function () {
      if (msg) msg.textContent = "";
      firetable.ui._authIntent = "provider";
      ftapi.actions.logInWithProvider(this.getAttribute("data-provider"), function (error) {
        say(error);
        firetable.debug && console.log("provider sign-in error:", error);
      });
    });
    if (providers.length) {
      ftapi.actions.redirectSignInError().then(function (error) { if (error) say(error); });
    }
  };

  // ─── A new Google account: choose the name people see ───────────────────────

  /**
   * A suggested username from a provider's display name or email: letters,
   * numbers and underscores, up to 22 characters.
   * @param {firebase.User} user
   * @returns {string}
   */
  firetable.utilities.suggestUsername = function (user) {
    var base = String((user && (user.displayName || (user.email || "").split("@")[0])) || "")
      .normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, "_").replace(/[^0-9a-zA-Z_]/g, "").slice(0, 22);
    return base || "dj_" + Math.random().toString(36).slice(2, 8);
  };

  /** First visit with a new Google account: choose the name people see. */
  firetable.actions.promptForUsername = function () {
    var dlg = byId("pickNameBox"), field = byId("pickName");
    if (!dlg || !field || dlg.open) return;
    var suggestion = firetable.utilities.suggestUsername(firebase.app("firetable").auth().currentUser);
    field.value = suggestion;
    firetable.ui.formMessage("#pickNameForm", "");
    dlg.showModal();
    field.focus();
    field.select();
    // offer a free variant of the suggestion
    ftapi.lookup.usernameTaken(suggestion, function (taken) {
      if (taken && field.value === suggestion) field.value = suggestion.slice(0, 18) + "_" + Math.floor(100 + Math.random() * 900);
    });
  };

  /** Your new name is saved: the header's face follows it. */
  function namePicked(dlg, name) {
    ftapi.uname = name;
    firetable.ui.headerFace(name);
    dlg.close();
    firetable.ui.toast("Welcome, " + name + "!", "success");
  }

  firetable.ui.setupPickName = function () {
    var dlg = byId("pickNameBox"), form = byId("pickNameForm"), save = byId("pickNameSave");
    if (!dlg || !form) return;
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); }); // a name is required
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = val("pickName").trim();
      save.disabled = true;
      ftapi.lookup.usernameTaken(name, function (taken) {
        if (taken) {
          save.disabled = false;
          return firetable.ui.formMessage("#pickNameForm", "That name is taken. Try another.");
        }
        ftapi.actions.changeName(name, function (err) {
          save.disabled = false;
          if (err) return firetable.ui.formMessage("#pickNameForm", err);
          namePicked(dlg, name);
        });
      });
    });
    byId("pickNameLogout").addEventListener("click", function () {
      dlg.close();
      firetable.actions.logOut();
    });
  };

  // ─── The sign-in forms ──────────────────────────────────────────────────────

  /**
   * Show one of the sign-in forms: "create" (the default for new visitors),
   * "login" (for anyone who has signed in here before) or "reset".
   * @param {"create"|"login"|"reset"} which
   * @param {{focus?: boolean}} [opts]
   */
  firetable.ui.showAuth = function (which, opts) {
    opts = opts || {};
    if (which !== "login" && which !== "reset") which = "create";
    var panes = { create: "createscreen", login: "logscreen", reset: "resetscreen" };
    Object.keys(panes).forEach(function (k) { var p = byId(panes[k]); if (p) p.hidden = k !== which; });
    var tab = which === "reset" ? "login" : which;
    document.querySelectorAll("#authTabs [data-auth]").forEach(function (t) {
      var on = t.getAttribute("data-auth") === tab;
      t.classList.toggle("on", on);
      t.setAttribute("aria-selected", String(on));
    });
    // Google works for both, so they stay above Create and Log in
    var box = byId("authBox");
    if (box) box.setAttribute("data-auth", which);
    document.querySelectorAll("#authBox .formMessage").forEach(function (m) { m.textContent = ""; m.classList.remove("is-success"); });
    firetable.ui.titleAuth(which);
    var reset = byId("theAddress");
    if (which === "reset" && reset && !reset.value) reset.value = val("loginemail");
    if (opts.focus) {
      setTimeout(function () {
        var pane = byId(panes[which]);
        var first = pane && Array.prototype.find.call(pane.querySelectorAll("input"), shown);
        if (first) first.focus();
      }, 0);
    }
  };

  /** The form to open on: Log in for people who've signed in here before. */
  firetable.ui.authDefault = function () {
    try { return localStorage.getItem(AUTH_KNOWN_KEY) ? "login" : "create"; } catch (e) { return "create"; }
  };

  /** Remember that this device has an account, so the form opens on Log in. */
  firetable.ui.rememberAuth = function () {
    try { localStorage.setItem(AUTH_KNOWN_KEY, "1"); } catch (e) { /* private window */ }
  };

  /**
   * A note under a field: a hint, or what's wrong (marks the field invalid).
   * @param {Element|string} input - the field, or a selector for it
   * @param {string|null} [text] - null: the field's hint again
   * @param {"bad"|"good"} [state]
   */
  firetable.ui.fieldNote = function (input, text, state) {
    var el = typeof input === "string" ? document.querySelector(input) : input;
    if (!el) return;
    if (state === "bad") el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
    var note = byId(el.id + "Note");
    if (!note) return;
    note.textContent = text == null ? (note.getAttribute("data-hint") || "") : text;
    if (state) note.setAttribute("data-state", state);
    else note.removeAttribute("data-state");
  };

  /** A show-password button: the field beside it shows its text, or hides it again. */
  firetable.ui.togglePassword = function (btn) {
    var field = btn.parentElement && btn.parentElement.querySelector("input");
    if (!field) return;
    var show = field.type === "password";
    field.type = show ? "text" : "password";
    btn.textContent = show ? "visibility_off" : "visibility";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };

  /** A button shows it's working until the answer comes back (no label: back to its own). */
  firetable.ui.busyButton = function (btn, label) {
    if (!btn) return;
    btn.disabled = !!label;
    var text = label || btn.getAttribute("data-label");
    if (text) btn.textContent = text;
  };

  /** Every sign-in button back to its own words, ready. */
  firetable.ui.authIdle = function () {
    ["createAccountBttn", "loginBttn", "resetPassBttn"].forEach(function (id) { firetable.ui.busyButton(byId(id)); });
  };

  /** The tabs (and the arrow keys between them), and show password. */
  function bindAuthTabs(box, opts) {
    delegate(box, "click", "[data-auth]", function () {
      firetable.ui.showAuth(this.getAttribute("data-auth"), { focus: true });
    }, opts);
    delegate(box, "keydown", "#authTabs [role=tab]", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      var next = this.getAttribute("data-auth") === "create" ? "login" : "create";
      firetable.ui.showAuth(next);
      var tab = box.querySelector('#authTabs [data-auth="' + next + '"]');
      if (tab) tab.focus();
    }, opts);
    delegate(box, "click", ".showPass", function () { firetable.ui.togglePassword(this); }, opts);
  }

  /** Checks as you type: the name's rules and whether it's free, the password's length, the email. */
  function bindFieldChecks(box, opts) {
    var nameTimer = null, nameAsked = "";
    delegate(box, "input", "#newusername", function () {
      var input = this, name = input.value.trim();
      clearTimeout(nameTimer);
      if (!name) return firetable.ui.fieldNote(input, null);
      var problem = nameProblem(ftapi.utilities.validateUsername(name));
      if (problem) return firetable.ui.fieldNote(input, problem, "bad");
      firetable.ui.fieldNote(input, "Checking…");
      nameTimer = setTimeout(function () {
        nameAsked = name;
        ftapi.lookup.usernameTaken(name, function (taken) {
          if (nameAsked !== name || input.value.trim() !== name) return;
          if (taken) firetable.ui.fieldNote(input, name + " is taken. Try another.", "bad");
          else firetable.ui.fieldNote(input, name + " is free.", "good");
        });
      }, 350);
    }, opts);
    delegate(box, "input", "#newpass", function () {
      var n = this.value.length;
      firetable.ui.fieldNote(this, n && n < 6 ? (6 - n) + " more " + (6 - n === 1 ? "character" : "characters") : null, n >= 6 ? "good" : null);
    }, opts);
    // blur doesn't bubble: focusout does
    delegate(box, "focusout", "#newemail", function () {
      var v = this.value.trim(), bad = v && !EMAIL.test(v);
      firetable.ui.fieldNote(this, bad ? "That doesn't look like an email address." : "", bad ? "bad" : null);
    }, opts);
    delegate(box, "input", "#newemail", function () {
      if (this.getAttribute("aria-invalid")) firetable.ui.fieldNote(this, "");
    }, opts);
    delegate(box, "change", "#agreetoterms", function () {
      if (this.checked) byId("termsAgreement").removeAttribute("data-state");
    }, opts);
  }

  /** The form after signing out: passwords hidden, no notes or marks from last time. */
  function resetAuthForms(box) {
    firetable.ui.authIdle();
    box.querySelectorAll(".passField input").forEach(function (i) { i.type = "password"; });
    box.querySelectorAll(".showPass").forEach(function (b) {
      b.textContent = "visibility";
      b.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-label", "Show password");
    });
    box.querySelectorAll("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
    box.querySelectorAll(".fieldNote[data-state]").forEach(function (n) {
      n.removeAttribute("data-state");
      n.textContent = n.getAttribute("data-hint") || "";
    });
    var terms = byId("termsAgreement");
    if (terms) terms.removeAttribute("data-state");
  }

  /** Create account: every field checked first, the first that's wrong focused. */
  function submitCreate(e) {
    e.preventDefault();
    var email = val("newemail").trim(), pass = val("newpass"), username = val("newusername").trim();
    var first = null;
    var bad = function (id, text) { firetable.ui.fieldNote("#" + id, text, "bad"); first = first || id; };
    if (!EMAIL.test(email)) bad("newemail", email ? "That doesn't look like an email address." : "Enter your email.");
    var problem = username ? nameProblem(ftapi.utilities.validateUsername(username)) : "Choose the name people see in the room.";
    if (problem) bad("newusername", problem);
    if (pass.length < 6) bad("newpass", "At least 6 characters.");
    if (first) {
      firetable.ui.formMessage("#createAccountFormShell", "");
      return focus(first);
    }
    if (!byId("agreetoterms").checked) {
      byId("termsAgreement").setAttribute("data-state", "bad");
      return firetable.ui.formMessage("#createAccountFormShell", "Tick the box to agree to the Terms of Service and Privacy Policy.");
    }
    firetable.ui.busyButton(byId("createAccountBttn"), "Creating your account…");
    firetable.actions.signUp(email, pass, username);
  }

  function submitLogin(e) {
    e.preventDefault();
    var email = val("loginemail").trim(), pass = val("loginpass");
    if (!email || !pass) {
      firetable.ui.formMessage("#loginFormShell", !email ? "Enter your email." : "Enter your password.");
      return focus(!email ? "loginemail" : "loginpass");
    }
    firetable.ui.busyButton(byId("loginBttn"), "Logging in…");
    firetable.actions.logIn(email, pass);
  }

  function submitReset(e) {
    e.preventDefault();
    var email = val("theAddress").trim();
    if (!email) {
      firetable.ui.formMessage("#resetPasswordFormShell", "Enter the email you joined with.");
      return focus("theAddress");
    }
    // Success shows right away; a real error (bad address, rate limit,
    // network) replaces it. "No such user" keeps the success message so the
    // form doesn't reveal which emails have accounts.
    firetable.ui.formMessage("#resetPasswordFormShell", "If " + email + " has an account, a reset link is on its way. Check your inbox.", "success");
    ftapi.actions.resetPassword(email, function (error) {
      if (error && error.code === "auth/user-not-found") return;
      firetable.ui.formMessage("#resetPasswordFormShell", firetable.ui.authErrorMessage(error, "send the reset link"));
      firetable.debug && console.log("send pass reset error:", error);
    });
  }

  /**
   * Bind the sign-in forms: tabs, show password, checks as you type, and
   * submit (the button or Enter). Binding again first takes the last
   * binding off.
   */
  firetable.ui.loginEventsInit = function () {
    var box = byId("authBox");
    firetable.ui.loginEventsDestroy();
    if (!box) return;
    authEvents = new AbortController();
    var opts = { signal: authEvents.signal };
    firetable.ui.showAuth(firetable.ui.authDefault());
    bindAuthTabs(box, opts);
    bindFieldChecks(box, opts);
    resetAuthForms(box);
    delegate(box, "submit", "#createAccountFormShell", submitCreate, opts);
    delegate(box, "submit", "#loginFormShell", submitLogin, opts);
    delegate(box, "submit", "#resetPasswordFormShell", submitReset, opts);
  };

  /** Unbind the sign-in forms (once signed in). */
  firetable.ui.loginEventsDestroy = function () {
    if (authEvents) authEvents.abort();
    authEvents = null;
  };

  // ─── Join or log in from anywhere (#joinBox) ────────────────────────────────
  // The site's one sign-in form lives in this dialog. Every "Join" and "Log in"
  // opens it: the header's button, the You tab, Live's welcome and locked tabs,
  // Discover's crate, chat and Fire.

  /**
   * Open the sign-in form in a dialog, over whatever page is showing.
   * @param {"create"|"login"|"reset"|"auto"} [which="auto"] auto: Log in on a
   *   device that has signed in before, Create account otherwise
   * @param {{note?: string}} [opts]
   */
  firetable.ui.openAuth = function (which, opts) {
    opts = opts || {};
    var dlg = byId("joinBox");
    if (!dlg || ftapi.uid) return; // signed in: nothing to open
    if (!which || which === "auto") which = firetable.ui.authDefault();
    authNote = opts.note || null;
    if (!dlg.open) dlg.showModal();
    firetable.ui.showAuth(which, { focus: true });
  };

  /** Close the sign-in dialog. */
  firetable.ui.closeAuth = function () {
    var dlg = byId("joinBox");
    if (dlg && dlg.open) dlg.close();
  };

  /** The dialog's title and note follow the form that's showing. */
  firetable.ui.titleAuth = function (which) {
    if (!byId("joinBox")) return;
    var title = byId("joinTitle"), note = byId("au-note");
    if (title) title.textContent = which === "create" ? "Join " + roomTitle() : which === "reset" ? "Reset your password" : "Log in to " + roomTitle();
    if (note) {
      note.textContent = authNote || (which === "create"
        ? "Members chat, save playlists, grab trading cards and take a turn on the decks."
        : which === "login" ? "Log in to chat, play your playlists and take a turn on the decks." : "");
    }
  };

  /** The header's button says Log in to people who've signed in here before (its tooltip says what its name says). */
  firetable.ui.labelSignIn = function () {
    var known = firetable.ui.authDefault() === "login", btn = byId("nav-signin"), label = byId("nav-signinLabel");
    if (label) label.textContent = known ? "Log in" : "Join";
    if (btn) { btn.setAttribute("aria-label", known ? "Log in or join" : "Join or log in"); btn.title = btn.getAttribute("aria-label"); }
  };

  /** Every [data-auth-open] on the site opens the sign-in dialog; closing it forgets this opening's note. */
  firetable.ui.setupAuthOpeners = function () {
    document.addEventListener("click", function (e) {
      var opener = e.target.closest && e.target.closest("[data-auth-open]");
      if (!opener) return;
      e.preventDefault();
      firetable.ui.openAuth(opener.getAttribute("data-auth-open"));
    });
    firetable.ui.labelSignIn();
    var dlg = byId("joinBox");
    if (dlg) dlg.addEventListener("close", function () { authNote = null; });
  };
})();
