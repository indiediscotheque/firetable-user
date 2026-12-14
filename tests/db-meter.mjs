// What a page downloads from the database, measured: every message the
// database sends down the page's connection (and every answer to a REST
// read), counted in bytes and filed under the part of the database it's for.
// Used by db-budget.mjs. Never deployed.
//
// The database's wire format (the Firebase SDK's "persistent connection"):
//   down  {"t":"d","d":{"a":"d"|"m","b":{"p":"<path>","d":<data>}}}   data for a listener
//   down  {"t":"d","d":{"r":<n>,"b":{"s":"ok","d":<data>}}}           the answer to request n
//   up    {"t":"d","d":{"r":<n>,"a":"q"|"g"|"p"|"m"|…,"b":{"p":"<path>",…}}}  listen, get, put, merge
// A message over 16 KB comes as a count on a frame of its own, then that
// many frames to join.
import { DB } from "./harness.mjs";

/** "/discover/lib/artist/x" → "discover/lib"; "/users/abc" → "users" */
function part(path) {
  const seg = String(path || "").replace(/^\/+/, "").split("/");
  if (!seg[0]) return "(root)";
  return seg[0] === "discover" && seg[1] ? "discover/" + seg[1] : seg[0];
}

/**
 * Start counting what `page` downloads from the database.
 * @returns {{take: function(): {bytes: number, parts: Object<string, number>, listens: string[], reads: string[], connections: number}, last: function(): number}}
 *   take(): everything since the last take (connections: how many it
 *   opened), and start again; last(): when the database last sent something (ms).
 */
export function meter(page) {
  let bytes = 0, parts = {}, listens = [], reads = [], connections = 0, lastAt = Date.now();
  const add = (where, n) => { bytes += n; parts[where] = (parts[where] || 0) + n; lastAt = Date.now(); };

  page.on("websocket", (ws) => {
    if (!ws.url().includes("127.0.0.1:9000")) return;
    connections++;
    const asked = new Map(); // request number → the path it was for
    let joining = 0, joined = "";
    const message = (text) => {
      const size = Buffer.byteLength(text);
      let m;
      try { m = JSON.parse(text); } catch (e) { return add("(protocol)", size); }
      const d = m && m.t === "d" ? m.d : null;
      if (!d) return add("(protocol)", size);
      if (d.b && d.b.p !== undefined && (d.a === "d" || d.a === "m")) return add(part(d.b.p), size);
      if (d.r !== undefined) {
        const what = asked.get(d.r);
        asked.delete(d.r);
        // a listen's or write's "ok" is protocol; a get's answer is that path's data
        return add(what && what.get ? part(what.path) : "(protocol)", size);
      }
      add("(protocol)", size);
    };
    ws.on("framereceived", ({ payload }) => {
      const text = typeof payload === "string" ? payload : payload.toString("utf8");
      if (joining) {
        joined += text;
        if (--joining === 0) { const whole = joined; joined = ""; message(whole); }
        return;
      }
      if (/^\d+$/.test(text)) { joining = Number(text); add("(protocol)", text.length); return; }
      message(text);
    });
    ws.on("framesent", ({ payload }) => {
      let m;
      try { m = JSON.parse(typeof payload === "string" ? payload : payload.toString("utf8")); } catch (e) { return; }
      const d = m && m.t === "d" ? m.d : null;
      if (!d || d.r === undefined || !d.b || d.b.p === undefined) return;
      const query = d.b.q && Object.keys(d.b.q).length ? " " + JSON.stringify(d.b.q) : "";
      if (d.a === "q") listens.push(d.b.p + query);
      if (d.a === "g") reads.push(d.b.p + query);
      asked.set(d.r, { path: d.b.p, get: d.a === "g" });
    });
  });

  // REST reads (…/path.json): the body's size, under its path
  page.on("response", async (res) => {
    const url = res.url();
    if (!url.startsWith(DB) || !/\.json(\?|$)/.test(url) || res.request().method() !== "GET") return;
    const path = new URL(url).pathname.replace(/\.json$/, "");
    reads.push(path + " (REST)");
    const body = await res.body().catch(() => Buffer.alloc(0));
    add(part(path), body.length);
  });

  return {
    take() {
      const out = { bytes, parts, listens, reads, connections };
      bytes = 0; parts = {}; listens = []; reads = []; connections = 0;
      return out;
    },
    last: () => lastAt
  };
}

/** Wait until the database has sent nothing for `quiet` ms, counted from now (at most `most`). */
export async function settled(m, { quiet = 2500, most = 30000 } = {}) {
  const from = Date.now();
  while (Date.now() - from < most && Date.now() - Math.max(from, m.last()) < quiet) await new Promise((r) => setTimeout(r, 200));
}
