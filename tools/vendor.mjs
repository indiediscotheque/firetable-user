#!/usr/bin/env node
// The libraries every page starts with (Firebase, Floating UI), kept in the
// repo and served by this site, so a visit doesn't wait on, or fail with,
// someone else's server. Each is the publisher's own file, byte for byte.
// Never deployed (tools/).
//
//   node tools/vendor.mjs            download them, check them, write js/*.min.js
//   node tools/vendor.mjs --check    the files here are the ones named below (lint; no network)
//
// To upgrade one: change its version in `url`, put the new file's hash in
// `integrity` (`curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A`),
// run this, and commit both.
import { createHash } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FIREBASE = "https://www.gstatic.com/firebasejs/13.0.0/";
const FLOATING = "https://cdn.jsdelivr.net/npm/@floating-ui/";
const FILES = {
  "js/firebase-app.min.js": { url: FIREBASE + "firebase-app-compat.js", integrity: "sha384-TlPrn6ucRHEvycwgV0QgSFXJhJyUwaN4N9iqLak1MWy0/G1VhVwgttErzSlUDfa2" },
  "js/firebase-auth.min.js": { url: FIREBASE + "firebase-auth-compat.js", integrity: "sha384-VRJm5/qS935RWeVBR4A4ZoWzrWZpqPmTgnvM/z2R4A1+mlGxWYVjjlE5ZWXZE2un" },
  "js/firebase-database.min.js": { url: FIREBASE + "firebase-database-compat.js", integrity: "sha384-LXlcKfZa4dKRGTde8HcsjmxloF7wRHDvUWCV/UFqEsccZaCsOue3gUiDYzknmbW+" },
  "js/floating-ui-core.min.js": { url: FLOATING + "core@1.8.0/dist/floating-ui.core.umd.min.js", integrity: "sha384-HNCdK6HYLs4EKIDg2Ml3NdfNMVD/LcFbGXnagRABpWmpJjiEuhrtSIckScRnqDOD" },
  "js/floating-ui-dom.min.js": { url: FLOATING + "dom@1.8.0/dist/floating-ui.dom.umd.min.js", integrity: "sha384-h02fHnOrZRtL8NvKyMkr2vfTxUr0lTnQdZexzrbPfME4nd74qGfOZ97tbiroJo1Y" }
};

const check = process.argv.includes("--check");
let failed = 0;
for (const [file, { url, integrity }] of Object.entries(FILES)) {
  try {
    let body;
    if (check) body = readFileSync(ROOT + file);
    else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url + " answered " + res.status);
      body = Buffer.from(await res.arrayBuffer());
    }
    const hash = "sha384-" + createHash("sha384").update(body).digest("base64");
    if (hash !== integrity) throw new Error("not the file " + url + " is pinned to (" + hash + ")");
    if (!check) writeFileSync(ROOT + file, body);
  } catch (e) {
    console.error(file + ": " + e.message);
    failed++;
  }
}
console.log(failed ? failed + " of the site's own copies of libraries are wrong (tools/vendor.mjs)." : Object.keys(FILES).length + " libraries " + (check ? "checked" : "written") + ".");
if (failed) process.exit(1);
