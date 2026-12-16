// .github/scripts/social-reach.sh: a social run on a machine DreamHost refuses
// hands itself to another one (the workflow's "Reach the server" step), and
// never without end: the third machine in a row fails the run. lftp, curl and
// gh are stood in for by scripts that answer as asked. Never deployed (tools/).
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
