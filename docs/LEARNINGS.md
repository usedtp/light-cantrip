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
