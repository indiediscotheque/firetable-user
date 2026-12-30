# Notes for Claude

## Branches and repos to leave alone
- Only `master` matters. Don't report other branches (old `claude/*` or `ccr-*` ones) as outstanding work, and don't offer to merge, review or delete them, unless they have an open pull request or the user asks about them.
- Don't change Matt's original repos (`mxew/firetable`, `mxew/firetable-hostbot`) and don't suggest changes to them. Only change the indiediscotheque repos.

## Pull requests: open them and merge them
- When work is finished and its tests pass locally, open a pull request to `master` without waiting to be asked, and merge it yourself once it's ready: CI is green on its latest commit and it has no merge conflict.
- Don't merge with CI red or a conflict: fix the cause (never skip or disable a test), push, and merge when it's green.
- After merging, say what's needed to put it live (a bot restart, a workflow run, a deploy).

## Tests
Only what the room can't do without is tested before a deploy, and only that gets a new test (December 16, 2026: the owner had the tests cut to this; a deploy had been waiting on thirteen browser jobs). A test earns its place when its failure, live, would be one of:
- **The room stops:** a page doesn't load or throws, the security policy blocks something, the players or the service worker fail, a member can't sign in, chat, queue or DJ, or the deploy's own build breaks (`tests/smoke.mjs` on the site as it's served, `tests/rules.mjs`, lint's build checks).
- **The bill:** a visit or a deploy downloads more from the database (`tests/downloads.mjs`, `tools/lib-cache.test.mjs`, the reads in `tests/find.test.mjs` and `tests/lib.test.mjs`).
- **A hole:** what someone types runs as markup, a read or write passes that the rules should refuse, a token or a visit leaves the page that shouldn't (`tests/unit.test.mjs`, `tests/analytics.test.mjs`, `tests/rules.mjs`, the CSP scope check).
- **It can't be taken back:** a social post that goes out twice, too often, from a rehearsal, or with a key in the log (`tools/social/*.test.mjs`).
- **One night only:** the year-end countdown (`tests/countdown.mjs`), which can't be run again.

And so:
- A feature's details don't get a test: where a button sits, what a menu says, how a list sorts, what a page looks like. Lint and the smoke test's "no page errors" catch what breaks it; try the change by running it (the emulators, below). When in doubt, no test.
- Never change one of these tests to make it pass: no loosened check, longer wait, re-recorded figure (`downloads.json`, a budget, an allowlist), or case skipped or deleted. A failure there means the change is wrong: fix the change. A test changes only when what it protects changed on purpose, and the pull request says so.
- A test that no longer protects one of the five is deleted, not kept running.
- Lint's rules for the code (size budget, jQuery, file size, the interface's floor, the palette) aren't tests of the site: they're the owner's rules, checked in half a minute, and stay.
- `reach.mjs`, `a11y.mjs`, `avatars.mjs` and `screens.mjs` never run before a deploy: they're for design work (below), run by hand.

## Deploy
`.github/workflows/deploy.yml` uploads everything in the repo except what it lists in two exclude lists (the `skip=` upload line and the `case` line in the remove step). When you add a file that shouldn't be served on the site (docs, tooling), add it to both lists, and to `NOT_DEPLOYED` in `.github/scripts/check-htaccess-scope.py` (the lint check fails otherwise).

The deploy also serves the stylesheets with CSS nesting flattened (`tools/flatten-css.mjs`), for older iPads, then minifies every script and stylesheet with a source map beside each script (`tools/minify.mjs --maps`), and joins the scripts `index.html` loads from `js/firetable.js` to `js/init.js` into five (`tools/bundle.mjs`; `js/app-*.js`, never in git); the source keeps its nesting, its one script per part, and stays readable. Between those two only the site's own scripts can go (another site's goes before them), none with a file-wide `"use strict"`. Don't hand-minify source files.

No publish goes out by itself on December 31, the day of the countdown, until 2:00 that night (the room's time zone), so nothing changes under the year-end countdown: a merge then waits for January 1's daily run. For something that can't wait, the owner runs the workflow by hand with "Publish during the countdown" (`.github/scripts/countdown-hold.sh`).

No page waits on another company's server before it starts: a library every page needs is this site's own copy (`tools/vendor.mjs`), a player's script is `async` or comes on first use.

Lint fails when what the home page loads first grows past `tools/size-budget.json` (`tools/size-budget.mjs`). Prefer loading new parts on first use (`js/lazy.js`); raise the budget only on purpose, in the same pull request, saying why.

`music/` (the library's plain pages) isn't in git: the deploy builds it with `tools/plain-pages.mjs` and uploads it in its own step, deleting pages no longer built. The main upload skips it. Those pages name the site's scripts, so they're always rebuilt with them: the build reads the live site's own files over SFTP (`--site-files`; DreamHost's firewall refuses GitHub's machines over HTTPS now and then), and if it fails the deploy stops before uploading anything. (December 2026: three deploys uploaded new scripts under pages they couldn't rebuild, and every library page's script failed for 30 hours.) Scripts go up before the pages that name them, so for the minutes an upload takes an old page loads new scripts: a script that starts needing another file must still run on a page that doesn't load that file yet.

`js/telemetry.js`, `js/old-browser.js` and `js/load-note.js` run in browsers older than the site supports (they notice one, and say so on the page): nothing newer than ES5 in them (`tools/minify.mjs` fails otherwise).

## jQuery
jQuery is gone (December 1, 2026): no script uses it, `index.html` doesn't load it and the CSP doesn't allow it. Don't bring it back, or a library like it:
- Code uses the browser's own DOM: `document.querySelector`/`querySelectorAll`, `classList`, `addEventListener`, `element.hidden`, `textContent`, `insertAdjacentHTML` with escaped values (`firetable.utilities.htmlEscape`), `fetch`. Events from code are real ones (`dispatchEvent(new Event("change", { bubbles: true }))`, `el.click()`).
- Tests too: what they run in the page has no `$` either.
- Lint enforces it: ESLint knows no `$` or `jQuery` global, and `tools/jquery-budget.mjs` fails on any jQuery-shaped call (`tools/jquery-baseline.json` says zero).

## File size
New code stays small, and the big files only shrink. The limit is ESLint's `max-lines`: 500 lines of code a file and 80 a function (comments and blank lines don't count, so keep writing them).
- A new feature goes in a file of its own (a new `js/` script loaded where it's needed, or on first use through `js/lazy.js`), not into one of the big files. A function that would pass 80 lines is split into named helpers.
- The files already over (`discover.js` at about 4,100 lines, `playlist.js`, `ui.js`, `ttskin.js`, `firetable.js`, `room.js`, `chat.js` and others) keep today's size as their cap, and so does their count of long functions (`tools/line-limits.json`; lint shows those functions as warnings). When you're changing one substantially anyway, move a self-contained part out (with its tests passing) instead of adding to it. Never in a sweeping rewrite.
- `tools/line-limits.mjs` (lint) fails when a file or its long-function count grows, and when one shrinks without the record being lowered (`node tools/line-limits.mjs --write`, committed in the same pull request).

## Database downloads
Firebase gives the room's database 10 GB of downloads a month and 1 GB stored free, and counts every byte it sends to every open page. Past them the free plan switches the database off until the month ends (and refuses the 101st connection at once); pay as you go bills $1 a GB downloaded, which is what Google reports the room's project as (December 2026). The hostbot's **Database usage** workflow reads the real figures daily and fails when the month is heading over.
- `tests/downloads.mjs` (the `downloads` browser suite) measures what a visit downloads and holds it to `tests/downloads.json`: bytes, connections, and exactly what each kind of visit listens to and reads. When it fails, make the change lighter; record a new figure (`cd tests && npm run downloads -- --write`) only for a change that's meant to download more, saying why in the pull request.
- Download only what's shown, when it's shown: follow a thing from the page or panel that shows it (and let go when it closes), ask for the newest few with `limitToLast` and the rest on scroll, and never follow a whole collection to count it or pick from it (ask the hostbot to keep the sum, as `grabCount` and `stage` are).
- What changes rarely and is the same for everyone belongs in a file on the web host (the library's pages, `music/lib/`), not in a read of the database.
- A query needs its `.indexOn` in the hostbot's `firebase-rules.json`: without one the database sends the whole list and the browser picks from it.
- Something written often is sent to every page following it. Write the field that changed, not the whole object, and nothing on a timer that every page follows.
- Nothing reads the database on a timer: follow it, or read it when it's shown. The suite's "an hour left open" runs the page's timers for an hour and records what they ask for (a visitor's page: nothing), and a write the rules refuse is never asked again on a timer.
- Never take a listener off and put it back on the same path: put the new one on first (`ftapi.followList`), or the database sends it all again.
- `js/ft-connection.js` keeps robots and pages nobody is looking at from connecting. A read made outside the Firebase SDK (`fetch` of a `.json` address) waits for `ftapi.connection.whenOpen()`.

## The interface's floor
`tools/ui-tells.mjs` (lint) fails on a placeholder-only label, an image without `alt`, an unreachable `role="button"`, a focus outline removed with nothing in its place, disabled zoom, `transition: all`, endless animation without a reduced-motion rule, "Oops"/"Something went wrong", and buzzwords. Fix the cause; mark a real exception where it is with `ui-tells-ok: <rule>: why`. A load that failed is never shown as "nothing here": say what failed and offer to try again (Discover's `failNote`, `ytAPI`'s `error`).

## Design work
The redesign (November 2026) is finished and its plan (`docs/redesign/`) was removed on December 7, 2026; `git log -- docs/redesign` has it if you need why something is the way it is. Don't offer its dropped steps again. New design work goes in small steps on top of what exists, never a rewrite, and drops no feature: `tests/reach.mjs` is the list of every control and how it's reached, and a change that moves one updates its route there. It isn't run before a deploy: run it by hand (`cd tests && npm run reach`, and `npm run a11y`; `npm run screens` for pictures) before the change and after, and nothing that passed before may fail after. Element ids are an API (JS and the tests bind to them): never rename or delete one; move an element by CSS or by re-parenting it, never by cloning. `docs/` is never deployed.

## Running the checks in a Claude cloud session
The Firebase emulator's own requests trip the network proxy: start the emulators without it, then run the browser suites against them:
```bash
cd tests && (env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy npx firebase emulators:start --only database,auth --project demo-smoke > /tmp/emu.log 2>&1 &)
NO_PROXY="localhost,127.0.0.1,::1" node smoke.mjs   # likewise reach.mjs, a11y.mjs, screens.mjs
```
