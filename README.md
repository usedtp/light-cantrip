# Light Cantrip

Foundry VTT v14 (build 370) and dnd5e 6.0.6. Runs the 2024 PHB Light cantrip.

Requires **usedtp Logger** 1.9.0 or newer (installed automatically as a dependency).

## Install
Manifest URL: `https://github.com/usedtp/light-cantrip/releases/latest/download/module.json`

## Use
- **Cast Light from the spell sheet.** The picker opens: choose the object and a color.
- **Or use the "Light Cantrip" macro** (created in the Macro Directory; drag it to the hotbar).
  - No active Light: casts it.
  - Active Light: Collect, Cover/Uncover, Dismiss, Cast again (and All Lights for the GM).
  - GM with no token selected: the list of every active Light.
- **All Lights (GM):** one window with every active Light: the object, who carries it (or the creature it is stuck in, or the ground, with the scene), the caster and the game time left. Dismiss ends one Light; the list opens again with the rest.
- **Cast card** (whispered to the caster's player and the GM): Cover/Uncover, Dismiss, Error, Unexpected. Dismiss shows for the caster's player and the GM only.
- A GM must be logged in. The GM's browser makes the item and light changes.

## Rules (2024 PHB p.379)
- One Large or smaller object that isn't worn or carried by someone else. Bright 20 ft, dim 20 ft more.
- Lasts 1 hour of game time. Covering it blocks the light. Casting again ends the old Light. The caster can dismiss it at any time (PHB ch.7, Duration). Scene lighting never ends it.
- Darkness (PHB p.260): a Darkness spell whose 15-ft sphere overlaps the Light's light (40 ft) dispels it. Any darkness source on the scene (ambient, or a token's light) counts as the Darkness spell; walls are not counted. dnd5e's own Darkness spell places only its area when cast (dnd5e 6.1.2 data), not a darkness source, so place a darkness light over that area for the Light to end. Setting "Darkness puts out Light" (on) turns this off for maps that use darkness sources as plain shadow.

## How it behaves
- **Stacks:** lighting one arrow splits off "Arrow (Lit)" (qty 1). When the Light ends it merges back into the stack.
- **Firing:** the lit arrow is preselected in the attack dialog. Thrown weapons work the same way.
  - **Hit or miss:** the light ends up in the target's space.
  - **No target:** the light drops at the shooter's feet.
  - **Returning weapons:** keep their light.
- **Collect:** when combat ends (or right away outside combat), a Collect button appears. The arrow comes back lit and the Light goes on.
- **Containers:** inside an open container (name contains a word from the "Open containers" setting, default Quiver) it still shines. Inside any other container it is covered.

## House rules (GM settings)
- **Allow house rules (homebrew)** (default off). While off, Light follows the 2024 PHB only and the rules below do nothing.
- **Goes dark when it changes hands** (default off). Dragging or trading the lit object to another character ends the Light. Firing and hand-off don't count.
- **Hand-off from an ally** (default off). Pick an ally's item when they are within reach (5 ft). They hand it over, it is lit, it goes back.
- **Light lasts until dismissed** (default off). No 1-hour limit.
- **A lit shot that hits sticks to the target** (default off). The light moves with the target.
- **A lit shot that misses scatters** (default off). The player's browser rolls 1d8 for direction (1 N, 2 NE, 3 E, 4 SE, 5 S, 6 SW, 7 W, 8 NW) and 1d4 for squares from the target. The light lands there.

With the optional [Table Rules](https://github.com/usedtp/table-rules) module on, these settings are edited in its window and leave this module's settings page. With it off, they show here. Values are stored by this module either way.

## Reporting a problem
- **Error / Unexpected buttons** at the bottom of every Light Cantrip chat card: cast, hit, miss, no target, ended, collect. Every card is whispered to the GM and the players who own the caster or the object.
- **Macro menu:** "Report a problem" while a Light is active.
- **Anywhere:** Game Settings > Configure Settings > usedtp Logger > Error / Unclear.
- A report carries the Light's state, your targets and selected tokens, and this browser's last 60 Light Cantrip steps, so it shows what happened just before the problem.
- GM: read reports in Game Settings > Configure Settings > usedtp Logger > Open logs. Export JSON to send them on.

## Logs and self-test
- Errors, warnings and actions go to `Data/usedtp-logs/light-cantrip/` through usedtp Logger.
- On the first load of each new version, usedtp Logger runs a self-test in a hidden scene: a test archer lights a bolt, it is covered in a backpack and shown in a quiver, follows the archer, is fired for a hit and a miss (where the light lands follows the house rules that are on), collected still lit, and dismissed. The GM gets a whispered result.
- Test a branch before it is installed, from a GM macro or the console: `UsedtpLogger.selfTest.dryRun({ repo: "light-cantrip", sha: "<full commit>" })`. Add `only: ["shots"]` to run one part: `card`, `containers`, `follow` or `shots`. The world must already run Light Cantrip 1.7.0 or newer; reload the page after a dry run.

## API
`game.modules.get("light-cantrip").api`: `menu(actor)`, `cast(actor)`, `pick(actor)`, `records()`, `cover(key)`, `dismiss(key)`, `collect(key)`, `end(key)` (GM), `lights()` (GM: the list of every Light), `report(category)`.
