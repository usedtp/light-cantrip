# Changelog

## 1.10.1
- Live self-test only: the three checks that a Light stays on no longer wait a fixed 1.5 seconds and then look once. They now watch the whole 1.5 seconds and fail the moment the Light goes out. Play is unchanged.
- Needs usedtp Logger 1.17.0, whose test kit runs the self-test only once Foundry has loaded and its page is in view, keeps the screen on during the run, and can run each suite 3 times to find unsteady steps.

## 1.10.0
- New: casting dnd5e's own Darkness spell now puts out a Light whose light its 15-foot sphere overlaps (2024 PHB p.260). dnd5e 6.1.2 makes only the spell's area on the map when Darkness is cast; Light Cantrip reads that area (it knows the spell by its identifier "darkness", or by the area's name if the spell was deleted) and never changes or removes it. Moving the area, or lighting an object next to one, is checked too. Other spells' areas and hand-drawn areas end nothing. The setting "Darkness puts out Light" covers this too.
- Live self-test: the "darkness" feature casts dnd5e's real Darkness spell 2 squares from the lit test archer and checks the Light ends, then removes the area and the spell.

## 1.9.1
- Live self-test, two new steps that replace checks done by hand:
  - "macro": the Light Cantrip macro with no token selected opens the GM list of Lights, and the list names the test archer's Light.
  - "spelldata": reads dnd5e's own Darkness spell and confirms what it makes when cast.
- Corrected: casting dnd5e's Darkness spell does not end a Light by itself. dnd5e 6.1.2's Darkness item places only its 15-foot area (a template) and makes no darkness source. A Light ends when a darkness source is placed over it, as the GM does for magical darkness. The README and code comment said the spell made one.

## 1.9.0
- New (2024 PHB p.260, Darkness): a Darkness spell whose area overlaps a Light's light dispels it. The Light ends, the object gets its name back (a lit piece goes back into its stack), and the end card says a Darkness spell dispelled it. Any darkness source on the scene counts, placed by the GM or on a token (Darkness cast on an object a creature holds), as in Dark Vision Check. It is checked when a darkness source is made, moved or turned on, and when a Light moves, so carrying a Light into Darkness ends it too. A covered Light sheds no light and is left alone until uncovered.
- New setting "Darkness puts out Light" (on). Turn it off if your maps use darkness sources for plain shadow.

## 1.8.0
- New: a GM list of every active Light. It shows each lit object, who carries it (or the creature it is stuck in, or that it lies on the ground, with the scene), who cast it, and the game time left (or "until dismissed" with that house rule). Each Light has a Dismiss button; the list opens again with what is left. Open it from the "Light Cantrip" macro with no token selected, from the "All Lights" button in the macro menu (GM only), or with `game.modules.get("light-cantrip").api.lights()`.

## 1.7.3
- Fix (review LC-8): firing the last lit bolt or throwing a lit weapon could end the Light on a slow connection, while the chat card still said where it landed. The GM waited a fixed 3 seconds for the shot; it now waits 20 seconds, longer than a player ever waits for the GM. The player's browser also tells the GM where the shot went before it posts the card, and posts no card when the GM did not place the light.
- Faster (review LC-9): casting, covering, dismissing, collecting and ending a Light now check only the scenes that Light can touch (its owner's scenes, where it landed, and where its light was), not every scene in the world. The open-container names are read once per check instead of once per Light.

## 1.7.2
- Faster: token moves on scenes with no Light, and no Light of this module's, no longer start a light check (each was a timer and a scan of every Light).
- Smaller saves: each Light now keeps only what is needed to give the object back (no stats, sort, folder or ownership). An object from a compendium leaves out its description, which is copied back from the compendium when needed. Lights from older versions still give their objects back as before.
- Fewer saved log entries from players' browsers: each shot logs one info entry; loading and firing steps are debug only.
- Code: one shared helper file (scripts/util.mjs). HTML escaping uses Foundry's own escapeHTML, and the card buttons use the same permission rule as the GM.

## 1.7.1
- Logging uses usedtp Logger's standard adapter (scripts/diag.mjs is the logger's template). The module's own trace list is gone: usedtp Logger keeps each module's recent entries and adds them to every report.
- Without usedtp Logger, a report now says it was not saved instead of "queued".
- Needs usedtp Logger 1.9.0 or newer.

## 1.7.0
- A branch can be tested live before it is released: usedtp Logger's dry run (`UsedtpLogger.selfTest.dryRun({ repo: "light-cantrip", sha })`) now works for Light Cantrip. While it runs, only the branch copy acts; the installed copy stands aside and takes over again afterwards.
- The self-test is split into parts (card, containers, follow, shots) so a dry run can run one alone.
- Still needs usedtp Logger 1.8.0 or newer (dry runs need 1.3.0, parts 1.4.0).
- Code: the module api moved to scripts/api.mjs and hook setup to scripts/wire.mjs; main.mjs only starts them.

## 1.6.1
- No change in play. The GM file (scripts/gm.mjs, 544 lines) is split by job: records.mjs (the record store), auth.mjs (who may do what), spell.mjs (cast, end, collect, expire, shots), lights.mjs (scene lights) and watch.mjs (world hooks). gm.mjs only wires them up.
- New tests for the permission checks and the scene light diff, which now run without Foundry.

## 1.6.0
- 2024 PHB by default. With Allow house rules off, Light now follows the PHB only:
  - Light lasts 1 hour of game time, then ends ("1 hour has passed"). A Light already on when you update gets its hour from then.
  - A lit shot ends up in the target's space, hit or miss. No scatter dice.
  - Collecting a fired object brings it back still lit; the Light goes on until it expires, is dismissed or is cast again.
  - Hand-off from an ally is now a house rule, off by default.
- New house rules (each off by default, each needs Allow house rules): hand-off from an ally, Light lasts until dismissed, a hit sticks to the target, a miss scatters 1d8 direction and 1d4 squares. With Table Rules on they are edited in its window.
- To keep the old behaviour: turn on Allow house rules, then hand-off, until dismissed, hit sticks and miss scatters. A world that had hand-off on keeps the stored value, but it now counts only while Allow house rules is on.
- The self-test checks where a shot lands under the house rules that are on.

## 1.5.0
- Security: player requests now go to the GM through usedtp Logger's GM helper (Foundry queries), which names the real sender. Before, the GM trusted a user id written in the message, so a player could act as the GM (end any Light, light other actors' items).
- The GM checks every request's fields before running it. A shot's light lands only on the shooter's scene and sticks only to a token there; coordinates must be numbers.
- Hand-off only from an ally (same token disposition), checked by the GM as well as the picker.
- Light color is kept only as #rrggbb; anything else uses the default color.
- Removed the unused notify message, which let any client show text in another user's browser. The module no longer uses its own socket.
- Needs usedtp Logger 1.8.0 or newer.

## 1.4.2
- Self-test only: finds items and walls by name or position, not by the order they were made in. No change to the module.

## 1.4.1
- Fix: a light could stop partway along a token's path. On Foundry v14 a token's position follows its move animation, and the module read it mid-move. A light carried by a moving token or stuck to a moving target, and a missed shot at a moving target, now use where the token ends up.
- Hand-off reach uses the same end position.
- This was the self-test's "a miss lands 1d4 squares away" failure (the light landed short of 1 square north).

## 1.4.0
- Works with Table Rules (optional). While it is on, "Allow house rules" and "goes dark when it changes hands" are edited in its window instead of on this module's settings page. With it off or removed, they show here as before. Values do not change, and no rule behaves differently.

## 1.3.0
- New setting "Allow house rules (homebrew)", off by default. House rules work only while it is on.
- "Goes dark when it changes hands" is now a house rule, off by default. By the 2024 PHB a lit object keeps shining when it changes hands. To keep the old behaviour, turn on both settings.
- MIT LICENSE added and shipped in the release.

## 1.2.1
- Self-test fix only. The test's "hit" shot rolled a natural 1 and its "miss" shot a natural 20, because Foundry v14 maps fixed dice the other way round. The test now checks the mapping first. The module itself was working.

## 1.2.0
- Removed the daylight rule: it ended Light at once in scenes with low darkness, such as lit caves. The Light now stays on until the caster dismisses it, casts again, or the object is collected.
- Every Light Cantrip card is whispered to the GM and the players who own the caster or the object, with Error and Unexpected buttons. The cast card has Dismiss for the caster.
- Hit, miss and no-target results each get a card with report buttons.
- Self-test runs on a fully lit scene and checks the cast card.

## 1.1.0
- Error and Unclear buttons on every chat card, and "Report a problem" in the macro menu. Reports carry the Light's state, targets and the last 60 steps from this browser.
- Every step of a lit shot is logged: lit ammunition loaded or why not, fired or not, target, hit or miss.
- Firing with no target posts a chat card saying the light dropped at the shooter's feet.
- Live self-test run by usedtp Logger on each new version: cast, containers, follow, hit, follow target, collect, miss, dismiss.
- Requires usedtp Logger 1.1.2.

## 1.0.0
- First release: picker on cast, hand-off, ammo split and merge, lit projectiles (hit follows target, miss rolls 1d8 direction and 1d4 squares), collect after combat, cover and open containers, daylight rule, macro, usedtp Logger reporting.
