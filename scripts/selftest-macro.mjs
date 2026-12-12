/*
 * Live self-test steps that only a real world can run (1.9.1). Kept out of selftest.mjs so its Node run and coverage
 * stay as they are.
 * - "macro": the "Light Cantrip" macro with no token selected opens the GM list of Lights.
 * - "spelldata": what dnd5e's own Darkness spell makes when cast.
 */
import { MODULE_ID } from "./settings.mjs";

export async function macroSteps(t, { api, archer }) {
  await t.feature("macro", async () => {
    await t.step("the Light Cantrip macro with no token selected opens the GM list of Lights, with the archer's Light", async () => {
      if (game.user.character) return t.notRun(`this GM has a character assigned (${game.user.character.name}), so the macro opens that character's menu`);
      canvas.tokens?.releaseAll?.();
      const macro = game.macros.find(m => (m.command ?? "").includes(`"${MODULE_ID}")?.api?.menu()`));
      const how = macro ? `the macro "${macro.name}"` : "api.menu() (no Light Cantrip macro in the Macro Directory)";
      if (macro) macro.execute(); else api.menu();
      const table = await t.waitFor(() => document.querySelector("table.light-cantrip-roster"), { timeout: 10000, message: `the list of Lights opened from ${how}` });
      try {
        t.ok(table.textContent.includes(archer.name), `${how}: the list names the archer (${table.textContent.slice(0, 200)})`);
      } finally {
        const id = table.closest(".application")?.id;
        await foundry.applications.instances.get(id)?.close();
        await t.waitFor(() => !document.querySelector("table.light-cantrip-roster"), { message: "the list closed" });
      }
    });
  });

  await t.feature("spelldata", async () => {
    // dnd5e 6.1.2 source, packs/_source/spells24/2nd-level/darkness.yml: one utility activity, a 15-ft sphere template,
    // no effects, no light. So casting it places an area only; a Light ends when a darkness source is placed there.
    await t.step("dnd5e's Darkness spell makes an area only, no darkness source of its own", async () => {
      const pack = game.packs.get("dnd5e.spells24");
      if (!pack) return t.notRun("dnd5e.spells24 compendium not found");
      const entry = (await pack.getIndex()).find(e => e.name === "Darkness");
      if (!entry) return t.notRun("no Darkness spell in dnd5e.spells24");
      const spell = await pack.getDocument(entry._id);
      const activities = [...(spell.system.activities?.values?.() ?? [])].map(a => a.type);
      const lightChanges = [...spell.effects].flatMap(e => [...(e.system?.changes ?? e.changes ?? [])]).filter(c => /light|negative/i.test(c.key));
      t.ok(!lightChanges.length && !activities.includes("summon"),
        `Darkness (dnd5e ${game.system.version}): activities ${activities}, template ${spell.system.target?.template?.type ?? "none"}, `
        + `light changes ${JSON.stringify(lightChanges)}. If this fails, dnd5e now makes darkness itself: Light Cantrip can drop the placed-source step.`);
    });
  });
}
