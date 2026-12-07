// The words for each platform, from one post's parts (content.mjs): a hook
// that leads with what people search for (genre, artist, song), a fact or two,
// a prompt to comment, save or send, the call to listen, and tags. Each
// platform gets its own order, length and tag count:
//
//   instagram, tiktok   no clickable links: "link in bio"; 5 hashtags (Instagram's cap)
//   youtube             a keyword title; #Shorts and 2 more (the 3 shown above the title)
//   facebook            the link, 2 hashtags
//   threads             one topic tag
//   bluesky             300 characters, links, mentions and tags as rich text
//   mastodon            CamelCase hashtags, which is how people find posts there
//   pinterest           keywords in the title and description, no hashtags
// Tags are CamelCase everywhere: screen readers read them as words.
// A song post also links the song's own YouTube video ("▶ Hear it"): Facebook,
// Bluesky, Discord and Telegram play it right in the post, and every play
// counts for the artist.
// Never deployed (tools/).

import { clip, graphemes } from "./util.mjs";

export const TAGS = { instagram: 5, tiktok: 5, youtube: 2, facebook: 2, threads: 1, bluesky: 3, mastodon: 4, pinterest: 0, telegram: 0, discord: 0, studio: 5 };

/** The post's link, tagged so the site's stats show which platform sent the visit. */
export function linkFor(post, platform) {
  if (!post.link) return "";
  const u = new URL(post.link);
  u.searchParams.set("utm_source", platform.replace(/_story$/, ""));
  u.searchParams.set("utm_medium", platform.endsWith("_story") ? "story" : "social");
  u.searchParams.set("utm_campaign", post.kind);
  return u.href;
}

export function hashtags(post, platform) {
  const n = TAGS[platform] == null ? 3 : TAGS[platform];
  if (platform === "threads") return post.topic ? ["#" + post.topic] : [];
  return (post.tags || []).slice(0, n).map((t) => "#" + t);
}

/** The artists' handles on a platform, with an @. Threads shares Instagram's names. */
export function mentions(post, platform) {
  const m = post.mentions || {};
  const list = platform === "threads" ? (m.threads || m.instagram || []) : (m[platform.replace(/_story$/, "")] || []);
  return [...new Set(list)].slice(0, 3).map((h) => "@" + h);
}

// where a post's poll is a real one, voted on in the post itself (Instagram too, when its
// login can attach one: platforms/meta.mjs says so). Elsewhere the post asks for a reply
export const POLLS = new Set(["threads", "mastodon", "telegram", "discord"]);

/** "▶ Hear it: <the song's video>", where links are clickable. */
const listen = (post) => post.listen ? `▶ Hear it: ${post.listen}` : "";
const join = (...parts) => parts.flat().filter((p) => p != null && String(p).trim() !== "").join("\n\n");
const hookOf = (post) => (post.emoji ? post.emoji + " " : "") + post.hook + (/[.!?…"”]$/.test(post.hook) ? "" : ".");

/** Drop facts from the end until the whole thing fits; then cut it. */
function fit(max, make, facts) {
  let f = [...facts];
  let s = make(f);
  while (graphemes(s) > max && f.length) { f.pop(); s = make(f); }
  return graphemes(s) > max ? clip(s, max) : s;
}

/**
 * The text for a platform. A post with a poll ends on "vote" where the
 * platform carries the poll (`poll` says so when the platform itself can't
 * be sure), and on "tell us below" where it doesn't.
 * @param {{poll?: boolean}} [o]
 * @returns {string}
 */
export function caption(post, platform, { poll = POLLS.has(platform) } = {}) {
  const prompt = post.poll ? (poll ? post.poll.vote : post.poll.reply) : post.prompt;
  // the platforms whose words end on the link: a poll's question still goes above it
  const ask = post.poll ? prompt : "";
  const link = linkFor(post, platform);
  const tags = hashtags(post, platform).join(" ");
  const at = mentions(post, platform).join(" ");
  const hook = hookOf(post);
  const facts = post.facts || [];
  switch (platform) {
    case "instagram":
    case "tiktok":
    case "studio":
      return clip(join(hook, facts, at && "🎤 " + at, prompt, `🎧 ${post.cta}: link in bio`, tags), 2150);
    case "facebook":
      // the song's video plays in the post itself (platforms/meta.mjs): the site's link goes here
      return join(hook, facts, prompt, `🎧 ${post.cta}: ${link}`, tags);
    case "youtube":
      return join(hook, `🎧 ${post.cta}: ${link}`, facts, prompt, ["#Shorts", ...hashtags(post, "youtube")].join(" "));
    case "threads":
      return fit(500, (f) => join(hook, f, at, prompt, listen(post), `${post.cta}: ${link}`, tags), facts);
    case "mastodon":
      return fit(500, (f) => join(hook, f, ask, listen(post), `${post.cta}: ${link}`, tags), facts);
    case "bluesky":
      // a song's video is the post's card (it plays in Bluesky): the site's link goes in the text
      return fit(300, (f) => join(hook, f, at, ask, link, tags), facts);
    case "pinterest":
      return clip(join(hook, facts, `${post.cta} at ${new URL(post.link || "https://example.com").host.replace(/^www\./, "")}.`), 500);
    case "telegram":
      return clip(join(hook, facts, ask, listen(post), `${post.cta}: ${link}`), 1000);
    default:
      return join(hook, facts, ask, listen(post), link);
  }
}

/** A YouTube Short's title: the words people search for, at most 100 characters. */
export const youtubeTitle = (post) => clip(post.searchTitle || post.title, 100);

/** A Pinterest pin's title: keywords first, at most 100 characters. */
export const pinTitle = (post) => clip(post.searchTitle || post.title, 100);

/** Alt text for the pictures: what's in them, in words. */
export const altText = (post) => clip(`${post.title}. ${post.hook}.`.replace(/\.\./g, "."), 1000);

/**
 * Bluesky's rich text: the byte ranges of links, @mentions and #tags in the text.
 * @param {(handle: string) => Promise<string|null>} resolve  a handle's DID
 */
export async function blueskyFacets(text, resolve) {
  const enc = new TextEncoder();
  const facets = [];
  const at = (index) => enc.encode(text.slice(0, index)).length;
  const span = (i, len) => ({ byteStart: at(i), byteEnd: at(i + len) });
  for (const m of text.matchAll(/https?:\/\/[^\s]+/g)) {
    const url = m[0].replace(/[.,;:!?)]+$/, "");
    facets.push({ index: span(m.index, url.length), features: [{ $type: "app.bsky.richtext.facet#link", uri: url }] });
  }
  for (const m of text.matchAll(/(^|\s)(@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,}))/g)) {
    const did = await resolve(m[3]).catch(() => null);
    if (did) facets.push({ index: span(m.index + m[1].length, m[2].length), features: [{ $type: "app.bsky.richtext.facet#mention", did }] });
  }
  for (const m of text.matchAll(/(^|\s)(#([\p{L}\p{N}_]+))/gu)) {
    facets.push({ index: span(m.index + m[1].length, m[2].length), features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[3] }] });
  }
  return facets;
}
