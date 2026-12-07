/**
 * chat-upload.js — a picture pasted into the chat box, dropped on the chat or
 * picked with Picture in the chat's "+", hosted on ImgBB and sent as its link.
 *
 * - js/chat-add.js has the stand-in that listens for those and loads this (and
 *   css/chat-upload.css) the first time; only with config.js imageUploads.
 * - The picture shows in a tray above the chat box first: Send picture (or
 *   Enter with the box empty) sends it, Cancel or Escape doesn't. Nothing
 *   leaves the browser before Send.
 * - Before it goes it's made smaller here: at most 2048 px a side, as WebP
 *   (JPEG where the browser can't write WebP), which also drops what the
 *   camera wrote into it (where it was taken, the device). GIFs go as they
 *   are, so they still move.
 * - It goes to api/imgbb.php (or config.js imgbbProxyURL) with the account's
 *   sign-in, which puts it on ImgBB, and the link that comes back
 *   (https://i.ibb.co/…) is sent as a message of its own. The chat shows it as
 *   a picture for those with "Show images in chat" on (js/chat-images.js).
 * - The room's moderation applies first: muted, slow mode, a new account,
 *   and links from mods only all hold a picture back too (js/chat-gate.js).
 * - Failures say what went wrong, and the tray stays so it can be tried again.
 *
 * Depends on: state.js (firetable), firetable.js (ftapi), chat-gate.js,
 *   ui.js (toast), utilities (htmlEscape), config.js (ftconfigs)
 */
firetable.chatUpload = (function () {
  "use strict";
  var MAX_SIDE = 2048;
  var MAX_BYTES = 8 * 1024 * 1024; // api/imgbb.php's default max_bytes
  var QUALITY = 0.85;
  // ImgBB's picture addresses (api/imgbb.php's IMGBB_HOSTED): i.ibb.co, and i.ibb.co.com where .co is blocked
  var HOSTED = /^https:\/\/(?:[a-z0-9-]+\.)*ibb\.co(?:\.com)?\/[A-Za-z0-9._%~+/-]+\.(?:jpe?g|png|gif|webp)$/i;
  var SAMPLE = "https://i.ibb.co/x/image.webp"; // what the gate is asked about
  var tray = null, job = null;
  var hinted = false;
  var self = {};

  // ── Pure parts (unit tests) ──

  /**
   * The size to draw a picture at: as it is, or scaled down to fit max a side.
   * @returns {{w: number, h: number}}
   */
  function fit(w, h, max) {
    max = max || MAX_SIDE;
    var s = Math.min(1, max / Math.max(w, h, 1));
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }

  /** "240 KB", "1.4 MB" */
  function bytes(n) {
    return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB";
  }

  /** Why this file can't be sent ("" when it can, as far as can be told before reading it). */
  function problem(file) {
    if (!file || !/^image\//.test(file.type || "")) return "Only pictures can be sent in chat.";
    if (file.type === "image/gif" && file.size > MAX_BYTES) return "That GIF is too big to send (" + bytes(file.size) + "; the most is " + bytes(MAX_BYTES) + ").";
    if (file.type === "image/svg+xml") return "SVG pictures can't be sent. Try a PNG or JPG.";
    return "";
  }

  /**
   * What api/imgbb.php answered, checked: the picture's address on ImgBB, or
   * null when the answer isn't one.
   */
  function answer(json) {
    var url = json && typeof json.url === "string" ? json.url : "";
    return HOSTED.test(url) ? { url: url, width: +json.width || 0, height: +json.height || 0 } : null;
  }

  /** Where pictures are sent. */
  function endpoint() {
    var c = typeof ftconfigs !== "undefined" ? ftconfigs : {};
    return c.imgbbProxyURL || "api/imgbb.php";
  }

  // ── Getting it ready ──

  /** The picture as a drawable thing ({source, width, height, close}). */
  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).then(function (b) {
        return { source: b, width: b.width, height: b.height, close: function () { b.close(); } };
      });
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, close: function () { URL.revokeObjectURL(url); } }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
      img.src = url;
    });
  }

  function encode(canvas, type) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, type, QUALITY); });
  }

  /**
   * The picture as it will be sent: GIFs as they are, anything else drawn
   * again (smaller where it's big, and without its camera details).
   * @returns {Promise<Blob>}
   */
  function prepare(file) {
    if (file.type === "image/gif") return Promise.resolve(file);
    return decode(file).catch(function () {
      throw new Error("That picture couldn't be read. Try a JPG, PNG, GIF or WebP.");
    }).then(function (pic) {
      var size = fit(pic.width, pic.height);
      var canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(pic.source, 0, 0, size.w, size.h);
      pic.close();
      return encode(canvas, "image/webp").then(function (blob) {
        if (blob && blob.type === "image/webp") return blob;
        // No WebP here: JPEG on white (it has no see-through parts)
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, size.w, size.h);
        return encode(canvas, "image/jpeg");
      });
    }).then(function (blob) {
      if (!blob) throw new Error("That picture couldn't be read. Try a JPG, PNG, GIF or WebP.");
      if (blob.size > MAX_BYTES) throw new Error("That picture is too big to send (" + bytes(blob.size) + ").");
      return blob;
    });
  }

  // ── Sending it ──

  function signIn() {
    var user = firebase.app("firetable").auth().currentUser;
    if (!user) return Promise.reject(new Error("Sign in to send pictures."));
    return user.getIdToken();
  }

  /** The error api/imgbb.php gave, or one for its status. */
  function failure(xhr) {
    var said = "";
    try { said = (JSON.parse(xhr.responseText) || {}).error || ""; } catch (e) { /* not JSON */ }
    if (said) return said;
    if (!xhr.status) return "The picture didn't send. Check your connection and try again.";
    if (xhr.status === 413) return "That picture is too big to send.";
    return "The picture didn't send (the server answered " + xhr.status + "). Try again in a moment.";
  }

  /**
   * Put the picture on ImgBB (through api/imgbb.php), reporting progress.
   * @returns {{promise: Promise<{url: string}>, abort: Function}}
   */
  function upload(blob, token, onProgress) {
    var xhr = new XMLHttpRequest();
    var promise = new Promise(function (resolve, reject) {
      xhr.open("POST", endpoint());
      xhr.setRequestHeader("X-Id-Token", token);
      xhr.setRequestHeader("Content-Type", blob.type || "application/octet-stream");
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onload = function () {
        var got = null;
        try { got = answer(JSON.parse(xhr.responseText)); } catch (e) { /* not JSON */ }
        if (xhr.status === 200 && got) resolve(got);
        else reject(new Error(failure(xhr)));
      };
      xhr.onerror = function () { reject(new Error(failure(xhr))); };
      xhr.onabort = function () { reject(new Error("aborted")); };
      xhr.send(blob);
    });
    return { promise: promise, abort: function () { xhr.abort(); } };
  }

  // ── The tray ──

  function stylesheet() {
    if (document.getElementById("chat-upload-css")) return;
    var meta = document.querySelector('meta[name="upload-css"]');
    var css = document.createElement("link");
    css.id = "chat-upload-css";
    css.rel = "stylesheet";
    css.href = meta ? meta.content : "css/chat-upload.css";
    document.head.appendChild(css);
  }

  function build() {
    stylesheet();
    var form = document.getElementById("newchatForm");
    form.insertAdjacentHTML("beforebegin",
      '<div id="chatUpload" class="chat-upload" role="group" aria-label="Picture to send" hidden>' +
        '<img class="chat-upload-thumb" alt="The picture you\'re sending">' +
        '<div class="chat-upload-body">' +
          '<p class="chat-upload-status" role="status"></p>' +
          '<progress class="chat-upload-progress" max="1" value="0" aria-label="Sending the picture" hidden></progress>' +
          '<p class="chat-upload-note">Hosted on ImgBB: anyone with its link can see it.</p>' +
        "</div>" +
        '<button type="button" class="butt chat-upload-send">Send picture</button>' +
        '<button type="button" class="butt iconbutt chat-upload-cancel" aria-label="Cancel"><i class="material-symbols-outlined" aria-hidden="true">close</i></button>' +
      "</div>");
    tray = document.getElementById("chatUpload");
    tray.querySelector(".chat-upload-send").addEventListener("click", send);
    tray.querySelector(".chat-upload-cancel").addEventListener("click", function () { close(true); });
    tray.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); close(true); }
    });
    // Enter (or the send arrow) with nothing typed in the chat box sends the
    // picture. Heard on the form, before chat.js's own Enter on the box.
    function waiting() {
      var box = document.getElementById("newchat");
      return !!job && !tray.hidden && !!box && !box.value.trim();
    }
    form.addEventListener("keydown", function (e) {
      if (e.target.id !== "newchat" || e.isComposing) return;
      if (e.key === "Escape" && waiting()) return close(false);
      if (e.key !== "Enter" || e.shiftKey || !waiting()) return;
      e.preventDefault();
      e.stopPropagation();
      send();
    }, true);
    form.addEventListener("submit", function (e) {
      if (!waiting()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      send();
    }, true);
  }

  function part(sel) { return tray.querySelector(sel); }

  /** What the tray says, and whether it's busy (or failed). */
  function say(text, state) {
    part(".chat-upload-status").textContent = text;
    tray.classList.toggle("busy", state === "busy");
    tray.classList.toggle("failed", state === "failed");
    part(".chat-upload-progress").hidden = state !== "busy";
    part(".chat-upload-send").disabled = state === "busy"; // while it's made ready, Send waits for it
    if (state === "failed" && (!document.activeElement || document.activeElement === document.body)) part(".chat-upload-send").focus();
    part(".chat-upload-send").textContent = state === "failed" ? "Try again" : "Send picture";
  }

  /** Put the tray away (and stop a send under way). */
  function close(focusBox) {
    if (job && job.request) job.request.abort();
    if (job && job.preview) URL.revokeObjectURL(job.preview);
    job = null;
    if (tray) {
      tray.hidden = true;
      part(".chat-upload-thumb").removeAttribute("src");
    }
    var box = document.getElementById("newchat");
    if (focusBox && box && !box.disabled) box.focus();
  }

  /**
   * Offer a picture to send: shown in the tray, made ready meanwhile.
   * @param {File} file
   */
  function start(file) {
    var why = problem(file) || firetable.chatGate.blocked(SAMPLE);
    if (!ftapi.uid) why = "Sign in to send pictures.";
    if (why) return firetable.ui.toast(why, "notice");
    if (!tray) build();
    close(false);
    var mine = job = { file: file, blob: null, preview: URL.createObjectURL(file), request: null };
    part(".chat-upload-thumb").src = mine.preview;
    tray.hidden = false;
    say("Getting it ready…", "preparing");
    part(".chat-upload-send").focus();
    mine.ready = prepare(file).then(function (blob) {
      if (job !== mine) return null;
      mine.blob = blob;
      say("Ready to send · " + bytes(blob.size), "");
      return blob;
    }, function (err) {
      if (job === mine) say(err.message, "failed");
      throw err;
    });
    mine.ready.catch(function () { /* said in the tray */ });
  }

  /** Send the picture in the tray: to ImgBB, then its link to the room. */
  function send() {
    var mine = job;
    if (!mine || mine.sending) return;
    var why = firetable.chatGate.blocked(SAMPLE);
    if (why) return say(why, "failed");
    mine.sending = true;
    say("Getting it ready…", "preparing");
    var bar = part(".chat-upload-progress");
    // Already on ImgBB (only the room's part failed): just post it again
    var hosted = mine.url ? Promise.resolve({ url: mine.url }) : mine.ready.catch(function () { return prepare(mine.file); }).then(function (blob) {
      if (job !== mine) throw new Error("aborted");
      mine.blob = blob;
      say("Sending · " + bytes(blob.size), "busy");
      bar.value = 0;
      return self.token().then(function (token) {
        mine.request = upload(blob, token, function (p) { bar.value = p; });
        return mine.request.promise;
      });
    });
    hosted.then(function (got) {
      if (job !== mine) return;
      mine.url = got.url;
      say("Sent to ImgBB, posting…", "busy");
      return Promise.resolve(ftapi.actions.sendChat(got.url)).then(function (ok) {
        mine.sending = false;
        if (ok === false) return say("The room didn't take it. Try again in a moment.", "failed");
        close(true);
        if (!firetable.showImages && !hinted) {
          hinted = true;
          firetable.ui.toast("Sent. Pictures show as links for you until \"Show images in chat\" is on (Settings → Chat).", "notice");
        }
      });
    }).catch(function (err) {
      mine.sending = false;
      if (job !== mine || (err && err.message === "aborted")) return;
      console.error("[firetable] sending a picture:", err);
      var refused = err && /permission/i.test(err.code || "");
      say(refused ? "The room didn't take that picture: you may be muted, or chat is in slow mode." : (err && err.message) || "The picture didn't send. Try again.", "failed");
    });
  }

  return Object.assign(self, {
    start: start, close: close,
    /** The account's sign-in for api/imgbb.php (a Firebase ID token). */
    token: signIn,
    fit: fit, bytes: bytes, problem: problem, answer: answer, endpoint: endpoint
  });
})();
