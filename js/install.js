/**
 * install.js — "Get the app": how to install the site on a phone.
 *
 * The guide (#installAppBox in index.html) opens from Settings ("Get the
 * app"), the login screen ("Get the app on your phone"), the push setting's
 * hint and the @ inbox. It opens the steps for the visitor's own device
 * (iPhone/iPad, Android or computer) and keeps the others one tap away.
 * Where the browser can install it directly (Chrome, Edge, Samsung Internet
 * on Android and computers), an "Install the app" button does it in one tap.
 * Inside the installed app, it says so instead.
 *
 * Depends on: state.js (firetable)
 */

firetable.install = {
  prompt: null, // the browser's install prompt, when it offers one

  isApp: function () {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  },
  isIOS: function () {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  },
  isPhone: function () {
    return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  },
  platform: function () {
    var i = firetable.install;
    if (i.isIOS()) return "ios";
    if (/Android/.test(navigator.userAgent)) return "android";
    return "desktop";
  },

  open: function () {
    var i = firetable.install;
    var dlg = document.getElementById("installAppBox");
    if (!dlg) return;
    var mine = i.platform();
    dlg.querySelectorAll(".installSteps").forEach(function (d) {
      d.open = !i.isApp() && d.getAttribute("data-platform") === mine;
    });
    // this device's steps first
    var steps = dlg.querySelector('.installSteps[data-platform="' + mine + '"]');
    var now = document.getElementById("installNow");
    if (steps && now) now.after(steps);
    i.render();
    if (!dlg.open) dlg.showModal();
  },

  render: function () {
    var i = firetable.install;
    var app = i.isApp();
    var hide = function (id, hidden) {
      var el = document.getElementById(id);
      if (el) el.hidden = hidden;
    };
    hide("installIntro", app);
    hide("installDone", !app);
    hide("installNow", app || !i.prompt);
    hide("getAppCard", app);
    hide("nav-acctApp", app); // the account menu offers it too
    // the login screen suggests it on phones (or wherever the browser can install it)
    hide("welcomeGetApp", app || !(i.isPhone() || i.prompt));
  },

  init: function () {
    var i = firetable.install;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault(); // show our own button instead of the browser's mini bar
      i.prompt = e;
      i.render();
    });
    window.addEventListener("appinstalled", function () {
      i.prompt = null;
      i.render();
    });
    if (window.matchMedia) {
      var mq = window.matchMedia("(display-mode: standalone)");
      if (mq.addEventListener) mq.addEventListener("change", i.render);
    }
    document.addEventListener("click", function (e) {
      if (!e.target.closest || !e.target.closest(".showInstallGuide")) return;
      e.preventDefault();
      i.open();
    });
    var installNow = document.getElementById("installNow");
    if (installNow) installNow.addEventListener("click", function () {
      var p = i.prompt;
      if (!p) return;
      i.prompt = null;
      p.prompt();
      p.userChoice.then(function (choice) {
        if (choice && choice.outcome === "accepted") document.getElementById("installAppBox").close();
      }).catch(function () {}).then(i.render);
    });
    i.render();
    // sw.js on every visit, not only with push on: it also shows the offline
    // page when the site can't be reached (and the app opens without a connection)
    var startWorker = function () { if (firetable.push) firetable.push.register(); };
    if (document.readyState === "complete") startWorker();
    else window.addEventListener("load", startWorker, { once: true });
  }
};
