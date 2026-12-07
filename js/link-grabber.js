/**
 * link-grabber.js — links dropped on the site: a YouTube, SoundCloud or
 * Spotify link (or several, or a page's text with links in it) dragged onto
 * the playlist panel, from another tab or app, is queued (playlist.js
 * queueFromLink). Listeners go on #queuebox and the document, so the whole
 * panel takes the drop whichever child the pointer is over.
 *
 * firetable.ui.LinkGrabber; started by firetable.ui.init (js/ui.js).
 *
 * Depends on: constants.js, state.js, helpers.js, ui.js
 */

/**
 * Handles URL drops onto the playlist panel and forwards supported links
 * (YouTube/SoundCloud/Spotify) to queueFromLink(). Listeners are attached directly
 * to #queuebox so dragover preventDefault fires for the whole panel regardless
 * of which child element the cursor is over.
 */
firetable.ui.LinkGrabber = {
  _el: null,
  _capture: true,
  // External-window drags can report an unreliable drop target/point; armed
  // remembers that the user was recently over queuebox so we still accept drop.
  _armed: false,

  setReady: function (active) {
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    firetable.ui.LinkGrabber._armed = !!active;
    el.classList.toggle("drop-ready", !!active);
  },

  normalizeCandidateUrl: function (link) {
    var out = String(link || "").trim();
    out = out.replace(/^["'<>\s]+|["'<>\s]+$/g, "");
    if (!out) return "";

    if (/^\/\//.test(out)) return "https:" + out;
    if (/^https?:\/\//i.test(out)) return out;
    if (/^(www\.|(?:m\.)?youtube\.com\/|youtu\.be\/|soundcloud\.com\/)/i.test(out)) {
      return "https://" + out;
    }
    return out;
  },

  extractFromRawText: function (raw) {
    var found = [], seen = {};
    (raw || []).forEach(function (text) {
      var matches = String(text || "").match(/(?:https?:\/\/|www\.|(?:m\.)?youtube\.com\/|youtu\.be\/|soundcloud\.com\/|spotify:)[^\s"'<>]+/gi) || [];
      matches.forEach(function (link) {
        link = link.replace(/[),.;\]]+$/g, "").trim();
        link = firetable.ui.LinkGrabber.normalizeCandidateUrl(link);
        if (link && !seen[link]) { seen[link] = true; found.push(link); }
      });
    });
    return found;
  },

  extractLinks: function (dt) {
    if (!dt) return [];
    var raw = [];
    var dataByType = function (type) {
      try {
        return dt.getData(type) || "";
      } catch (err) {
        return "";
      }
    };

    var uriList = dataByType("text/uri-list");
    var plain   = dataByType("text/plain");
    var html    = dataByType("text/html");
    var urlType = dataByType("URL");
    var mozUrl  = dataByType("text/x-moz-url");
    var pubUrl  = dataByType("public.url");

    if (uriList) {
      uriList.split(/\r?\n/).forEach(function (row) {
        row = row.trim();
        if (row && row.charAt(0) !== "#") raw.push(row);
      });
    }
    if (plain)   raw.push(plain);
    if (html)    raw.push(html);
    if (urlType) raw.push(urlType);
    if (mozUrl)  raw.push(mozUrl);
    if (pubUrl)  raw.push(pubUrl);

    // Try all advertised types because browsers differ in drag payload keys.
    if (dt.types && dt.types.length) {
      Array.prototype.forEach.call(dt.types, function (type) {
        if (!type) return;
        var lower = String(type).toLowerCase();
        if (lower.indexOf("url") === -1 && lower.indexOf("text") === -1) return;
        var val = dataByType(type);
        if (val) raw.push(val);
      });
    }

    return firetable.ui.LinkGrabber.extractFromRawText(raw);
  },

  extractLinksFromItems: function (dt, done) {
    // Some browsers expose dropped text only through dataTransfer.items.
    var items = dt && dt.items;
    if (!items || !items.length) return done([]);

    var pending = 0;
    var raw = [];
    var finalize = function () {
      if (pending > 0) return;
      done(firetable.ui.LinkGrabber.extractFromRawText(raw));
    };

    Array.prototype.forEach.call(items, function (item) {
      if (!item || item.kind !== "string" || typeof item.getAsString !== "function") return;
      pending += 1;
      item.getAsString(function (value) {
        if (value) raw.push(value);
        pending -= 1;
        finalize();
      });
    });

    finalize();
  },

  // one drop's links together: each song once, a song before its album or playlist
  queueLinks: function (links) {
    firetable.actions.queueFromLinks(links);
  },

  isEventInQueueBox: function (event) {
    var el = firetable.ui.LinkGrabber._el;
    if (!el || !event) return false;

    // Try path + target + pointer hit-test because engines disagree here
    // during cross-window drag/drop.
    if (typeof event.composedPath === "function") {
      var path = event.composedPath();
      if (path && path.indexOf(el) !== -1) return true;
    }

    var target = event.target;
    if (target && (target === el || el.contains(target))) return true;

    var x = event.clientX;
    var y = event.clientY;
    if (typeof x !== "number" || typeof y !== "number") return false;

    var hit = document.elementFromPoint(x, y);
    if (hit && (hit === el || el.contains(hit))) return true;

    var rect = el.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  },

  processDrop: function (event) {
    var links = firetable.ui.LinkGrabber.extractLinks(event.dataTransfer);
    if (links.length) {
      firetable.ui.LinkGrabber.queueLinks(links);
      return;
    }

    firetable.ui.LinkGrabber.extractLinksFromItems(event.dataTransfer, function (itemLinks) {
      if (itemLinks.length) firetable.ui.LinkGrabber.queueLinks(itemLinks);
      firetable.debug && console.log("DRAG+DROP item links:", itemLinks);
    });
  },

  evt_drag_over: function (event) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    firetable.ui.LinkGrabber.setReady(true);
  },

  evt_drag_enter: function () {
    firetable.ui.LinkGrabber.setReady(true);
  },

  evt_drag_leave: function (event) {
    // only remove highlight when leaving the queuebox itself (not a child)
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    if (event.relatedTarget && el.contains(event.relatedTarget)) return;

    var x = event.clientX;
    var y = event.clientY;
    if (typeof x === "number" && typeof y === "number") {
      var rect = el.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return;
    }

    firetable.ui.LinkGrabber.setReady(false);
  },

  evt_drop: function (event) {
    event.preventDefault();
    event.stopPropagation();
    firetable.ui.LinkGrabber.setReady(false);

    firetable.ui.LinkGrabber.processDrop(event);
  },

  evt_doc_drag_over: function (event) {
    // Keep browser from treating URL drop as navigation (new-tab/open-page).
    event.preventDefault();
    var inQueue = firetable.ui.LinkGrabber.isEventInQueueBox(event);
    if (event.dataTransfer) event.dataTransfer.dropEffect = inQueue ? "copy" : "none";
    firetable.ui.LinkGrabber.setReady(inQueue);
  },

  evt_doc_drop: function (event) {
    // Must be blocked globally for same reason as dragover above.
    event.preventDefault();
    event.stopPropagation();
    var inQueue = firetable.ui.LinkGrabber.isEventInQueueBox(event);

    // Some external drags report unreliable drop coordinates/target.
    // `_armed` preserves intent if cursor was just over queuebox.
    if (!inQueue && !firetable.ui.LinkGrabber._armed) {
      firetable.ui.LinkGrabber.setReady(false);
      return;
    }
    firetable.ui.LinkGrabber.evt_drop(event);
  },

  /** Attach listeners directly on #queuebox */
  start: function () {
    var el = document.getElementById("queuebox");
    if (!el) return;
    firetable.ui.LinkGrabber._el = el;
    el.addEventListener("dragover",  firetable.ui.LinkGrabber.evt_drag_over,  firetable.ui.LinkGrabber._capture);
    el.addEventListener("dragenter", firetable.ui.LinkGrabber.evt_drag_enter, firetable.ui.LinkGrabber._capture);
    el.addEventListener("dragleave", firetable.ui.LinkGrabber.evt_drag_leave, firetable.ui.LinkGrabber._capture);
    el.addEventListener("drop",      firetable.ui.LinkGrabber.evt_drop,       firetable.ui.LinkGrabber._capture);
    document.addEventListener("dragover", firetable.ui.LinkGrabber.evt_doc_drag_over, true);
    document.addEventListener("drop", firetable.ui.LinkGrabber.evt_doc_drop, true);
  },

  stop: function () {
    var el = firetable.ui.LinkGrabber._el;
    if (!el) return;
    el.removeEventListener("dragover",  firetable.ui.LinkGrabber.evt_drag_over,  firetable.ui.LinkGrabber._capture);
    el.removeEventListener("dragenter", firetable.ui.LinkGrabber.evt_drag_enter, firetable.ui.LinkGrabber._capture);
    el.removeEventListener("dragleave", firetable.ui.LinkGrabber.evt_drag_leave, firetable.ui.LinkGrabber._capture);
    el.removeEventListener("drop",      firetable.ui.LinkGrabber.evt_drop,       firetable.ui.LinkGrabber._capture);
    document.removeEventListener("dragover", firetable.ui.LinkGrabber.evt_doc_drag_over, true);
    document.removeEventListener("drop", firetable.ui.LinkGrabber.evt_doc_drop, true);
    firetable.ui.LinkGrabber.setReady(false);
    firetable.ui.LinkGrabber._el = null;
  }
};
