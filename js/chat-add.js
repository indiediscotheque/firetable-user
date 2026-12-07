/**
 * chat-add.js — what the chat box adds beside text: GIFs and pictures,
 * behind one "+" (#chatAdd) with a menu (#chatAddMenu), as chat apps do, so
 * the box stays clear on a phone. Each part loads its real script the first
 * time it's used (ftLazy.own, js/lazy.js); until then these are stand-ins:
 *
 * - GIF (js/gif-picker.js): only with config.js klipyKey
 * - Picture (js/chat-upload.js): only with config.js imageUploads; also a
 *   picture pasted into the box or dropped on the chat
 * - the "+" itself: shown when one of them is on, off while the box is, and
 *   folded away on a phone while there's text (css/looks.css)
 *
 * Depends on: lazy.js (ftLazy), state.js (firetable), ui.js (toast,
 *   positionPopover, at call time), config.js (ftconfigs)
 */

(function () {
  "use strict";
  var box = document.getElementById("newchat");
  var add = document.getElementById("chatAdd");
  var menu = document.getElementById("chatAddMenu");
  var c = typeof ftconfigs !== "undefined" ? ftconfigs : {};

  /**
   * A stand-in for a part that loads on first use: calling `method` loads
   * its script, then calls the real one (or says it didn't load).
   */
  function standIn(name, meta, src, method, what) {
    var stub = {};
    stub[method] = function (arg) {
      return ftLazy.own(meta, src).then(function () {
        if (firetable[name] === stub) throw new Error(src + " didn't load");
        firetable[name][method](arg);
      }).catch(function (err) {
        console.error("[firetable] " + what + ":", err);
        firetable.ui.toast(what + " didn't load. Check your connection and try again.", "error");
      });
    };
    return (firetable[name] = stub);
  }

  // GIFs from KLIPY (js/gif-picker.js, css/gif-picker.css): only with a
  // klipyKey; the picker opens over the "+"
  standIn("gifPicker", "gif-js", "js/gif-picker.js", "toggle", "The GIFs");
  // Pictures, hosted on ImgBB through api/imgbb.php, never on this server
  // (js/chat-upload.js, css/chat-upload.css): only with imageUploads
  standIn("chatUpload", "upload-js", "js/chat-upload.js", "start", "Pictures");
  var gif = document.getElementById("pickGif"), pic = document.getElementById("pickImage");
  var input = document.getElementById("pickImageFile");
  if (!box || !add || !menu || !gif || !pic || !input) return;
  gif.hidden = !c.klipyKey;
  pic.hidden = !c.imageUploads;
  if (gif.hidden && pic.hidden) return;

  function signedIn() { return !box.disabled && !!ftapi.uid; }
  /** The first picture among some files (a paste, a drop, the chooser), or null. */
  function picture(files) {
    return Array.prototype.find.call(files || [], function (f) { return /^image\//.test(f.type); }) || null;
  }

  // ── The "+" and its menu ──

  function items() { return Array.prototype.slice.call(menu.querySelectorAll('[role="menuitem"]:not([hidden])')); }
  add.hidden = false;
  function sync() {
    add.disabled = box.disabled;
    if (box.disabled && menu.matches(":popover-open")) menu.hidePopover();
  }
  sync();
  new MutationObserver(sync).observe(box, { attributes: true, attributeFilter: ["disabled"] });
  menu.addEventListener("beforetoggle", function (e) {
    if (e.newState === "open") menu.style.visibility = "hidden"; // until it's placed over the "+"
  });
  menu.addEventListener("toggle", function (e) {
    var open = e.newState === "open";
    add.setAttribute("aria-expanded", String(open));
    add.classList.toggle("on", open);
    if (open) firetable.ui.positionPopover(add, menu, document.getElementById("chatAddArrow"), "top-start").then(function () { items()[0].focus(); });
  });
  menu.addEventListener("keydown", function (e) {
    if (["ArrowDown", "ArrowUp", "Home", "End"].indexOf(e.key) < 0) return;
    e.preventDefault();
    var list = items(), i = list.indexOf(document.activeElement);
    i = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : i + (e.key === "ArrowDown" ? 1 : -1);
    list[(i + list.length) % list.length].focus();
  });
  // An item closes the menu, then: the GIF picker over the "+", or the file
  // chooser (opened here, while the click still counts as one)
  menu.addEventListener("click", function (e) {
    var item = e.target.closest('[role="menuitem"]');
    if (!item) return;
    menu.hidePopover();
    if (!signedIn()) return;
    if (item === gif) firetable.gifPicker.toggle(add);
    else input.click();
  });
  input.addEventListener("change", function () {
    var f = picture(input.files);
    input.value = "";
    if (f) firetable.chatUpload.start(f);
  });
  if (pic.hidden) return;

  // ── A picture pasted or dropped ──

  // Pasted (a screenshot, a copied image), unless text came with it
  box.addEventListener("paste", function (e) {
    var d = e.clipboardData, f = d && picture(d.files);
    if (!f || d.getData("text/plain") || !signedIn()) return;
    e.preventDefault();
    firetable.chatUpload.start(f);
  });
  // Dropped anywhere on the chat. Heard on the window first: the queue's
  // link drop (ui.js LinkGrabber) takes every drop at the document.
  function onChat(e) { return e.target.closest && e.target.closest("#actualChat"); }
  function files(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }
  function lit(on) { box.form.classList.toggle("dropping", on); }
  window.addEventListener("dragover", function (e) {
    if (!files(e) || !onChat(e) || !signedIn()) return lit(false);
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    lit(true);
  }, true);
  window.addEventListener("dragleave", function (e) { if (!e.relatedTarget || !onChat({ target: e.relatedTarget })) lit(false); }, true);
  window.addEventListener("drop", function (e) {
    lit(false);
    if (!files(e) || !onChat(e) || !signedIn()) return;
    e.preventDefault();
    e.stopPropagation();
    var f = picture(e.dataTransfer.files);
    if (f) firetable.chatUpload.start(f);
    else firetable.ui.toast("Only pictures can be sent in chat.", "notice");
  }, true);
})();
