// A post's first line and its last, each written one of a few ways.
//
// The first line (the hook) is what a feed shows before "more", and what
// search reads first. Every way of writing it still names the artist, the
// song and the genre; what changes is what it opens on:
//   keyword   the genre and the artist ("New indie rock from …")
//   stat      one of the room's own numbers, when it has one worth saying
//             ("6 plays in its first 4 days here: …"). Real people played
//             these songs: no other account has these numbers
//   like      "For fans of …", from what the room's DJs play alongside it
// and for the chart: the top ten (keyword), its number one (one), or how
// many songs are new to it (new).
//
// The last line (the prompt) asks for one thing: a save, a send or an
// answer. Sends and saves are what the feeds rank on.
//
// A way is only offered when it's true for this song (no "plays" hook for a
// song nobody has played yet). Which of the ways on offer a post gets is
// learn.mjs's choice, from how earlier posts did; the post keeps what it
// used (`variant`), so its results count for that way.
// Never deployed (tools/).

import { choose, pick } from "./learn.mjs";
import { plural, releaseDay } from "./util.mjs";

const DAY = 86400000;
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const tidy = (s) => String(s).replace(/\s+/g, " ").trim();
const fans = (like) => like.slice(0, 2).join(" and ");

/** Each kind's ways of opening, as {way: words}; a way that isn't true for this post is left out (null). */
export const HOOKS = {
  fresh({ t, g, like, now }) {
    const days = Math.max(1, Math.round((now - Date.parse(String(t.rel) + "T12:00:00Z")) / DAY));
    return {
      keyword: pick([`New ${g || "music"} from ${t.a}: "${t.t}"`, `${g ? cap(g) + " new release" : "New release"}: ${t.a}, "${t.t}"`, `${t.a} is back with "${t.t}"${g ? `, new ${g}` : ""}`], t.cid),
      stat: (t.plays || 0) >= 2 && days <= 21 ? `${plural(t.plays, "play", "plays")} in its first ${plural(days, "day", "days")} here: ${t.a}, "${t.t}"${g ? ` (new ${g})` : ""}` : null,
      like: like.length >= 2 ? `For fans of ${fans(like)}: ${t.a}, "${t.t}"${g ? ` (new ${g})` : ""}` : null
    };
  },
  fires({ t, g, like }) {
    return {
      keyword: `The song the room loved most this week: ${t.a}, "${t.t}"${g ? ` (${g})` : ""}`,
      stat: `${plural(t.fires, "fire", "fires")} from listeners this week, more than any other song: ${t.a}, "${t.t}"${g ? ` (${g})` : ""}`,
      like: like.length >= 2 ? `For fans of ${fans(like)}: ${t.a}, "${t.t}", the room's favourite this week${g ? ` (${g})` : ""}` : null
    };
  },
  onthisday({ t, g, room, ago }) {
    const years = ago === 1 ? "a year" : ago + " years";
    return {
      keyword: `${cap(years)} ago today, ${t.a}'s "${t.t}" first played in ${room}${g ? ` (${g})` : ""}`,
      stat: (t.plays || 0) >= 10 ? `${plural(t.plays, "play", "plays")} and still going: ${t.a}'s "${t.t}" first played in ${room} ${years} ago today${g ? ` (${g})` : ""}` : null
    };
  },
  countdown({ t, info }) {
    return {
      one: `Number one in ${info.name} for ${info.year}: ${t.a}, "${t.t}"`,
      keyword: `The song our DJs have loved most: ${t.a}, "${t.t}", number one in ${info.name}`
    };
  },
  chart({ rows, top, words, room }) {
    const fresh = rows.filter((r) => r.mv === "new").length;
    return {
      keyword: `This week's top ${rows.length} ${words} songs, by plays in ${room}`,
      one: `${top.a}'s "${top.t}" is number one in ${room} this week: the top ${rows.length} ${words} songs, by plays`,
      "new": fresh >= 3 && fresh < rows.length ? `${fresh} new songs in this week's top ${rows.length} ${words} songs, by plays in ${room}` : null
    };
  }
};

// what the last line asks for, a few ways of saying each
export const PROMPTS = {
  song: {
    save: ["Save it for your next playlist.", "Save it so you can find it again."],
    send: ["Send this to someone who needs it in their headphones.", "Send it to the friend who always finds the good ones first."],
    ask: ["Repeat or skip? Tell us below.", "Which song should we play after this? Drop it in the comments.", "Late night or first thing in the morning? Tell us when it fits."]
  },
  list: {
    save: ["Save this for your next playlist."],
    send: ["Send it to a friend who needs new music."],
    ask: ["Which one's your number one? Tell us below.", "Swipe through: what did we miss?"]
  },
  throwback: {
    save: ["Save it for your next throwback playlist."],
    send: ["Send it to someone who was there."],
    ask: ["Still on repeat? Tell us below.", "Who else remembers this one?"]
  }
};

/**
 * The hook for a post of `kind`, and which way it was written.
 * @param {{state: object}} ctx
 * @param {string} kind  a key of HOOKS
 * @param {object} c     what that kind's hooks are written from
 * @param {string} seed  the post's id
 * @returns {{text: string, way: string}}
 */
export function hookFor(ctx, kind, c, seed) {
  const on = Object.entries(HOOKS[kind](c)).filter(([, text]) => text);
  const way = choose(ctx.state, "hook:" + kind, on.map(([k]) => k), seed, ctx.now);
  return { text: tidy(on.find(([k]) => k === way)[1]), way };
}

/** The closing line for a song, a list or a throwback, and what it asks for. */
export function promptFor(ctx, group, seed) {
  const way = choose(ctx.state, "prompt:" + group, Object.keys(PROMPTS[group]), seed, ctx.now);
  return { text: pick(PROMPTS[group][way], seed), way };
}
