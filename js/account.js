/**
 * account.js — your account: the menu under the header avatar, and the
 * Profile · Account · Settings · Mod dialog (#accountSettingsBox).
 *
 * - The menu: your name and email, its items, arrow keys between them
 * - The dialog's tabs (arrow keys move between them)
 * - Profile: change your username (the avatar beside the box previews it)
 * - Account: how you sign in, member since, change password or email, delete
 *   the account (js/delete-account.js)
 * - Mod (supermods): suspend an account, in two steps
 * - Signed out: nothing of the last account stays in the forms or the menu
 *
 * Loaded once you're signed in (js/lazy.js): a visitor has no account to
 * show. Until then firetable.ui.openAccount is lazy.js's stand-in, which
 * loads it first.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), ui.js (formMessage,
 *   positionPopover), helpers.js (avatarURL), auth-forms.js (authErrorMessage,
 *   fieldNote, togglePassword, busyButton), users.js (headerFace,
 *   hideAccountMenu)
 */

firetable.ui = firetable.ui || {};

(function () {
  var byId = function (id) { return document.getElementById(id); };
  var all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var text = function (id, value) { var el = byId(id); if (el) el.textContent = value; return el; };
  var shown = function (el) { return el.getClientRects().length > 0; };
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /** Open the account dialog on a tab (profile-tab, account-tab, settings-tab, mod-tab). */
  firetable.ui.openAccount = function (tab) {
    var dlg = byId("accountSettingsBox");
    if (!dlg || !ftapi.uid) return;
    tab = tab || "profile-tab";
    all("#accountSettingsTabs .tab").forEach(function (t) {
      var on = t.getAttribute("data-tab") === tab;
      t.classList.toggle("on", on);
      t.setAttribute("aria-selected", String(on));
      t.setAttribute("tabindex", on ? "0" : "-1");
    });
    all("#accountSettingsBox .tabPanel").forEach(function (p) { p.classList.toggle("active", p.id === tab); });
    firetable.ui.fillAccount();
    if (firetable.ui.updateUsernamePreview) firetable.ui.updateUsernamePreview();
    if (firetable.ui.fillBouletFace) firetable.ui.fillBouletFace();
    if (!dlg.open) dlg.showModal();
  };

  /** How someone signs in, in words. */
  function signInMethod(info) {
    var p = (info && info.providers) || [];
    var names = [];
    if (p.indexOf("google.com") !== -1) names.push("Google");
    if (p.indexOf("password") !== -1) names.push("Email and password");
    return names.join(", ") || "Email and password";
  }

  /** "Member since …", read once per account. */
  function fillSince() {
    var askedFor = ftapi.uid;
    if (firetable.ui._sinceFor === askedFor) return;
    firetable.ui._sinceFor = askedFor;
    text("ac-since", "");
    ftapi.db().ref("users/" + askedFor + "/joined").once("value").then(function (snap) {
      var when = snap.val();
      if (ftapi.uid !== askedFor || !when) return;
      text("ac-since", "Member since " + new Date(when).toLocaleDateString(undefined, { month: "long", year: "numeric" }));
    }).catch(function () { /* older rules: no date */ });
  }

  /** Your name, email, sign-in and join date, wherever they show. */
  firetable.ui.fillAccount = function () {
    if (!ftapi.uid) return;
    var me = (ftapi.users && ftapi.users[ftapi.uid]) || {};
    var name = me.username || (ftapi.uname !== ftapi.uid ? ftapi.uname : "") || "You";
    var info = ftapi.actions.accountInfo ? ftapi.actions.accountInfo() : null;
    var email = (info && info.email) || "";
    var hasPassword = !info || info.providers.indexOf("password") !== -1;
    text("nav-acctName", name);
    text("ac-name", name);
    var navEmail = text("nav-acctEmail", email);
    if (navEmail) navEmail.hidden = !email;
    var face = byId("nav-acctAvatar");
    if (face) face.style.backgroundImage = "url(" + firetable.utilities.avatarURL(ftapi.uid, name) + ")";
    text("ac-email", email || "Not shared");
    var user = byId("ac-passUser");
    if (user) user.value = email;
    text("ac-method", signInMethod(info));
    all("#account-tab .ac-emailOnly").forEach(function (el) { el.hidden = !hasPassword; });
    var note = text("ac-providerNote", hasPassword ? "" : "You sign in with " + signInMethod(info) + ", so your password and email are managed there.");
    if (note) note.hidden = hasPassword;
    fillSince();
  };

  // ── The menu under the header avatar ──

  function setupMenu() {
    var menu = byId("nav-accountMenu"), btn = byId("loggedInUser");
    if (!menu || !btn) return;
    menu.addEventListener("beforetoggle", function (e) {
      if (e.newState !== "open") return;
      if (!ftapi.uid) { e.preventDefault(); return; }
      firetable.ui.fillAccount();
      menu.style.visibility = "hidden"; // until it's placed under the avatar
    });
    menu.addEventListener("toggle", function (e) {
      var open = e.newState === "open";
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (!open) return;
      firetable.ui.positionPopover(btn, menu, byId("nav-accountArrow"), "bottom-end").then(function () {
        var first = menu.querySelector('[role^="menuitem"]:not([hidden])');
        if (first) first.focus();
      });
    });
    menu.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      var items = Array.prototype.slice.call(menu.querySelectorAll('[role^="menuitem"]:not([hidden])'));
      if (!items.length) return;
      var i = items.indexOf(document.activeElement);
      i = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : i + (e.key === "ArrowDown" ? 1 : -1);
      items[(i + items.length) % items.length].focus();
    });
    menu.addEventListener("click", function (e) {
      var item = e.target.closest("[data-acct], .showInstallGuide");
      if (!item || !menu.contains(item)) return;
      firetable.ui.hideAccountMenu();
      if (item.hasAttribute("data-acct")) firetable.ui.openAccount(item.getAttribute("data-acct"));
    });
    var out = byId("nav-logout");
    if (out) {
      out.addEventListener("click", function () {
        firetable.ui.hideAccountMenu();
        firetable.actions.logOut();
      });
    }
  }

  /** The account dialog's tabs: arrow keys move between them. */
  function setupTabKeys() {
    var tabs = byId("accountSettingsTabs");
    if (!tabs) return;
    tabs.addEventListener("keydown", function (e) {
      var tab = e.target.closest(".tab");
      if (!tab || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
      e.preventDefault();
      var list = all("#accountSettingsTabs .tab").filter(shown);
      var i = list.indexOf(tab) + (e.key === "ArrowRight" ? 1 : -1);
      var next = list[(i + list.length) % list.length];
      firetable.ui.openAccount(next.getAttribute("data-tab"));
      next.focus();
    });
  }

  /** A wrong current password says so; anything else as authErrorMessage puts it. */
  function wrongPass(error, doing) {
    return error && /invalid-credential|invalid-login-credentials|wrong-password/.test(error.code || "")
      ? "That password isn't right." : firetable.ui.authErrorMessage(error, doing);
  }

  /** What's wrong with a new password, with its field to focus ("" when it's fine). */
  function passProblem(cur, next) {
    if (!cur) return ["ac-curPass", "Enter your current password."];
    if (next.length < 6) return ["ac-newPass", "At least 6 characters."];
    if (next === cur) return ["ac-newPass", "That's the password you have now."];
    return null;
  }

  function submitPassword(e) {
    e.preventDefault();
    var cur = byId("ac-curPass"), next = byId("ac-newPass"), save = byId("ac-savePass");
    firetable.ui.formMessage("#ac-passForm", "");
    var problem = passProblem(cur.value, next.value);
    if (problem) {
      if (problem[0] === "ac-curPass") firetable.ui.formMessage("#ac-passForm", problem[1]);
      else firetable.ui.fieldNote(next, problem[1], "bad");
      return byId(problem[0]).focus();
    }
    firetable.ui.busyButton(save, "Changing…");
    ftapi.actions.changePassword(cur.value, next.value).then(function () {
      firetable.ui.busyButton(save);
      [cur, next].forEach(function (f) { f.value = ""; f.type = "password"; });
      firetable.ui.fieldNote(next);
      firetable.ui.formMessage("#ac-passForm", "Your password is changed.", "success");
    }, function (error) {
      firetable.ui.busyButton(save);
      cur.value = "";
      firetable.ui.formMessage("#ac-passForm", wrongPass(error, "change your password"));
    });
  }

  /** What's wrong with a new email, with its field to focus (null when it's fine). */
  function emailProblem(email, pass, info) {
    if (!EMAIL.test(email)) return ["ac-newEmail", email ? "That doesn't look like an email address." : "Enter the new email."];
    if (info && info.email && email.toLowerCase() === info.email.toLowerCase()) return ["ac-newEmail", "That's the email you have now."];
    if (!pass) return ["ac-emailPass", "Enter your password."];
    return null;
  }

  function submitEmail(e) {
    e.preventDefault();
    var field = byId("ac-newEmail"), passField = byId("ac-emailPass"), save = byId("ac-saveEmail");
    var email = field.value.trim();
    firetable.ui.formMessage("#ac-emailForm", "");
    var problem = emailProblem(email, passField.value, ftapi.actions.accountInfo());
    if (problem) {
      firetable.ui.formMessage("#ac-emailForm", problem[1]);
      return byId(problem[0]).focus();
    }
    firetable.ui.busyButton(save, "Sending…");
    ftapi.actions.changeEmail(email, passField.value).then(function () {
      firetable.ui.busyButton(save);
      field.value = passField.value = "";
      firetable.ui.formMessage("#ac-emailForm", "Check " + email + " for a link. Your email changes when you open it.", "success");
    }, function (error) {
      firetable.ui.busyButton(save);
      passField.value = "";
      firetable.ui.formMessage("#ac-emailForm", wrongPass(error, "change your email"));
    });
  }

  // ── Delete account (the form and the deleting: js/delete-account.js) ──

  function setupDelete(tab) {
    var section = document.createElement("section");
    section.className = "ac-section";
    section.setAttribute("aria-labelledby", "ac-deleteLabel");
    section.innerHTML = '<h3 class="ac-label" id="ac-deleteLabel">Delete account</h3>' +
      '<p class="settingHint">Everything that\'s yours here goes for good. You\'ll see what goes and what stays before anything happens.</p>' +
      '<div class="ac-actions"><button type="button" class="butt graybutt" id="ac-deleteOpen">Delete my account</button></div>' +
      '<form id="ac-deleteForm" class="authForm" aria-labelledby="ac-deleteLabel" hidden novalidate></form>';
    tab.insertBefore(section, tab.querySelector(".ac-legal"));
    byId("ac-deleteOpen").addEventListener("click", function () {
      ftLazy.own("deleteaccount-js", "js/delete-account.js").then(function () { firetable.ui.deleteAccountForm(true); }, function () {
        firetable.ui.toast("Couldn't load that. Check your connection and try again.", "error");
      });
    });
  }

  // ── Settings › Privacy: Google Analytics on this device (js/analytics.js) ──

  function setupCounted() {
    var after = byId("shareRookieHint"), counted = window.ftAnalytics;
    if (!after || byId("countVisitsToggle")) return;
    var told = navigator.globalPrivacyControl === true;
    after.insertAdjacentHTML("afterend", '<div class="settingline"><input type="checkbox" id="countVisitsToggle" aria-describedby="countVisitsHint">' +
      '<label for="countVisitsToggle">Count my visits with Google Analytics</label></div><p class="settingHint" id="countVisitsHint">' + (told
      ? "Off: your browser asks sites not to track you (Global Privacy Control), so nothing of it loads."
      : "It shows us how many people come by and which pages they open. Kept on this device; turning it off removes its cookies.") + "</p>");
    var box = byId("countVisitsToggle");
    var show = function () { box.checked = !!counted && counted.on(); box.disabled = !counted; };
    box.addEventListener("change", function () { counted.set(box.checked); });
    document.addEventListener("ft-analytics", show);
    show();
  }

  /** Account tab: show password, change password, a reset link, change email. */
  function setupAccountTab() {
    var tab = byId("account-tab");
    if (!tab) return;
    tab.addEventListener("click", function (e) {
      var btn = e.target.closest(".showPass");
      if (btn && tab.contains(btn)) firetable.ui.togglePassword(btn);
    });
    byId("ac-newPass").addEventListener("input", function () { firetable.ui.fieldNote(this); });
    byId("ac-passForm").addEventListener("submit", submitPassword);
    byId("ac-sendReset").addEventListener("click", function () {
      var info = ftapi.actions.accountInfo();
      if (!info || !info.email) return;
      firetable.ui.formMessage("#ac-passForm", "A reset link is on its way to " + info.email + ".", "success");
      ftapi.actions.resetPassword(info.email, function (error) {
        firetable.ui.formMessage("#ac-passForm", firetable.ui.authErrorMessage(error, "send the reset link"));
      });
    });
    byId("ac-emailForm").addEventListener("submit", submitEmail);
    setupDelete(tab);
  }

  // ── Profile: change your username ──

  /** The avatar beside the box previews the face the typed name would give (robohash and DiceBear faces are made from the name). */
  firetable.ui.updateUsernamePreview = function () {
    var box = byId("changeUsername"), preview = byId("usernameAvatarPreview");
    var typed = String((box && box.value) || "").trim();
    var name = typed || ftapi.uname || firetable.uname || "";
    if (!ftapi.uid || !preview) return;
    preview.style.backgroundImage = "url(" + firetable.utilities.avatarURL(ftapi.uid, name, null, null, true) + ")";
    preview.setAttribute("aria-label", typed ? "Your avatar as " + typed : "Your avatar");
  };

  /** Say how a name change went, under the box. */
  function nameSay(message, state) {
    var res = byId("usernameResponse");
    res.textContent = message;
    if (state) res.setAttribute("data-state", state);
    else res.removeAttribute("data-state");
  }

  function submitName(e) {
    e.preventDefault();
    var box = byId("changeUsername"), save = byId("ac-saveName");
    var name = box.value.trim();
    nameSay("");
    if (!name) { nameSay("Type the name you'd like.", "bad"); return box.focus(); }
    if (name === ftapi.uname) return nameSay("That's already your name.", "bad");
    save.disabled = true;
    ftapi.actions.changeName(name, function (error) {
      save.disabled = false;
      if (error) return nameSay(/not available/i.test(error) ? name + " is taken. Try another." : error, "bad");
      nameSay("Done. You're " + name + " now.", "good");
      ftapi.uname = name;
      firetable.ui.headerFace(name, true);
      box.value = "";
      firetable.ui.updateUsernamePreview();
      firetable.ui.fillAccount();
    });
  }

  function setupNameChange() {
    var box = byId("changeUsername"), form = byId("ac-nameForm");
    if (!box || !form) return;
    var previewTimer = 0;
    box.addEventListener("input", function () {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(firetable.ui.updateUsernamePreview, 250);
      nameSay("");
    });
    form.addEventListener("submit", submitName);
  }

  // ── Mod (supermods): suspend an account ──
  // Two steps: Enter looks the person up and asks; Enter again confirms.

  function setupSuspend() {
    var field = byId("supercopSearch");
    if (!field) return;
    var pending = null;
    var say = function (message) { text("supercopResponse", message); };
    field.addEventListener("input", function () { pending = null; say(""); });
    field.addEventListener("keyup", function (e) {
      if (e.key !== "Enter") return;
      var name = field.value.trim();
      if (!name) return;
      if (pending && pending.name === name) {
        var who = pending;
        pending = null;
        ftapi.actions.banUser(who.userid);
        say(who.username + " suspended.");
        field.value = "";
        return;
      }
      say("");
      ftapi.lookup.userByName(name, function (person) {
        if (!person) return say(name + " not found...");
        if (person.supermod) return say("Can not suspend that (or any) supermod.");
        pending = { name: name, userid: person.userid, username: person.username };
        say("Suspend " + person.username + "? Press Enter again to confirm.");
      });
    });
  }

  /** Signed out: nothing of the last account stays in the forms or the menu. */
  function forgetOnLogout() {
    ftapi.events.on("loggedOut", function () {
      firetable.ui._sinceFor = null;
      all("#account-tab input").forEach(function (i) { i.value = ""; });
      all("#account-tab .formMessage").forEach(function (m) { m.textContent = ""; m.classList.remove("is-success"); });
      ["nav-acctName", "nav-acctEmail", "ac-name", "ac-since", "ac-email", "usernameResponse"].forEach(function (id) { text(id, ""); });
      var mod = byId("nav-acctMod");
      if (mod) mod.hidden = true;
      var box = byId("accountSettingsBox");
      if (box && box.open) box.close();
    });
  }

  // the account menu, the account dialog's tabs and forms
  setupMenu();
  setupTabKeys();
  setupAccountTab();
  setupCounted();
  setupNameChange();
  setupSuspend();
  forgetOnLogout();
})();
