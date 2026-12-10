/**
 * release-edit.js — a song's original release in its sheet ("About this
 * song", js/discover.js), and for mods, correcting it.
 *
 * Everyone sees the release line under the song's tags (js/np-release.js).
 * Mods and supermods get Edit release: the year, the artist's country, the
 * album, the label and its catalog number, each with what the lookup found
 * beside it ("Use found" puts that back). Saving writes the corrections the
 * hostbot keeps over its lookups (releaseInfo/<track>/fix, with who and
 * when; firetable-hostbot README "every song's release"): only the fields
 * that differ from what was found, so the rest keeps following the lookups.
 * The stage has a correction to the song playing the moment it's saved.
 *
 * discover.js loads it as the sheet opens (js/lazy.js) and calls sheet(t).
 */
firetable.releaseEdit = (function () {
  "use strict";
  var LIMITS = { alb: 120, l: 120, cat: 24 };
  var FIELDS = [
    ["y", "Year", "numeric", "2008"], ["cc", "Country", "text", "AU"],
    ["alb", "Album", "text", "In Ghost Colours"], ["l", "Label", "text", "Modular Recordings"], ["cat", "Catalog no.", "text", "MODCD050"]
  ];
  var S = { t: null, id: null, info: null };
  var byId = function (id) { return document.getElementById(id); };
  var esc = function (s) { return firetable.utilities.htmlEscape(String(s == null ? "" : s)); };

  function css() {
    if (byId("release-edit-css")) return;
    var meta = document.querySelector('meta[name="release-edit-css"]');
    var link = document.createElement("link");
    link.id = "release-edit-css";
    link.rel = "stylesheet";
    link.href = meta ? meta.content : "css/release-edit.css";
    document.head.appendChild(link);
  }

  /** The song's sheet has opened (or moved to another song): its release, and the editor's button for mods. */
  function sheet(t) {
    var host = byId("dSheetRel");
    if (!host || !t || !t.cid) return;
    css();
    S.t = t;
    host.innerHTML = '<p class="np-release d-sheetrelline" id="dSheetRelLine" hidden></p>' +
      (ftapi.isMod ? '<button type="button" class="d-relEdit" id="dSheetRelEdit" hidden>Edit release</button>' : "") +
      '<div class="d-relForm" id="dSheetRelForm" hidden></div>';
    var btn = byId("dSheetRelEdit");
    if (btn) btn.addEventListener("click", function () { open(t); });
    load(t);
  }

  /** What's saved for it, drawn as the line; the button says Add or Edit. */
  function load(t) {
    return ftLazy.own("np-release-js", "js/np-release.js").then(function () {
      return firetable.npRelease.forSong(byId("dSheetRelLine"), t.type, t.cid);
    }).then(function (got) {
      if (S.t !== t || !got) return;
      S.id = got.id;
      S.info = got.info || {};
      var btn = byId("dSheetRelEdit");
      if (btn) {
        btn.hidden = false;
        btn.textContent = firetable.npRelease.shownOf(S.info) && Object.keys(firetable.npRelease.shownOf(S.info)).length ? "Edit release" : "Add its release";
      }
    }, function () { /* no line: the sheet is the same without it */ });
  }

  /** What the lookup found for a field ("" when nothing). */
  function found(f) { var v = S.info && S.info[f]; return v == null ? "" : String(v); }
  /** What's shown for a field now: a correction, else what was found. */
  function current(f) { var fix = (S.info && S.info.fix) || {}; return f in fix ? String(fix[f]) : found(f); }

  function open(t) {
    var form = byId("dSheetRelForm");
    if (!form || S.t !== t) return;
    form.innerHTML = '<form class="d-relGrid" novalidate>' + FIELDS.map(function (f) {
      var k = f[0], was = found(k);
      return '<div class="d-relField d-rel-' + k + '"><label for="dRel-' + k + '">' + f[1] + "</label>" + // ui-tells-ok: placeholder-label: the field's <label for> is right here; its placeholder is only an example
        '<input id="dRel-' + k + '" name="' + k + '" type="text"' + (f[2] === "numeric" ? ' inputmode="numeric" maxlength="4"' : "") +
        (k === "cc" ? ' maxlength="2" autocapitalize="characters"' : LIMITS[k] ? ' maxlength="' + LIMITS[k] + '"' : "") +
        ' autocomplete="off" spellcheck="false" placeholder="' + esc(f[3]) + '" value="' + esc(current(k)) + '">' +
        '<p class="d-relFound" data-f="' + k + '">' + (was ? "Found: " + esc(was) + (current(k) !== was ? ' <button type="button" class="d-relUse" data-f="' + k + '">Use found</button>' : "") : "Nothing found") + "</p></div>";
    }).join("") +
      '<p class="d-relNote">A correction wins over the lookups and is never looked up over. Leave a field empty to use what was found.</p>' +
      '<p class="d-relErr" id="dSheetRelErr" role="alert" hidden></p>' +
      '<div class="d-relActions"><button type="submit" class="butt">Save</button><button type="button" class="butt graybutt d-relCancel">Cancel</button></div></form>';
    form.hidden = false;
    byId("dSheetRelEdit").hidden = true;
    var el = form.querySelector("form");
    el.addEventListener("submit", function (e) { e.preventDefault(); save(t, el); });
    el.addEventListener("click", function (e) {
      var use = e.target.closest(".d-relUse");
      if (use) { var input = byId("dRel-" + use.dataset.f); input.value = found(use.dataset.f); input.focus(); return; }
      if (e.target.closest(".d-relCancel")) close();
    });
    byId("dRel-cc").addEventListener("input", function (e) { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); });
    byId("dRel-y").focus();
  }

  function close() {
    var form = byId("dSheetRelForm"), btn = byId("dSheetRelEdit");
    if (form) { form.hidden = true; form.innerHTML = ""; }
    if (btn) { btn.hidden = false; btn.focus(); }
  }

  /** The corrections to keep: each field that differs from what was found; an error when one isn't valid. */
  function corrections(el) {
    var fix = {}, thisYear = new Date().getFullYear();
    for (var i = 0; i < FIELDS.length; i++) {
      var k = FIELDS[i][0], v = el.elements[k].value.trim();
      if (!v || v === found(k)) continue;
      if (k === "y" && !(/^\d{4}$/.test(v) && Number(v) >= 1900 && Number(v) <= thisYear + 1)) return { error: "The year is four figures, like 2008.", field: k };
      if (k === "cc" && !/^[A-Z]{2}$/.test(v)) return { error: "The country is its two letters, like AU or GB.", field: k };
      fix[k] = k === "y" ? Number(v) : v.slice(0, LIMITS[k] || 120);
    }
    return { fix: fix };
  }

  function save(t, el) {
    var got = corrections(el), err = byId("dSheetRelErr");
    if (got.error) { err.textContent = got.error; err.hidden = false; byId("dRel-" + got.field).focus(); return; }
    err.hidden = true;
    var button = el.querySelector('button[type="submit"]');
    button.disabled = true;
    var any = Object.keys(got.fix).length;
    var ref = ftapi.db().ref("releaseInfo/" + S.id + "/fix");
    (any ? ref.set(Object.assign(got.fix, { by: ftapi.uid, at: Date.now() })) : ref.remove()).then(function () {
      firetable.ui.toast(any ? "Release saved. The stage shows it as soon as the song plays." : "Correction removed: it follows the lookups again.", "success");
      close();
      load(t);
    }, function (e) {
      button.disabled = false;
      err.textContent = "That didn't save (" + ((e && e.code) || "no answer") + "). Try again in a moment.";
      err.hidden = false;
    });
  }

  return { sheet: sheet };
})();
