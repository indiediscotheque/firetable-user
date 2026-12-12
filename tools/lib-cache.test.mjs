// The deploy's copy of the database pages (tools/lib-cache.mjs): what's read
// from the database and what comes from the last run's copy.
//   node --test tools/lib-cache.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { createLibCache, finalCharts, finalNights, hashOf } from "./lib-cache.mjs";

const DAY = 86400000;
const now = Date.UTC(2026, 11, 12);

/** A database of `pages`, counting what's read. */
function fakeDb(pages) {
  const asked = [];
  return { asked, readDb: async (p) => { asked.push(p); return p in pages ? JSON.parse(JSON.stringify(pages[p])) : null; } };
}

test("the same build: every library page and every final page from the copy; this week's chart and the meta from the database", async () => {
  const dir = mkdtempSync(join(tmpdir(), "libcache-"));
  try {
    const pages = {
      "discover/lib/meta": { at: now - DAY },
      "discover/lib/genres": [1],
      "discover/lib/artist/poolside": { plays: 3 },
      "discover/charts/week/2026-W40": { rows: ["old"] },
      "discover/charts/week/2026-W50": { rows: ["now"] }
    };
    let db = fakeDb(pages);
    let c = createLibCache({ dir, readDb: db.readDb, now, log: () => {} });
    await c.open();
    c.markFinal(["discover/charts/week/2026-W40"]);
    for (const p of ["discover/lib/genres", "discover/lib/artist/poolside", "discover/charts/week/2026-W40", "discover/charts/week/2026-W50"]) await c.read(p);
    c.save();

    db = fakeDb(pages);
    const said = [];
    c = createLibCache({ dir, readDb: db.readDb, now, log: (m) => said.push(m) });
    await c.open();
    c.markFinal(["discover/charts/week/2026-W40"]);
    assert.deepEqual(await c.read("discover/charts/week/2026-W40"), { rows: ["old"] });
    assert.deepEqual(await c.read("discover/lib/artist/poolside"), { plays: 3 });
    await c.read("discover/charts/week/2026-W50");
    assert.deepEqual(db.asked, ["discover/lib/meta", "discover/lib/hashes", "discover/charts/week/2026-W50"], "only the meta, the fingerprints (none were kept), and the week that's still going");
    c.save();
    assert.ok(said.some((m) => /2 from the last run's copy, 0 read from the database/.test(m)), said.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a new build: pages whose fingerprint didn't change come from the copy; changed ones, final pages and pages without one are read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "libcache-"));
  try {
    const pages = {
      "discover/lib/meta": { at: now - 2 * DAY },
      "discover/lib/hashes": { genres: "g1", artist: { poolside: "p1", other: "o1" } },
      "discover/lib/genres": ["old genres"],
      "discover/lib/artist/poolside": { v: 1 },
      "discover/lib/artist/other": { v: 1 },
      "discover/charts/week/2026-W40": { rows: [] }
    };
    let db = fakeDb(pages);
    let c = createLibCache({ dir, readDb: db.readDb, now, log: () => {} });
    await c.open();
    c.markFinal(["discover/charts/week/2026-W40"]);
    for (const p of ["discover/lib/genres", "discover/lib/artist/poolside", "discover/lib/artist/other", "discover/charts/week/2026-W40"]) await c.read(p);
    c.save();

    pages["discover/lib/meta"] = { at: now - DAY };
    pages["discover/lib/hashes"] = { genres: "g2", artist: { poolside: "p1" } };
    pages["discover/lib/genres"] = ["new genres"];
    db = fakeDb(pages);
    c = createLibCache({ dir, readDb: db.readDb, now, log: () => {} });
    await c.open();
    c.markFinal(["discover/charts/week/2026-W40"]);
    assert.deepEqual(await c.read("discover/lib/genres"), ["new genres"], "changed: read");
    assert.deepEqual(await c.read("discover/lib/artist/poolside"), { v: 1 }, "unchanged: the copy");
    await c.read("discover/lib/artist/other");
    await c.read("discover/charts/week/2026-W40");
    assert.deepEqual(db.asked, ["discover/lib/meta", "discover/lib/hashes", "discover/lib/genres", "discover/lib/artist/other", "discover/charts/week/2026-W40"],
      "a page gone from the fingerprints, and the final chart (its tag fixes may have been let go), are read again");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("no copy is used past 25 days, and none without --cache", async () => {
  const dir = mkdtempSync(join(tmpdir(), "libcache-"));
  try {
    const pages = { "discover/lib/meta": { at: now - 26 * DAY }, "discover/lib/genres": [1] };
    let db = fakeDb(pages);
    let c = createLibCache({ dir, readDb: db.readDb, now, log: () => {} });
    await c.open();
    await c.read("discover/lib/genres");
    c.save();
    db = fakeDb(pages);
    c = createLibCache({ dir, readDb: db.readDb, now, log: () => {} });
    await c.open();
    await c.read("discover/lib/genres");
    assert.deepEqual(db.asked, ["discover/lib/meta", "discover/lib/genres"], "a build 26 days old: the copy isn't used");
    db = fakeDb(pages);
    c = createLibCache({ dir: "", readDb: db.readDb, now, log: () => {} });
    await c.open();
    await c.read("discover/lib/genres");
    assert.deepEqual(db.asked, ["discover/lib/genres"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what's final: every period's charts but the latest two, never all-time; theme nights but the latest two, from days ago", () => {
  assert.deepEqual(finalCharts({ week: { "2026-W48": 1, "2026-W50": 1, "2026-W49": 1 }, year: { 2026: 1, 2025: 1 } }), ["discover/charts/week/2026-W48"]);
  const idx = { a: { from: now - 10 * DAY }, b: { from: now - 9 * DAY }, c: { from: now - 2 * DAY }, d: { from: now - DAY }, e: { from: now } };
  assert.deepEqual(finalNights(idx, now).sort(), ["discover/themes/night/a", "discover/themes/night/b"]);
  assert.equal(hashOf({ genres: "x", artist: { y: "z" } }, "discover/lib/artist/y"), "z");
  assert.equal(hashOf({ genres: "x" }, "discover/lib/genres"), "x");
  assert.equal(hashOf({ artist: { y: "z" } }, "discover/lib/artist"), null);
});
