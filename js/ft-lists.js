/**
 * ft-lists.js — a DJ's playlists, as ftapi.actions (js/firetable.js): which
 * list the bot plays from and which is on screen, making, merging, shuffling
 * and deleting lists, and adding, moving, renaming, removing, unflagging and
 * swapping tracks.
 *
 * Depends on: firetable.js (ftapi)
 */
/**
 * Follow a list as the one on screen (ftapi.queueRef, ftapi.queue). The new
 * listener goes on before the old one comes off: asked for the list already
 * followed (at sign-in the page opens the list you DJ from a moment after
 * following it), the database answers from memory. Taken off first, it sent
 * the whole list a second time, and it bills every byte.
 * @param {string} listID - "0" is the built-in list (queues/<uid>)
 * @param {function(): string} tells - the list's id, sent with "playlistChanged"
 */
ftapi.followList = function(listID, tells) {
  var was = ftapi.queueRef, wasBind = ftapi.queueBind;
  ftapi.queueRef = ftapi.lookup.listRef(listID);
  ftapi.queueBind = ftapi.queueRef.on('value', function(dataSnapshot) {
    ftapi.queue = dataSnapshot.val() || {};
    ftapi.events.emit("playlistChanged", ftapi.queue, tells());
  });
  if (was && wasBind) was.off("value", wasBind);
};

/** The list this device had open last (js/users.js keeps it there), or null. */
ftapi.listOpenHere = function() {
  try {
    var id = localStorage.getItem("firetable.viewList." + ftapi.uid);
    return id && id !== "1" ? id : null;
  } catch (e) {
    return null; // a private window
  }
};

Object.assign(ftapi.actions, {
  // Save which playlist the DJ bot should draw from, without changing the local queue view.
  switchDjList: function(listID) {
    var uref = ftapi.db().ref("users/" + ftapi.uid + "/selectedList");
    uref.set(listID).catch(ftapi.saveFailed("which playlist you DJ from"));
    ftapi.selectedListThing = listID;
    ftapi.events.emit("djListChanged", listID);
  },
  switchList: function(listID) {
    var uref = ftapi.db().ref("users/" + ftapi.uid + "/selectedList");
    uref.set(listID).catch(ftapi.saveFailed("which playlist you DJ from"));
    ftapi.selectedListThing = listID;
    ftapi.events.emit("djListChanged", listID);

    // the list on screen is the new one too
    ftapi.followList(listID, function() { return ftapi.selectedListThing; });
  },
  createList: function(listname) {
    var plref = ftapi.db().ref("playlists/" + ftapi.uid);
    var newlist = plref.push();
    var listid = newlist.key;
    var obj = {
      name: listname,
      list: {}
    };
    newlist.set(obj).catch(ftapi.saveFailed("the new playlist"));
    return listid;
  },
  addToList: function(type, name, cid, dest, callback, img, url) {
    var destref;
    if (dest) {
      destref = ftapi.lookup.listRef(dest);
    } else {
      destref = ftapi.queueRef;
    }
    var info = {
      type: type,
      name: name,
      cid: cid
    };
    if (img) info.img = img;
    if (url) info.url = url;
    var asAdded = info.name;
    var newTrack = destref.push(ftapi.utilities.leanTrack(info), function(err) {
      if (err) ftapi.saveFailed("that track")(err);
      if (callback) callback(err || undefined);
      // saved at once (it can be taken back right away), then written the
      // room's way if the room has its tags
      if (!err) ftapi.utilities.roomTags([info]).then(function() {
        if (info.name !== asAdded) ftapi.utilities.renameIfStill(newTrack, cid, asAdded, info.name);
      });
    });
    return newTrack.key;
  },
  /**
   * Add a track as the next one to play, in one atomic step.
   * @param {Object} ref - Playlist ref (defaults to the list on screen)
   * @param {Object} info - {type, name, cid[, img][, url]}
   * @param {string} [preview] - Key of a track being previewed in this list
   * @param {Function} [pvChangeCallback] - Gets the preview's new key if it moved
   * @param {Function} [callback] - (error, newKey)
   * @returns {string} key the track was saved under
   */
  /**
   * Add several tracks to the top of a list, in the order given, in one step.
   * @param {Object} ref - Playlist ref
   * @param {Object[]} infos - [{type, name, cid[, img][, url][, from]}]
   * @param {string} [preview] - Key of a track being previewed in this list
   * @param {Function} [pvChangeCallback] - Gets the preview's new key if it moved
   * @param {Function} [callback] - (error)
   */
  addTracksToTop: function(ref, infos, preview, pvChangeCallback, callback) {
    if (!infos.length) { if (callback) callback(null); return; }
    infos = infos.map(function(info) { return Object.assign({}, info); });
    ftapi.utilities.roomTags(infos).then(function() {
      ftapi.actions.addTracksToTopNamed(ref, infos, preview, pvChangeCallback, callback);
    });
  },
  /** addTracksToTop, once the tracks have the room's tags. */
  addTracksToTopNamed: function(ref, infos, preview, pvChangeCallback, callback) {
    var fresh = infos.map(function(info) {
      var track = { type: info.type, name: info.name, cid: info.cid };
      if (info.img) track.img = info.img;
      if (info.url) track.url = info.url;
      if (info.from) track.from = String(info.from).slice(0, 16);
      return { key: ref.push().key, track: ftapi.utilities.leanTrack(track) };
    });
    ftapi.utilities.rearrangeList(ref, function(items) {
      return fresh.concat(items);
    }, function(err, moves) {
      ftapi.utilities.previewMover(preview, pvChangeCallback)(err, moves);
      if (callback) callback(err);
    }, fresh.map(function(f) { return f.key; }));
  },
  /**
   * Move several tracks of the list on screen to its top or bottom, keeping
   * their order, in one step.
   * @param {string[]} keys - Track keys
   * @param {string} where - "top" or "bottom"
   * @param {string} [preview]
   * @param {Function} [pvChangeCallback]
   * @param {Function} [callback] - (error, moves): moves maps old key → new key
   */
  moveTracks: function(keys, where, preview, pvChangeCallback, callback) {
    var pick = {};
    keys.forEach(function(k) { pick[k] = true; });
    ftapi.utilities.rearrangeList(ftapi.queueRef, function(items) {
      var chosen = items.filter(function(it) { return pick[it.key]; });
      if (!chosen.length) return;
      var rest = items.filter(function(it) { return !pick[it.key]; });
      return where === "bottom" ? rest.concat(chosen) : chosen.concat(rest);
    }, function(err, moves) {
      ftapi.utilities.previewMover(preview, pvChangeCallback)(err, moves);
      if (callback) callback(err, moves);
    });
  },
  /**
   * Delete several tracks of the list on screen in one write.
   * @param {string[]} keys - Track keys
   * @returns {Promise<Object[]>} what went, [{index, track}] by place in the list, for restoreTracks
   */
  removeTracks: function(keys) {
    var ref = ftapi.queueRef;
    return ref.once("value").then(function(snap) {
      var list = snap.val() || {};
      var order = Object.keys(list).sort(ftapi.utilities.compareKeys);
      var gone = [], update = {};
      order.forEach(function(k, i) {
        if (keys.indexOf(k) === -1) return;
        gone.push({ index: i, track: list[k] });
        update[k] = null;
      });
      if (!gone.length) return gone;
      return ref.update(update).then(function() { return gone; });
    });
  },
  /**
   * Put deleted tracks back where they were (removeTracks' result), in one step.
   * @param {Object} ref - The list they came from
   * @param {Object[]} gone - [{index, track}]
   * @param {Function} [callback] - (error)
   */
  restoreTracks: function(ref, gone, callback) {
    var back = gone.slice().sort(function(a, b) { return a.index - b.index; })
      .map(function(g) { return { index: g.index, item: { key: ref.push().key, track: g.track } }; });
    ftapi.utilities.rearrangeList(ref, function(items) {
      back.forEach(function(b) { items.splice(Math.min(b.index, items.length), 0, b.item); });
      return items;
    }, function(err) { if (callback) callback(err); }, back.map(function(b) { return b.item.key; }));
  },
  addTrackToTop: function(ref, info, preview, pvChangeCallback, callback) {
    ref = ref || ftapi.queueRef;
    var newKey = ref.push().key; // sorts after every existing key
    var track = { type: info.type, name: info.name, cid: info.cid };
    if (info.img) track.img = info.img;
    if (info.url) track.url = info.url;
    if (info.from) track.from = String(info.from).slice(0, 16); // where it was saved from ("discover")
    var finalKey = newKey;
    // written the room's way when the room has this upload's tags
    ftapi.utilities.roomTags([track]).then(function() {
      track = ftapi.utilities.leanTrack(track);
      ftapi.utilities.rearrangeList(ref, function(items) {
        return [{ key: newKey, track: track }].concat(items);
      }, function(err, moves) {
        if (moves && moves[newKey]) finalKey = moves[newKey];
        ftapi.utilities.previewMover(preview, pvChangeCallback)(err, moves);
        if (callback) callback(err, finalKey);
      }, newKey);
    });
    return newKey;
  },
  /**
   * @param {string} trackID - Row key
   * @param {Object} [ref] - Playlist ref (defaults to the list on screen)
   * @param {string} [preview]
   * @param {Function} [pvChangeCallback]
   * @param {string} [cid] - The track the row showed; if that slot now holds
   *   another track (the list changed meanwhile), that track is found instead
   */
  moveTrackToTop: function(trackID, ref, preview, pvChangeCallback, cid) {
    ftapi.utilities.rearrangeList(ref || ftapi.queueRef, function(items) {
      var idx = ftapi.utilities.findTrack(items, trackID, cid);
      if (idx <= 0) return; // already on top or gone: change nothing
      var moved = items.splice(idx, 1)[0];
      return [moved].concat(items);
    }, ftapi.utilities.previewMover(preview, pvChangeCallback));
  },
  /** See moveTrackToTop for `cid`. callback gets the track's new key. */
  moveTrackToBottom: function(trackID, callback, cid) {
    var ref = ftapi.queueRef;
    var movedKey = trackID;
    ftapi.utilities.rearrangeList(ref, function(items) {
      var idx = ftapi.utilities.findTrack(items, trackID, cid);
      if (idx === -1 || idx === items.length - 1) return; // gone, or already last
      movedKey = items[idx].key;
      var moved = items.splice(idx, 1)[0];
      items.push(moved);
      return items;
    }, function(err, moves) {
      if (!err && moves && callback) callback(moves[movedKey] || movedKey);
    });
  },
  deleteTrack: function(trackID, callback) {
    ftapi.queueRef.child(trackID).remove()
      .then(function() {
        if (callback) return callback();
      }, function(err) {
        console.error("[firetable] deleting a track failed:", err);
        if (callback) return callback(err);
      });
  },
  /**
   * Rename a track in the playlist on show ("Artist - Title"): the name the
   * hostbot plays it under, and the tags its first play here saves. Only if
   * the slot still holds that track (the list may have changed meanwhile).
   * @param {string} trackID - Track key
   * @param {string} name - "Artist - Title"
   * @param {string} [cid] - The track's cid as shown
   * @returns {Promise<string|null>} the old name (for undo), or null when nothing changed
   */
  renameTrack: function(trackID, name, cid) {
    var old = null;
    return ftapi.queueRef.child(trackID).transaction(function(t) {
      old = null;
      // nothing cached yet: null, so the database runs this again with what it holds
      if (t === null) return null;
      if (cid != null && String(t.cid) !== String(cid)) return; // another track in that slot now: leave it
      old = t.name || "";
      t.name = String(name).slice(0, 1000);
      return t;
    }).then(function(res) {
      return res.committed && old !== null ? old : null;
    }, function(err) {
      ftapi.saveFailed("that name")(err);
      throw err;
    });
  },
  unflagTrack: function(trackID) {
    // a swap suggestion only means something on a flagged track
    ftapi.queueRef.child(trackID).update({ flagged: null, swap: null }).catch(ftapi.saveFailed("that track"));
  },
  /**
   * Swap a flagged track for the YouTube Music audio track the bot found
   * (its `swap`). Keeps the track's place and its tags; remembers where it
   * came from (`swappedFrom`). Only if the slot still holds that track with
   * that suggestion (the list may have changed meanwhile).
   * @param {Object} ref - Playlist ref
   * @param {string} key - Track key
   * @param {string} cid - The track's cid as shown
   * @returns {Promise<Object|null>} the track as it was (for undo), or null when nothing changed
   */
  swapTrack: function(ref, key, cid) {
    var before = null;
    return ref.child(key).transaction(function(cur) {
      before = null;
      if (cur === null) return null; // not loaded yet (asked again with the real value), or gone
      var sw = cur.swap;
      if (String(cur.cid) !== String(cid) || !sw || !sw.cid || sw.dismissed) return; // changed: leave it
      if (firetable.utilities.swapFits && ref.parent && !firetable.utilities.swapFits(sw, ref.key === "list" ? ref.parent.key : "0")) return; // not for this list's format
      before = JSON.parse(JSON.stringify(cur));
      var next = {};
      Object.keys(cur).forEach(function(k) {
        // what described the old upload goes (art, link, length, flag)
        if (!/^(?:flagged|swap|swappedFrom|img|url|duration|length|dur|time|seconds|msecs|ms|type|cid)$/.test(k)) next[k] = cur[k];
      });
      if (sw.kind === "soundcloud") {
        // a SoundCloud upload: its numeric id, page and artwork
        next.type = MEDIA_SOUNDCLOUD;
        next.cid = Number(sw.cid);
        if (/^https:\/\/soundcloud\.com\//.test(sw.url || "")) next.url = sw.url;
        if (/^https:\/\//.test(sw.img || "")) next.img = sw.img;
      } else {
        next.type = MEDIA_YOUTUBE;
        next.cid = sw.cid; // (its art and page follow from the id)
      }
      if (sw.dur) next.duration = sw.dur;
      next.swappedFrom = { type: cur.type, cid: cur.cid, date: ftapi.now() };
      return next;
    }).then(function(r) {
      return r.committed && before ? before : null;
    });
  },
  /** Put a swapped track back the way it was, if it's still the swapped one. */
  unswapTrack: function(ref, key, before, swappedCid) {
    return ref.child(key).transaction(function(cur) {
      if (cur === null) return null;
      if (String(cur.cid) !== String(swappedCid)) return;
      return before;
    });
  },
  /** "Not this one": the bot won't suggest this match for this track again for a while. */
  dismissSwap: function(ref, key, cid) {
    return ref.child(key).transaction(function(cur) {
      if (cur === null) return null;
      if (String(cur.cid) !== String(cid) || !cur.swap || !cur.swap.cid) return;
      cur.swap = { dismissed: cur.swap.cid, date: ftapi.now() };
      return cur;
    });
  },
  deleteList: function(listID) {
    var removeThis = ftapi.db().ref("playlists/" + ftapi.uid + "/" + listID);
    removeThis.remove().catch(ftapi.saveFailed("that change to your playlists"));
  },
  mergeLists: function(source, dest, callback) {
    var destref;
    destref = ftapi.lookup.listRef(dest);

    var sourceref;
    sourceref = ftapi.lookup.listRef(source);
    // create dest obj to check for duplicates
    var destObj = {};
    destref.once("value")
      .then(function(snapshot2) {
        snapshot2.forEach(function(childSnapshot) {
          var childData = childSnapshot.val();
          if (childData) {
            if (childData.cid) destObj[childData.cid] = childData.type;
          }
        });
        return sourceref.once("value")
          .then(function(snapshot3) {
            // Every copy in one write: the merge is saved whole or not at all
            var updates = {};
            snapshot3.forEach(function(childSnapshot3) {
              var childData = childSnapshot3.val();
              if (!childData || !childData.cid) return;
              if (destObj[childData.cid] && childData.type == destObj[childData.cid]) return; // already there
              updates[destref.push().key] = ftapi.utilities.leanTrack(childData); // push keys keep the source's order
            });
            return Object.keys(updates).length ? destref.update(updates) : null;
          });
      }).then(function() {
        callback();
      }, function(err) {
        console.error("[firetable] merge failed:", err);
        callback(err || true);
      });
  },
  shuffleList: function(preview, pvChangeCallback) {
    ftapi.utilities.rearrangeList(ftapi.queueRef, function(items) {
      return ftapi.utilities.shuffle(items);
    }, ftapi.utilities.previewMover(preview, pvChangeCallback));
  },
  removeDuplicatesFromList: function(listID, callback) {
    // Read the chosen list itself (not whichever list is on screen), then
    // delete every later copy of a track (same type and id, as merge counts
    // them), keeping the first one.
    var ref = ftapi.lookup.listRef(listID);
    ref.once("value").then(function(snap) {
      var seen = {};
      var dupes = [];
      snap.forEach(function(child) {
        var track = child.val();
        if (!track) return;
        var id = track.type + ":" + track.cid;
        if (seen.hasOwnProperty(id)) dupes.push(child.key);
        else seen[id] = true;
      });
      // every copy removed in one write
      var updates = {};
      dupes.forEach(function(key) { updates[key] = null; });
      return dupes.length ? ref.update(updates).then(function() { return dupes.length; }) : 0;
    }).then(function(removed) {
      if (callback) callback(null, removed);
    }, function(err) {
      console.error("[firetable] duplicate cleanup failed:", err);
      if (callback) callback(err || true);
    });
  },
  /**
   * Save a new order from the list on screen. Tracks the bot (or another tab)
   * added meanwhile, which aren't in `arr`, keep their place after the rest.
   * @param {Array<string>} arr - Track keys in the new order
   */
  reorderList: function(arr, preview, pvChangeCallback) {
    if (!arr.length) return;
    ftapi.utilities.rearrangeList(ftapi.queueRef, function(items) {
      var byKey = {};
      items.forEach(function(it) { byKey[it.key] = it; });
      var out = [];
      arr.forEach(function(k) { if (byKey[k]) { out.push(byKey[k]); delete byKey[k]; } });
      items.forEach(function(it) { if (byKey[it.key]) out.push(it); });
      return out;
    }, ftapi.utilities.previewMover(preview, pvChangeCallback));
  }
});
