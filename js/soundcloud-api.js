/**
 * soundcloud-api.js — SoundCloud's API, for Find tracks, links, imports and
 * the broken-track check.
 *
 * SoundCloud only answers OAuth-signed requests, so the browser can't call its
 * API directly (the old SC.get() SDK calls now fail with 401). Everything goes
 * through this site's own proxy (api/soundcloud.php) when it's set up. Link
 * lookups and playlist imports fall back to the legacy thompsn.com proxy,
 * which can't do keyword search.
 *
 * Every call returns a Promise. A failure rejects with
 * {status, message, unavailable}: status 0 when the answer never came,
 * unavailable when the site's proxy can't be used (then the legacy one is
 * tried where it can help).
 *
 * Depends on: state.js (firetable), constants.js (SC_API_PROXY_URL,
 *   SC_PROXY_URL, SC_RESOLVE_URL, SEARCH_MAX_RESULTS)
 */

/** True once the site proxy turns out to be missing or unconfigured. */
firetable.scProxyDown = false;

/** A rejected promise carrying {status, message, unavailable}. */
firetable.utilities.scReject = function (status, message, unavailable) {
  return Promise.reject({ status: status, message: message, unavailable: !!unavailable });
};

/**
 * GET a JSON answer, given up on after `ms`. Resolves with it; rejects with
 * {status, statusText, json} (status 0: it never came; json: undefined when
 * the answer wasn't JSON, a 200 included).
 * @param {string} url
 * @param {Object} [params] - added to the query string
 * @param {number} [ms=20000]
 * @returns {Promise<*>}
 */
firetable.utilities.getJSON = function (url, params, ms) {
  var full = params ? url + (url.indexOf("?") === -1 ? "?" : "&") + new URLSearchParams(params) : url;
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, ms || 20000);
  return fetch(full, { signal: ctrl.signal }).then(function (res) {
    return res.json().catch(function () { return undefined; }).then(function (json) {
      if (!res.ok || json === undefined) throw { status: res.status, statusText: res.statusText, json: json };
      return json;
    });
  }, function () {
    throw { status: 0, statusText: "error" };
  }).finally(function () { clearTimeout(timer); });
};

/** Call api/soundcloud.php. Resolves with its JSON, rejects with an error object. */
firetable.actions.scProxy = function (params) {
  if (firetable.scProxyDown) return firetable.utilities.scReject(501, "SoundCloud proxy unavailable", true);
  return firetable.utilities.getJSON(SC_API_PROXY_URL, params).catch(function (fail) {
    var apiMsg = fail.json && fail.json.error;
    // 404 / 405 / 501 / non-JSON (no PHP on this host) mean the proxy isn't
    // usable: stop trying it this session and fall back where possible.
    var down = fail.status === 404 || fail.status === 405 || fail.status === 501 ||
      (!apiMsg && fail.status !== 0 && fail.status !== 429);
    if (down) {
      firetable.scProxyDown = true;
      console.warn("SoundCloud proxy (" + SC_API_PROXY_URL + ") unavailable:", apiMsg || (fail.status + " " + fail.statusText),
        "- see api/soundcloud-config.php.example to enable keyword search.");
    }
    return firetable.utilities.scReject(fail.status, apiMsg || "Couldn't reach SoundCloud.", down || fail.status === 0);
  });
};

/** GET the legacy proxy; it wraps results as {response: item} and returns {} when nothing matches. */
firetable.actions.scLegacy = function (url) {
  return firetable.utilities.getJSON(url).then(
    function (res) {
      var item = res && res.response;
      return (item && item.id) ? item : firetable.utilities.scReject(404, "Not found on SoundCloud (it may be private or deleted).");
    },
    function (fail) {
      return firetable.utilities.scReject(fail.status, "Couldn't reach SoundCloud.");
    }
  );
};

/** Does this text look like a SoundCloud link? (soundcloud.com, www., m., on.) */
firetable.utilities.isSCLink = function (txt) {
  return /^\s*(?:https?:\/\/)?(?:(?:www|m|on)\.)?soundcloud\.com\/\S+/i.test(String(txt || ""));
};

/**
 * Keyword search.
 * @param {string} type - 'tracks' or 'playlists'
 * @param {string} q    - Search text
 * @returns {Promise<Array>} Matching tracks/playlists
 */
firetable.actions.scSearch = function (type, q) {
  return firetable.actions.scProxy({ action: "search", type: type, q: q, limit: SEARCH_MAX_RESULTS })
    .then(function (res) { return (res && res.collection) || []; }, function (err) {
      if (err.unavailable) {
        err.message = "SoundCloud keyword search isn't available right now. Paste a soundcloud.com link instead.";
      }
      throw err;
    });
};

/**
 * Resolve a SoundCloud URL to track/playlist/user metadata.
 * @param {string}   link       - SoundCloud URL
 * @param {Function} [callback] - Called with the resolved item
 * @param {Function} [onError]  - Called with {status, message} on failure
 * @returns {Promise<Object>}
 */
firetable.actions.resolveSCLink = function (link, callback, onError) {
  var url = String(link || "").trim();
  var legacy = function () {
    var m = url.match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?soundcloud\.com\/([^?#\s]+)/i);
    if (!m) {
      return firetable.utilities.scReject(400, "Short on.soundcloud.com links can't be looked up right now. Open the link and paste the full soundcloud.com address.");
    }
    // The legacy resolver takes the path as ?q=…, slashes intact.
    var path = m[1].replace(/\/+$/, "").split("/").map(function (seg) {
      try { seg = decodeURIComponent(seg); } catch (e) { /* keep as typed */ }
      return encodeURIComponent(seg);
    }).join("/");
    return firetable.actions.scLegacy(SC_RESOLVE_URL + "?q=" + path);
  };
  var p = firetable.actions.scProxy({ action: "resolve", url: url })
    .then(function (res) { return res.item; }, function (err) {
      if (err.unavailable) return legacy();
      throw err;
    });
  p.then(function (item) { if (callback) callback(item); }, function (err) {
    console.warn("SoundCloud resolve failed:", err.message);
    if (onError) onError(err);
  });
  return p;
};

/**
 * Fetch a playlist with its tracks (for import).
 * @param {string|number} id
 * @returns {Promise<Object>} Playlist with a .tracks array
 */
firetable.actions.scPlaylist = function (id) {
  return firetable.actions.scProxy({ action: "playlist", id: id })
    .then(function (res) { return res.item; }, function (err) {
      if (err.unavailable) return firetable.actions.scLegacy(SC_PROXY_URL + "?type=playlists&q=" + encodeURIComponent(id));
      throw err;
    });
};
