// .github/scripts/social-reach.sh: a social run on a machine DreamHost refuses
// hands itself to another one instead of failing (the workflow's "Reach the
// server" step). lftp, curl and gh are stood in for by scripts that answer as
// asked. Never deployed (tools/).
//   node --test tools/social/reach.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dirname, "../../.github/scripts/social-reach.sh");

/**
 * Run the script on a machine where SFTP and the site answer or not.
 * siteAfter: the site's first answers are refusals, this many.
 */
function reach({ sftp = true, site = true, siteAfter = 0, gh = true, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "reach-"));
  const stub = (name, body) => { writeFileSync(join(dir, name), "#!/bin/bash\n" + body + "\n"); chmodSync(join(dir, name), 0o755); };
  stub("lftp", `echo "lftp $*" >> "$LOG"; [ "$SFTP_UP" = 1 ]`);
  stub("curl", `echo "curl $*" >> "$LOG"; n=$(grep -c '^curl' "$LOG"); [ "$SITE_AFTER" -lt "$n" ] && [ "$SITE_UP" = 1 ]`);
  stub("gh", `echo "gh $*" >> "$LOG"; [ "$GH_UP" = 1 ]`);
  writeFileSync(join(dir, "log"), "");
  writeFileSync(join(dir, "env"), "");
  try {
    const res = spawnSync("bash", [SCRIPT], {
      encoding: "utf8",
      env: {
        PATH: dir + ":" + process.env.PATH, LOG: join(dir, "log"), GITHUB_ENV: join(dir, "env"), REACH_PAUSE: "0",
        SFTP_UP: sftp ? "1" : "0", SITE_UP: site ? "1" : "0", SITE_AFTER: String(siteAfter), GH_UP: gh ? "1" : "0",
        HOST: "sftp.example", SFTP_USER: "room", SITE: "https://room.example/", GITHUB_REPOSITORY: "room/site", GITHUB_REF_NAME: "master",
        GITHUB_WORKFLOW_REF: "room/site/.github/workflows/social.yml@refs/heads/master", KIND: "auto", FORCE: "false", DRY_RUN: "false", ...env
      }
    });
    const log = readFileSync(join(dir, "log"), "utf8").split("\n").filter(Boolean);
    return { code: res.status, out: res.stdout, sets: readFileSync(join(dir, "env"), "utf8").trim(), started: log.filter((l) => l.startsWith("gh ")), log };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a machine that reaches the server goes on, asking SFTP and the site's config.js once each", () => {
  const r = reach();
  assert.equal(r.code, 0);
  assert.equal(r.sets, "REACHED=true");
  assert.deepEqual(r.started, []);
  assert.equal(r.log.length, 2);
  assert.match(r.log[0], /^lftp .*net:max-retries 1.*sftp:\/\/sftp\.example.*cls -1 \./, "one quick try, not the upload's patient three");
  assert.match(r.log[1], /^curl .*-m 15 https:\/\/room\.example\/config\.js$/);
});

test("a server that answers on the third try is reached", () => {
  const r = reach({ siteAfter: 2 });
  assert.equal(r.code, 0);
  assert.equal(r.sets, "REACHED=true");
  assert.deepEqual(r.started, []);
  assert.match(r.out, /No answer from the server \(the site\), try 2\./);
});

test("a machine the server refuses starts the run again on another, and ends quietly", () => {
  for (const [down, why] of [[{ sftp: false }, "SFTP"], [{ site: false }, "the site"], [{ sftp: false, site: false }, "SFTP and the site"]]) {
    const r = reach({ ...down, env: { KIND: "countdown", FORCE: "true" } });
    assert.equal(r.code, 0, "no failure, so no email: " + why);
    assert.equal(r.sets, "REACHED=false", "every later step is skipped");
    assert.deepEqual(r.started, ["gh api -X POST repos/room/site/actions/workflows/social.yml/dispatches -f ref=master -f inputs[kind]=countdown -f inputs[force]=true -f inputs[dry_run]=false -f inputs[attempt]=2"],
      "the same run, as the second machine");
    assert.ok(r.out.includes(`::warning::This machine couldn't reach the server (${why}). Nothing was drawn or posted; the run was started again on another machine (2 of 3).`));
  }
  assert.match(reach({ site: false, env: { ATTEMPT: "2" } }).started[0], /inputs\[attempt\]=3$/);
  assert.match(reach({ site: false, env: { ATTEMPT: "" } }).started[0], /inputs\[attempt\]=2$/, "GitHub's own schedule gives no number: the first machine");
});

test("the third machine in a row fails the run, and so does a run that can't be started again", () => {
  let r = reach({ sftp: false, site: false, env: { ATTEMPT: "3" } });
  assert.equal(r.code, 1, "a real outage still emails");
  assert.equal(r.sets, "REACHED=false");
  assert.deepEqual(r.started, [], "and starts nothing more");
  assert.match(r.out, /::error::Couldn't reach the server \(SFTP and the site\) from 3 machines in a row\. Nothing was posted\./);

  r = reach({ sftp: false, gh: false });
  assert.equal(r.code, 1);
  assert.match(r.out, /::error::Couldn't reach the server \(SFTP\), and couldn't start the run again on another machine\. Nothing was posted\./);
});

test("the workflow skips every step after a machine that didn't reach the server, and may start itself", () => {
  const yml = readFileSync(resolve(import.meta.dirname, "../../.github/workflows/social.yml"), "utf8");
  assert.match(yml, /\n {2}actions: write\n/, "permission to start the run again");
  assert.match(yml, /\n {6}attempt:\n/, "the run's number in a row is one of its settings");
  // each step after "Reach the server": its condition says REACHED, or needs the state file a reached run fetched
  const steps = yml.slice(yml.indexOf("- name: Reach the server")).split(/\n {6}- name: /).slice(1);
  assert.deepEqual(steps.map((s) => s.split("\n")[0]), ["Fetch what's been posted", "Draw what's due", "Upload the files and save the queue", "Put the files on GitHub Pages", "Post", "Read back how posts did", "Save what's been posted, and clear out old files"]);
  for (const s of steps) {
    const cond = (/\n {8}if: (.*)/.exec(s) || [])[1] || "";
    assert.ok(/env\.REACHED == 'true'/.test(cond) || /hashFiles\('social-state\.json'\) != ''/.test(cond), s.split("\n")[0] + ": " + cond);
  }
});
