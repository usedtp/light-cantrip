# Learnings for agents working on light-cantrip

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (the `uses` SHA and `ci-ref`). Required status check name: "check / check". Tests import the shared mock from the devDependency `usedtp-logger` (same SHA); run `npm install` once before `npm test`. (2026-12-11)
- tests/helpers/env.mjs is the shared kit v2 (`installWorld` from usedtp-logger/test-kit, pinned at bd31fd3) plus three KIT-GAP lines (settings copies, light `config.color.css`, `User#targets`) and fake timers for the whole file: `env.wait(ms)` ticks the clock and settles, `env.clearTimers()` drops pending timers between tests. Set it up once per test file, before importing scripts: modules register hooks on the globals that exist at import time. (2026-12-11)
- Item copies follow Foundry in kit v2: `toObject()` has `_id`, and creating from data without `_id` makes a new document. A first mock that kept `id` made the split piece replace the stack. (2026-12-11, gm.test.mjs failed until fixed)
- `game.settings.get` returns a copy, as Foundry does (KIT-GAP in the helper: the kit returns the stored value), so code that edits a fetched records object without saving is caught. (2026-12-11)
- Kit v2 fires document hooks on create, update and delete: never fire `deleteItem` by hand after a delete, or the handler runs twice. A flag set to null stays null (`getFlag` gives null, not undefined), as in Foundry; the old mock deleted it. (2026-12-11, gm.test.mjs failed until changed)
- Coverage floor is on: coverage-baseline.json, checked by `npm run check` and CI (logger bd31fd3). selftest.mjs is low (9%) because it runs only live in Foundry. (2026-12-11)
- DialogV2 is not in the kit (KIT-GAP in the helper): `env.answerDialogs(fn)` answers each prompt or wait, `env.submit(values)` presses OK through the dialog's own callback, `env.dialogs` records them. (2026-12-11, picker and api tests)
- Never fake a Light's state by editing the record alone: ending a ground or attached Light gives its object back, so a lit piece still in the inventory is counted twice and the next test's stack is off by one. Remove the piece as a shot does. (2026-12-11, api.test.mjs failed until fixed)
- Dialog HTML is escaped with `esc()`, so the readable i18n keys in a test (`KEY {"who":"Mage"}`) show as `&quot;` inside it. Read it back with `.replaceAll("&quot;", '"')` before matching. (2026-12-12, roster.test.mjs failed until fixed)
- tests/selftest.test.mjs runs the live suite on the kit world with a small stand-in runner (fake-time `step` and `waitFor`, `feature` filter) and plain items for the compendium (KIT-GAP: `game.packs`, dnd5e.equipment24). "shots" is left out: it needs dnd5e's attack activity. New live steps now fail in Node first, and selftest.mjs coverage no longer drops with each live-only step. (2026-12-12)

## GM requests (1.5.0)
- scripts/net.mjs registers each action with `UsedtpLogger.gm.register` at init, with a validator from scripts/validate.mjs. A handler throws an Error whose message the sender sees; net.mjs wraps it as `{ error }` so the helper does not log it as a crash and the player still gets the text. (2026-12-11)
- Kit v2 installs the real GM helper as `UsedtpLogger.gm` and resets it in `installWorld`; tests do not load gm-request.mjs themselves. (2026-12-11)
- A validator refuses any key it does not list, so an old client that still sends `userId` is refused with "invalid". (2026-12-11)

## Rules (1.6.0)
- Every departure from the 2024 PHB is a house rule in `HOUSE_RULES` (scripts/settings.mjs), off by default, counted only through `houseRule(key)`, and listed with Table Rules. Adding one: add the key there and its `settings.<key>` and `hub.<key>` text (label, hint, phb starting "PHB: ") in lang/en.json; tests/table-rules.test.mjs checks the rest. (2026-12-11)
- Duration uses `game.time.worldTime` (`startedWorld` on the record), checked on `updateWorldTime` and at ready by the active GM. Records made before 1.6.0 carry only `startedAt` (real time); `expire()` gives them an hour from the first check. (2026-12-11)
- The live self-test must not change world settings, so it reads the house rules in force and checks the matching outcome. (2026-12-11)
- In tests, fire a lit shot the way dnd5e does: take one from the lit item (delete the last piece) before `dnd5e.postRollAttack`. Without that, collect added a second bolt and the stack grew on merge. (2026-12-11)
- Unverified: whether dnd5e 6 uses up a thrown (non-returning) weapon on attack. Collect and the old end-on-collect both add 1 back, which duplicates a thrown weapon if dnd5e does not consume it. Check in a live world before relying on thrown-weapon collect. (2026-12-11)
- Levels 1 to 20 audit: no rule here depends on character level or spell slot. Light has no Cantrip Upgrade and cannot be upcast (bright 20 ft, dim 20 ft more, 1 hour at every level). Darkness dispels spells of level 2 or lower, judged by the Light's level (0), so the Darkness's own slot never matters. Lit shots use dnd5e's attack total against AC, so proficiency and Extra Attack need nothing: after the lit piece is fired its record is no longer "carried", so a second attack loads plain ammunition. No code reads a level. Re-audit only if a feature adds a level-based rule. (2026-12-12, read scripts/*.mjs)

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
- Tests that stub the logger replace `globalThis.UsedtpLogger.forModule` and put the kit's back in `finally`; deleting it sends every later log in the file to the console. (2026-12-11)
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
- The kit's `ChatMessage.create` is a static method: a test that wraps it calls the original with `create.call(ChatMessage, d)`, or `this` is undefined and the card is never posted. (2026-12-11, rules.test.mjs failed until fixed)

## GM list of Lights (1.8.0)
- roster.mjs puts each Light's Dismiss on a DialogV2.wait button (action `end-<row>`), the same dialog the macro menu uses, so no unverified render hook is needed for buttons inside the table. Dismiss sends the GM-only "end" request and reopens the list. Time left is `startedWorld + 3600 - worldTime`, read from the same records `expire()` uses. (2026-12-12, tests/roster.test.mjs)

## Darkness ends Light (1.9.0)
- Rule checked on D&D Beyond's 2024 Darkness page (PHB p.260): "If any of this spell's area overlaps with an area of Bright Light or Dim Light created by a spell of level 2 or lower, that other spell is dispelled." 15-ft-radius sphere. The SRD 5.2.1 PDF could not be read from a session (host blocked; the fetched copy stops before the spells). (2026-12-12)
- v14 LightData has `negative` (BooleanField), on AmbientLight `config` and TokenDocument `light` (Foundry v14 API page for LightData, read 2026-12-12). Its meaning, a darkness source, and whether the dnd5e 6 Darkness spell makes one, are inferred: the self-test "darkness" feature checks the first live; the second needs a cast in a live world. (2026-12-12) Answered 2026-12-12 from dnd5e source (release-6.1.2 packs/_source/spells24/2nd-level/darkness.yml): the Darkness spell has one utility activity, a 15-ft sphere template, no effects and no light, so casting it makes no darkness source. The self-test step "spelldata" re-checks the installed version.
- A cast Darkness is a Region, not a light (dnd5e 6.1.2 module/canvas/template-placement.mjs, read 2026-12-12): name "<spell> [<user>]", shapes [{type "circle", x, y, radius in pixels}], flags.dnd5e {activity, item (uuid), origin (token uuid), spellLevel}, created on canvas.scene after the hook dnd5e.createMeasuredTemplate. 1.10.0 reads it in darkness.mjs (isCastDarkness: the item's identifier "darkness", else the name) on createRegion/updateRegion. (2026-12-12, tests/darkness.test.mjs fails with the Region hooks removed)
- The self-test casts dnd5e's real Darkness by replacing only TemplatePlacement.place (the map click), as flight-plan does; t.scene views the test scene, which fromActivity needs. Node runs it through the KIT-GAP stand-in env.templatePlacement in tests/helpers/env.mjs. (2026-12-12)
- Bug: tests/selftest.test.mjs failed locally with "reading worldTime" on an old node_modules. Source: a stale usedtp-logger kit from before the package.json pin moved. Fix: `npm install` after pulling main. (2026-12-12, passes after npm install)
- A check that ends a Light starts timers in a chain (darkness 200 ms, then the end's reconcile 150 ms). In Node tests one `env.wait()` runs only the first; tick several times (`settle()` in tests/darkness.test.mjs) before asserting the scene light is gone. (2026-12-12, darkness.test.mjs failed until fixed)


- Test kit pinned to usedtp-logger 1.15.0 (e2847d3), which now has what this repo's helper added as KIT-GAP lines (settings definitions, DialogV2, user targets and isActiveGM, wall defaults, grid measuring, Combat#scene, game.time and more); those lines are gone. A kit getter can still be overridden by setting it on the document (`actor.statuses = new Set(...)`). Move the pin to a newer logger commit the same way: package.json and check.yml together, then `npm install`. (2026-12-12, npm run check)

## 2024 rules only (usedtp Logger 1.16.0)
- The 2024 PHB, DMG and MM are the rule set. Never take dnd5e content that could be the 2014 version: no 2014 compendium ids (dnd5e.items, spells, monsters, classes, races and the other non-24 packs), no search across every compendium. In a self-test use `t.find2024(documentName, name)` and `t.notRun` when no 2024 copy exists. Dec 12 2026, checked against dnd5e 6.1.2 system.json pack flags.
- CI step "rules2024" (usedtp-logger ci/rules-2014.mjs) fails on those lookups and on 2014-only rule words (ci/rules-2014-terms.json, for example "Use an Object", "subrace", "Ki Point"). A line that truly needs one carries `rules-2024-ok: <reason>`. The logger's own self-test checks the world's Rules Version setting is Modern and that no world item is stamped 2014.
