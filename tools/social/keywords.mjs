// A post's hashtags. Posts never name a genre: the room's genre tags, and
// ones guessed from an artist or Apple, too often missed (a "funk and
// downtempo" list with neither in it), so tags say what the post is
// (NewMusic, MusicChart) and whose it is.
// Never deployed (tools/).

/**
 * Hashtags for a post, most telling first, since each platform keeps only
 * the first few: what it is, then the room's own. Repeats are dropped,
 * whatever their case.
 */
export function tagsFor(kindTags, room = ["IndieDiscotheque"]) {
  const seen = new Set();
  return [...kindTags, ...room].filter(Boolean).filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
