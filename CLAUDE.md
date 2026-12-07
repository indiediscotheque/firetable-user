# Notes for Claude

## Branches and repos to leave alone
- Only `master` matters. Don't report other branches (old `claude/*` or `ccr-*` ones) as outstanding work, and don't offer to merge, review or delete them, unless they have an open pull request or the user asks about them.
- Don't change Matt's original repos (`mxew/firetable`, `mxew/firetable-hostbot`) and don't suggest changes to them. Only change the indiediscotheque repos.

## Pull requests: open them and merge them
- When work is finished and its tests pass locally, open a pull request to `master` without waiting to be asked, and merge it yourself once it's ready: CI is green on its latest commit and it has no merge conflict.
- Don't merge with CI red or a conflict: fix the cause (never skip or disable a test), push, and merge when it's green.
- After merging, say what's needed to put it live (a bot restart, a workflow run, a deploy).

## Deploy
`.github/workflows/deploy.yml` uploads everything in the repo except what it lists in two exclude lists (the `skip=` upload line and the `case` line in the remove step). When you add a file that shouldn't be served on the site (docs, tooling), add it to both lists, and to `NOT_DEPLOYED` in `.github/scripts/check-htaccess-scope.py` (the lint check fails otherwise).

The deploy also serves the stylesheets with CSS nesting flattened (`tools/flatten-css.mjs`), for older iPads, then minifies every script and stylesheet with a source map beside each script (`tools/minify.mjs --maps`); the source keeps its nesting and stays readable. Don't hand-minify source files.

Lint fails when what the home page loads first grows past `tools/size-budget.json` (`tools/size-budget.mjs`). Prefer loading new parts on first use (`js/lazy.js`); raise the budget only on purpose, in the same pull request, saying why.

`music/` (the library's plain pages) isn't in git: the deploy builds it with `tools/plain-pages.mjs` and uploads it in its own step, deleting pages no longer built. The main upload skips it.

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

## The interface's floor
`tools/ui-tells.mjs` (lint) fails on a placeholder-only label, an image without `alt`, an unreachable `role="button"`, a focus outline removed with nothing in its place, disabled zoom, `transition: all`, endless animation without a reduced-motion rule, "Oops"/"Something went wrong", and buzzwords. Fix the cause; mark a real exception where it is with `ui-tells-ok: <rule>: why`. A load that failed is never shown as "nothing here": say what failed and offer to try again (Discover's `failNote`, `ytAPI`'s `error`).

## Design work
The redesign (November 2026) is finished and its plan (`docs/redesign/`) was removed on December 7, 2026; `git log -- docs/redesign` has it if you need why something is the way it is. Don't offer its dropped steps again. New design work goes in small steps on top of what exists, never a rewrite, and drops no feature: `tests/reach.mjs` is the list of every control and how it's reached, and a change that moves one updates its route there. Element ids are an API (JS and the tests bind to them): never rename or delete one; move an element by CSS or by re-parenting it, never by cloning. `docs/` is never deployed.

## Running the checks in a Claude cloud session
The Firebase emulator's own requests trip the network proxy: start the emulators without it, then run the browser suites against them:
```bash
cd tests && (env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy npx firebase emulators:start --only database,auth --project demo-smoke > /tmp/emu.log 2>&1 &)
NO_PROXY="localhost,127.0.0.1,::1" node smoke.mjs   # likewise reach.mjs, a11y.mjs, screens.mjs
```
