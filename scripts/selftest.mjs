import { MODULE_ID, cfg, houseRule, registerSettings } from "./settings.mjs";
import { tokenCenter } from "./geometry.mjs";
import { startDryRun } from "./copy.mjs";
import { api as branchApi } from "./api.mjs";
import { registerAll } from "./wire.mjs";
import { rosterRows } from "./roster.mjs";
import { macroSteps } from "./selftest-macro.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * A test archer lights one crossbow bolt, fires it at a test goblin (hit, then miss), and the light must land where
 * the rules in force say. Features (run one with the dry run's `only`): card, containers, follow, shots, darkness.
 * Casting is setup and dismissing is the last setup step, so each feature runs alone.
 */

const records = () => cfg.records ?? {};
const lightsFor = (scene, key) => scene.lights.filter(l => l.getFlag(MODULE_ID, "key") === key);
const near = (a, b, tol = 2) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

export async function suite(t) {
  if (!game.packs.get("dnd5e.equipment24")) return t.skip("dnd5e.equipment24 compendium not found");
  const api = game.modules.get(MODULE_ID).api;
  // Darkness 0 on purpose: the Light must stay on whatever the scene lighting is.
  const scene = await t.scene({ environment: { darknessLevel: 0 } });
  const size = scene.grid.size;

  const archer = await t.actor({ name: "Test Archer", type: "character", prototypeToken: { actorLink: true, disposition: 1 } });
  const goblin = await t.actor({
    name: "Test Goblin", type: "npc",
    prototypeToken: { actorLink: true, disposition: -1 },
    system: { attributes: { ac: { calc: "flat", flat: 12 }, hp: { value: 20, max: 20 } } }
  });
  const made = await t.items(archer, "dnd5e.equipment24", ["Light Crossbow", "Bolts", "Backpack", "Quiver"]);
  const byName = name => made.find(i => i.name === name);
  const crossbow = byName("Light Crossbow"), bolts = byName("Bolts"), backpack = byName("Backpack"), quiver = byName("Quiver");
  if (!crossbow || !bolts || !backpack || !quiver) throw new Error("an item was not made");
  const archerTok = await t.token(archer, { x: 100, y: 100 });
  const goblinTok = await t.token(goblin, { x: 600, y: 100 });
  const key = archer.uuid;
  const activity = crossbow.system.activities.find(a => a.type === "attack");
  const startQty = bolts.system.quantity;

  // Which fixed random value gives which face depends on how Foundry maps randomUniform to dice (v14 maps 0.999 to a 1).
  // Probe once, then pick the value for the face we want. The same value drives every die in the roll.
  const probe = CONFIG.Dice.randomUniform;
  CONFIG.Dice.randomUniform = () => 0.999;
  const inverse = (await new Roll("1d20").evaluate()).total === 1;
  CONFIG.Dice.randomUniform = probe;
  const uFor = (face, faces = 20) => { const u = (face - 0.5) / faces; return inverse ? 1 - u : u; };

  const fire = async face => {
    t.fixDice(uFor(face));
    t.target(goblinTok);
    await activity.rollAttack({}, { configure: false }, {});
  };

  await t.step("cast splits one bolt off and lights it on the archer", async () => {
    await api.castOn({ caster: archer, itemId: bolts.id, color: "#ffcc66" });
    const rec = await t.waitFor(() => records()[key], { message: "Light record" });
    t.equal(rec.state, "carried", "state");
    t.ok(rec.split, "a stack should split");
    t.equal(archer.items.get(bolts.id).system.quantity, startQty - 1, "stack after split");
    t.equal(archer.items.get(rec.itemId)?.system.quantity, 1, "lit piece quantity");
    const light = await t.waitFor(() => lightsFor(scene, key)[0], { message: "light on scene" });
    t.ok(near(light, tokenCenter(archerTok, size)), "light at the archer");
    await new Promise(r => setTimeout(r, 1500));
    t.ok(records()[key] && lightsFor(scene, key).length === 1, "light still on 1.5 s later on a bright scene");
  });

  await t.feature("card", async () => {
    await t.step("cast card is whispered to the GM with Dismiss, Error and Unexpected", async () => {
      const msg = await t.waitFor(() => game.messages.find(m => m.getFlag(MODULE_ID, "kind") === "cast" && m.getFlag(MODULE_ID, "key") === key), { message: "cast card" });
      t.ok(msg.whisper.includes(game.user.id), "whispered to the GM");
      for (const a of ["dismiss", "report-error", "report-unclear"]) t.ok(msg.content.includes(`data-lc-action="${a}"`), `card has ${a}`);
    });
    await t.step("the GM list of Lights shows the bolt, carried by the archer, with its time left", async () => {
      const rows = rosterRows(records(), game.time.worldTime, houseRule("untilDismissed"));
      const row = rows.find(r => r.key === key);
      t.ok(row, `the list has the archer's Light (${rows.length} rows)`);
      t.equal(row?.state, "carried", "state");
      t.equal(row?.holder, archer.name, "holder");
      if (houseRule("untilDismissed")) t.equal(row?.left, null, "until dismissed: no time limit");
      else t.ok(row?.left > 0 && row?.left <= 3600, `time left within the hour (${row?.left} s)`);
    });
  });

  await macroSteps(t, { api, archer });

  await t.feature("containers", async () => {
    await t.step("a closed backpack covers the light, a quiver does not", async () => {
      const lit = archer.items.get(records()[key].itemId);
      await lit.update({ "system.container": backpack.id });
      await t.waitFor(() => !lightsFor(scene, key).length, { message: "light gone in backpack" });
      await lit.update({ "system.container": quiver.id });
      await t.waitFor(() => lightsFor(scene, key).length === 1, { message: "light back in quiver" });
      await lit.update({ "system.container": null });
    });
  });

  await t.feature("follow", async () => {
    await t.step("light follows the archer", async () => {
      await archerTok.update({ x: 200 });
      await t.waitFor(() => { const l = lightsFor(scene, key)[0]; return l && near(l, tokenCenter(archerTok, size)); }, { message: "light moved with archer" });
    });
  });

  // Where a shot's light lands depends on the house rules this world has on; the test checks whichever applies.
  const sticks = houseRule("hitSticks");
  const scatters = houseRule("missScatter");
  const targetSpace = () => tokenCenter(goblinTok, size);

  await t.feature("shots", async () => {
    await t.step(sticks ? "a hit sticks the light to the target (house rule)" : "a hit leaves the light in the target's space", async () => {
      await fire(20); // natural 20
      const want = sticks ? "attached" : "ground";
      const rec = await t.waitFor(() => records()[key]?.state === want && records()[key], { timeout: 10000, message: `record ${want}` });
      if (sticks) t.equal(rec.tokenId, goblinTok.id, "attached to the goblin");
      await t.waitFor(() => { const l = lightsFor(scene, key)[0]; return l && near(l, targetSpace()); }, { message: "light at the goblin" });
    });

    if (sticks) {
      await t.step("the light moves with the target", async () => {
        await goblinTok.update({ y: 300 });
        await t.waitFor(() => { const l = lightsFor(scene, key)[0]; return l && near(l, tokenCenter(goblinTok, size)); }, { message: "light followed goblin" });
      });
    }

    await t.step("collect brings the bolt back still lit", async () => {
      await api.collect(key);
      const rec = await t.waitFor(() => records()[key]?.state === "carried" && records()[key], { message: "carried again" });
      t.equal(archer.items.get(rec.itemId)?.system.quantity, 1, "lit bolt back with the archer");
      t.equal(archer.items.get(bolts.id).system.quantity, startQty - 1, "stack unchanged");
      await t.waitFor(() => { const l = lightsFor(scene, key)[0]; return l && near(l, tokenCenter(archerTok, size)); }, { message: "light back at the archer" });
    });

    await t.step(scatters ? "a miss lands 1d4 squares away in the 1d8 direction (house rule)" : "a miss leaves the light in the target's space", async () => {
      await fire(1); // natural 1; the same value makes the d8 and d4 roll 1: North, 1 square
      const rec = await t.waitFor(() => records()[key]?.state === "ground" && records()[key], { timeout: 10000, message: "record on ground" });
      const c = targetSpace();
      const want = scatters ? { x: c.x, y: c.y - size } : c;
      t.ok(near(rec, want), `landed at ${want.x},${want.y} (got ${rec.x},${rec.y})`);
      await t.waitFor(() => lightsFor(scene, key).length === 1, { message: "light on the ground" });
    });
  });

  await t.step("dismiss ends the Light and leaves no light behind", async () => {
    await api.dismiss(key);
    await t.waitFor(() => !records()[key] && !lightsFor(scene, key).length, { message: "Light ended" });
  });

  // 2024 PHB p.260: Darkness dispels a Light whose light it overlaps. Reads the world's setting; never changes it.
  await t.feature("darkness", async () => {
    const on = cfg.darknessEndsLight !== false;
    await t.step(on ? "a darkness source next to the archer puts the Light out" : "setting off: a darkness source leaves the Light on", async () => {
      await api.castOn({ caster: archer, itemId: bolts.id });
      await t.waitFor(() => records()[key] && lightsFor(scene, key).length === 1, { message: "Light on again" });
      const c = tokenCenter(archerTok, size);
      const [dark] = await scene.createEmbeddedDocuments("AmbientLight", [{ x: c.x + size * 2, y: c.y, config: { negative: true, bright: 15, dim: 15 } }]);
      t.ok(dark?.config?.negative === true, `the darkness source is negative (${dark?.config?.negative})`);
      if (on) {
        await t.waitFor(() => !records()[key] && !lightsFor(scene, key).length, { timeout: 10000, message: "Light dispelled" });
        const card = game.messages.find(m => m.getFlag(MODULE_ID, "kind") === "end" && m.getFlag(MODULE_ID, "key") === key
          && m.content.includes(game.i18n.localize("LIGHTCANTRIP.card.reason.darkness")));
        t.ok(card, "the end card gives the Darkness reason");
      } else {
        await new Promise(r => setTimeout(r, 1500));
        t.ok(records()[key] && lightsFor(scene, key).length === 1, "the Light is still on 1.5 s later");
        await api.dismiss(key);
        await t.waitFor(() => !records()[key], { message: "Light ended" });
      }
      await dark.delete();
    });

    // dnd5e 6.1.2 draws a cast Darkness as a Region only (template-placement.mjs). Only the map click is replaced:
    // dnd5e builds the Region from the spell itself, 2 squares from the archer.
    await t.step(on ? "dnd5e's Darkness spell, cast 2 squares from the archer, puts the Light out"
      : "setting off: dnd5e's Darkness spell leaves the Light on", async () => {
      const Placement = globalThis.dnd5e?.canvas?.TemplatePlacement;
      if (!Placement?.fromActivity) return t.notRun("dnd5e.canvas.TemplatePlacement not found");
      const [spell] = await t.items(archer, "dnd5e.spells24", ["Darkness"]);
      if (!spell) return t.notRun("no Darkness spell in dnd5e.spells24");
      const area = [...spell.system.activities].find(a => a.target?.template?.type);
      let region = null;
      try {
        await api.castOn({ caster: archer, itemId: bolts.id });
        await t.waitFor(() => records()[key] && lightsFor(scene, key).length === 1, { message: "Light on again" });
        const c = tokenCenter(archerTok, size);
        const place0 = Placement.place;
        Placement.place = async () => [{ type: "circle", x: c.x + size * 2, y: c.y, radius: 15 * size / scene.grid.distance, rotation: 0 }];
        try { [region] = await Placement.fromActivity(area) ?? []; } finally { Placement.place = place0; }
        t.equal(region?.documentName, "Region", `the cast made a Region (flags ${JSON.stringify(region?.flags?.dnd5e ?? null)})`);
        if (on) {
          await t.waitFor(() => !records()[key] && !lightsFor(scene, key).length, { timeout: 10000, message: "Light dispelled by the cast Darkness" });
        } else {
          await new Promise(r => setTimeout(r, 1500));
          t.ok(records()[key] && lightsFor(scene, key).length === 1, "the Light is still on 1.5 s later");
        }
      } finally {
        if (region && scene.regions.get(region.id)) await region.delete();
        if (records()[key]) {
          await api.dismiss(key);
          await t.waitFor(() => !records()[key], { message: "Light ended" });
        }
        if (archer.items.get(spell.id)) await spell.delete();
      }
    });
  });
}

/**
 * How usedtp Logger's shared dry run (UsedtpLogger.selfTest.dryRun) runs a branch before it is installed.
 * The branch registers its settings, hooks and GM requests and becomes the copy that acts (copy.mjs), so the
 * installed copy stands aside. Afterwards the installed copy acts again; the branch's hooks stay until reload but
 * do nothing. The world must run Light Cantrip 1.7.0 or newer, or both copies act during the run.
 */
export async function dryRunSetup() {
  const mod = game.modules.get(MODULE_ID);
  const installedApi = mod.api;
  const stop = startDryRun();
  try {
    registerSettings();
    registerAll(branchApi);
    mod.api = branchApi;
  } catch (err) {
    stop();
    mod.api = installedApi;
    throw err;
  }
  return { suite, title: "Light Cantrip", cleanup: () => { mod.api = installedApi; stop(); } };
}
