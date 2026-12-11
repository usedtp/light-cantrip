# Learnings for agents working on light-cantrip

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (the `uses` SHA and `ci-ref`). Required status check name: "check / check". Tests import the shared mock from the devDependency `usedtp-logger` (same SHA); run `npm install` once before `npm test`. (2026-12-11)
- tests/helpers/env.mjs adds what this module needs to the shared kit: actors with embedded items, scenes with tokens and lights, `fromUuidSync`, ChatMessage, combats, macros, iterable `game.users`. Set it up once per test file, before importing scripts: modules register hooks on the globals that exist at import time. (2026-12-11)
- Item copies in the mock follow Foundry: `toObject()` has `_id`, and creating from data without `_id` makes a new document. A first mock that kept `id` made the split piece replace the stack. (2026-12-11, gm.test.mjs failed until fixed)
- `game.settings.get` in the mock returns a copy, as Foundry does, so code that edits a fetched records object without saving is caught. (2026-12-11)
- The kit's `env.doc({ id: undefined, ... })` keeps `id: undefined`: the spread of the data overrides the random id. Leave `id` out of the data when you have none. Three tokens shared the key `undefined` and overwrote each other. (2026-12-11, security.test.mjs failed until fixed)

## GM requests (1.5.0)
- scripts/net.mjs registers each action with `UsedtpLogger.gm.register` at init, with a validator from scripts/validate.mjs. A handler throws an Error whose message the sender sees; net.mjs wraps it as `{ error }` so the helper does not log it as a crash and the player still gets the text. (2026-12-11)
- Tests load the real helper from node_modules/usedtp-logger/scripts/gm-request.mjs by path (it is not in the package exports) and call `_reset()` in setup. (2026-12-11)
- A validator refuses any key it does not list, so an old client that still sends `userId` is refused with "invalid". (2026-12-11)

## Rules (1.6.0)
- Every departure from the 2024 PHB is a house rule in `HOUSE_RULES` (scripts/settings.mjs), off by default, counted only through `houseRule(key)`, and listed with Table Rules. Adding one: add the key there and its `settings.<key>` and `hub.<key>` text (label, hint, phb starting "PHB: ") in lang/en.json; tests/table-rules.test.mjs checks the rest. (2026-12-11)
- Duration uses `game.time.worldTime` (`startedWorld` on the record), checked on `updateWorldTime` and at ready by the active GM. Records made before 1.6.0 carry only `startedAt` (real time); `expire()` gives them an hour from the first check. (2026-12-11)
- The live self-test must not change world settings, so it reads the house rules in force and checks the matching outcome. (2026-12-11)
- In tests, fire a lit shot the way dnd5e does: take one from the lit item (delete the last piece) before `dnd5e.postRollAttack`. Without that, collect added a second bolt and the stack grew on merge. (2026-12-11)
- Unverified: whether dnd5e 6 uses up a thrown (non-returning) weapon on attack. Collect and the old end-on-collect both add 1 back, which duplicates a thrown weapon if dnd5e does not consume it. Check in a live world before relying on thrown-weapon collect. (2026-12-11)

## File layout (1.6.1)
- GM code is split by job: records.mjs (store, `serial()`, lookups), auth.mjs (pure: `canControl`, `handoffProblem`), spell.mjs (player actions and `endRecord`), lights.mjs (`placement`, pure `diffLights`), watch.mjs (hooks), gm.mjs (wiring only, re-exports `expire`, `DURATION_S`, `endRecord`). Imports go one way: records/auth, then lights, then spell, then watch, then gm; keep it free of cycles. (2026-12-11, all 28 tests pass after the split)
- Keep player-facing error text the same when moving checks: tests compare the exact message. A refactor that sent every hand-off error through `format` changed the ally refusal text and failed security.test.mjs. (2026-12-11)

## Dry run (1.7.0)
- A logger dry run imports the branch's scripts/selftest.mjs from jsDelivr, so the branch's files are a second copy of the module in the same page. Without a gate both copies' hooks run (two reconciles, two picker windows). scripts/copy.mjs gives each copy `acting()`: the dry-run copy acts while its run lasts, the installed copy otherwise. Register hooks through `onHook()`, never bare `Hooks.on`. (2026-12-11, tests/dryrun.test.mjs)
- GM requests: the GM helper keeps one registration per action and the last copy to register wins, and it cannot be put back (its `specs` map is private). net.mjs registers a dispatcher that runs the acting copy's handler instead. (2026-12-11, read usedtp-logger scripts/gm-request.mjs at 69d9ec2)
- Only copies from 1.7.0 on check `acting()`. A dry run on a world that runs 1.6.x has both copies act. (2026-12-11)
- In Node, a second copy of the module is made by copying scripts/ to a temp folder and importing from there; a query string on one file (`copy.mjs?b`) makes a second instance of that file only. (2026-12-11)
- check-module fails a module whose logger minimum is 1.9.0 or more unless scripts/diag.mjs is the logger template exactly. So the minimum goes to 1.9.0 with the template adapter (item 12), not with the dry run (item 11). (2026-12-11, check-module run)

## Logger adapter (1.7.1)
- scripts/diag.mjs must be usedtp-logger templates/diag.mjs with only MODULE_ID and TITLE changed; check-module and tests/diag.test.mjs both compare it. Do not add helpers there. (2026-12-11)
- Reports need no trace from the module: usedtp Logger 1.9.0 keeps each module's last 50 calls and adds the last 30 to a report (read usedtp-logger scripts/core.mjs `report()` at 69d9ec2). (2026-12-11)
- Tests that stub the logger set `globalThis.UsedtpLogger.forModule`; the old `game.modules.get("usedtp-logger").api.register` stub is no longer read. tests/table-rules.test.mjs failed until changed. (2026-12-11)
- The old fallback report answered "queued" when nothing was saved (review LC-15); the template answers "not-saved". (2026-12-11)

## Low findings (1.7.2)
- The records setting is one world setting: every save rewrites and sends all of it to every client. Keep records small; slimSnapshot drops what restore does not need, and a compendium item keeps its UUID instead of its description. (2026-12-11, review LC-16)
- A player's info log entries are saved as files; keep per-attack steps at debug and one info per outcome. tests/rules.test.mjs counts them. (2026-12-11, review LC-17)
- scheduleReconcile returns early unless the scene holds a module light or a token of a Light's owner, or a Light landed there (`sceneNeedsLights`). Any new record state must be handled there too, or its light is never placed. (2026-12-11, review LC-16)
- Helpers shared by several files live in scripts/util.mjs (`esc`, `actorFrom`, `liveRecords`); permission rules live only in scripts/auth.mjs. (2026-12-11, review LC-14)

## Shots and scene checks (1.7.3)
- dnd5e deletes the last lit piece before the shot report reaches the GM. Any GM wait for a player's report must be longer than the player's request timeout (`TIMEOUT_MS` in net.mjs); `ITEM_GONE_GRACE_MS` in watch.mjs is that plus 5 seconds. A fixed 3 seconds ended Lights on slow connections. (2026-12-11, review LC-8; tests/rules.test.mjs fails with 3000)
- A player's browser sends "fired" first and posts the shot card only when the GM answers true (`shoot()` in attack.mjs). A card posted before the GM placed the light can describe a light that never appears. (2026-12-11, review LC-8)
- After a change to one Light, call `scheduleReconcileFor(key, rec)`, not `scheduleReconcileAll()`. It finds scenes by a light flagged with the key, the landing scene, and the owner's tokens; pass the old record when it is already deleted (endRecord). `scheduleReconcileAll()` is for ready only. (2026-12-11, review LC-9; tests/split.test.mjs)
- The local mock does not fire document hooks: `deleteEmbeddedDocuments` only removes the item. Fire `deleteItem` yourself with `env.fire`. Use `t.mock.timers` for long waits, and `reset()` before `env.settle`, which needs a real timer. (2026-12-11, the grace test failed until it fired the hook)
