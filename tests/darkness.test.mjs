// Darkness puts out Light (2024 PHB p.260, Darkness): "If any of this spell's area overlaps with an area of Bright Light
// or Dim Light created by a spell of level 2 or lower, that other spell is dispelled." Light is a cantrip.
// Grid: 100 px = 5 ft. A Light shines 40 ft (800 px); Darkness fills a 15-ft sphere (300 px): they overlap under 55 ft.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
await env.fire("ready");
const api = game.modules.get("light-cantrip").api;
const { dispelledByDarkness } = await import("../scripts/geometry.mjs");
const { checkDarkness } = await import("../scripts/darkness.mjs");

const scene = env.scene({ id: "s1", name: "Crypt" });
const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
  { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 5, type: { value: "ammo" } } }
] });
const mage = env.actor({ id: "mage", name: "Mage", owners: ["p2"], items: [
  { id: "torch", name: "Torch", type: "loot", system: { quantity: 1 } },
  { id: "dark", name: "Darkness", type: "spell", system: { level: 2, identifier: "darkness" } },
  { id: "fog", name: "Fog Cloud", type: "spell", system: { level: 1, identifier: "fog-cloud" } }
] });
const archerTok = env.token(scene, archer, { x: 100, y: 100 }); // centre 150,150
env.token(scene, mage, { x: 3000, y: 100 }); // centre 3050,150, far from the archer
const records = () => game.settings.get("light-cantrip", "records");
const set = (k, v) => env.store.set(`light-cantrip.${k}`, v);
const ours = () => scene.lights.filter(l => l.getFlag("light-cantrip", "key"));
/** A darkness source as Foundry makes it: an AmbientLight with config.negative. */
const darkness = async (x, y, data = {}) => {
  const [d] = await scene.createEmbeddedDocuments("AmbientLight", [{ x, y, config: { negative: true, bright: 15, dim: 15 }, ...data }]);
  await settle();
  return d;
};
/**
 * The area dnd5e 6.1.2 makes when a spell is cast (template-placement.mjs): a Region named "<spell> [<user>]" with the
 * spell in flags.dnd5e.item and a circle shape in pixels. Darkness is a 15-ft sphere: 300 px here.
 */
const castArea = async (itemId, x, y, name) => {
  const item = mage.items.get(itemId);
  const [r] = await scene.createEmbeddedDocuments("Region", [{
    name: name ?? `${item?.name} [GM]`, shapes: [{ type: "circle", x, y, radius: 300, rotation: 0 }],
    flags: { dnd5e: { item: item?.uuid ?? "Actor.mage.Item.gone", spellLevel: item?.system.level ?? 2 } }
  }]);
  await settle();
  return r;
};
/** Let every chained timer run: a check ends a Light, the end schedules a reconcile, the reconcile moves a light. */
const settle = async () => { for (let i = 0; i < 4; i++) await env.wait(300); };
const endCards = () => env.cards().filter(c => c.getFlag("light-cantrip", "kind") === "end").map(c => c.content.replaceAll("&quot;", "\""));

beforeEach(async () => {
  env.clearTimers();
  env.setUser("gm");
  for (const k of Object.keys(records())) await api.end(k);
  const extra = scene.lights.filter(l => !l.getFlag("light-cantrip", "key")).map(l => l.id);
  if (extra.length) await scene.deleteEmbeddedDocuments("AmbientLight", extra);
  if (scene.regions.size) await scene.deleteEmbeddedDocuments("Region", scene.regions.map(r => r.id));
  const others = scene.tokens.filter(t => !["archer", "mage"].includes(t.actorId)).map(t => t.id);
  if (others.length) await scene.deleteEmbeddedDocuments("Token", others);
  await archerTok.update({ x: 100, y: 100, light: { negative: false, bright: 0, dim: 0 } });
  await archer.updateEmbeddedDocuments("Item", [{ _id: "bolts", "system.quantity": 5 }]);
  set("darknessEndsLight", true);
  await settle();
  for (const c of env.cards()) await c.delete();
});

/** Cast on the archer's bolt and wait until its light is on the scene. */
async function lightBolt() {
  await api.castOn({ caster: archer, itemId: "bolts" });
  await settle();
  assert.equal(ours().length, 1, "the Light shines on the scene");
}

test("rule: spheres overlap when the centres are closer than the two radii; touching edges do not", () => {
  const light = { key: "a", x: 0, y: 0, radius: 40 };
  const at = ft => ({ x: ft * 20, y: 0, radius: 15 }); // 100 px = 5 ft, so 20 px a foot
  assert.deepEqual(dispelledByDarkness([light], [at(54)], 0.05), ["a"]);
  assert.deepEqual(dispelledByDarkness([light], [at(55)], 0.05), [], "edges touch at 55 ft");
  assert.deepEqual(dispelledByDarkness([light], [{ x: 0, y: 0, elevation: 60, radius: 15 }], 0.05), [], "60 ft up is out of reach");
  assert.deepEqual(dispelledByDarkness([light], [{ x: 0, y: 0, radius: 0 }], 0.05), [], "a darkness source with no radius");
  assert.deepEqual(dispelledByDarkness([light], [at(10), at(20)], 0.05), ["a"], "two Darkness areas end it once");
});

test("a Darkness placed within 55 ft of a Light ends it; the object gets its name back and the card says why", async () => {
  await lightBolt();
  await darkness(150 + 1000, 150); // 50 ft away
  assert.equal(records()[archer.uuid], undefined, "the Light ended");
  assert.equal(ours().length, 0, "its scene light is gone");
  assert.equal(archer.items.get("bolts").system.quantity, 5, "the lit bolt went back into the stack");
  assert.ok(endCards().some(c => /reason\.darkness/.test(c)), "the end card gives the Darkness reason");
});

test("a Darkness more than 55 ft away leaves the Light on", async () => {
  await lightBolt();
  await darkness(150 + 1200, 150); // 60 ft away
  assert.ok(records()[archer.uuid], "the Light goes on");
  assert.equal(ours().length, 1);
});

test("carrying a Light into reach of a Darkness ends it", async () => {
  await lightBolt();
  await darkness(2500, 150);
  assert.ok(records()[archer.uuid], "still far away");
  await archerTok.update({ x: 1500 }); // centre 1550: 47.5 ft from the Darkness
  await settle();
  assert.equal(records()[archer.uuid], undefined);
});

test("only the Light the Darkness overlaps ends", async () => {
  await lightBolt();
  await api.castOn({ caster: mage, itemId: "torch" });
  await settle();
  await darkness(3050, 150); // on the mage
  assert.equal(records()[mage.uuid], undefined, "the torch's Light ended");
  assert.ok(records()[archer.uuid], "the bolt's Light, 145 ft away, goes on");
  assert.equal(mage.items.get("torch").name, "Torch");
});

test("a covered Light sheds no light, so Darkness leaves it; uncovered next to the Darkness, it ends", async () => {
  await lightBolt();
  await api.cover(archer.uuid);
  await settle();
  assert.equal(ours().length, 0, "covered: no scene light");
  await darkness(450, 150);
  assert.ok(records()[archer.uuid], "covered: the Light is not dispelled");
  await api.cover(archer.uuid);
  await settle();
  assert.equal(records()[archer.uuid], undefined, "uncovered inside the Darkness: dispelled");
});

test("a plain light, and a darkness source that is turned off, end nothing", async () => {
  await lightBolt();
  await scene.createEmbeddedDocuments("AmbientLight", [{ x: 200, y: 150, config: { bright: 20, dim: 40 } }]);
  await darkness(250, 150, { hidden: true });
  assert.ok(records()[archer.uuid]);
});

test("a token whose light is darkness (Darkness cast on an object a creature holds) ends a Light it reaches", async () => {
  await lightBolt();
  const gob = env.actor({ id: "gob", name: "Goblin" });
  env.token(scene, gob, { x: 600, y: 100, light: { negative: true, bright: 15, dim: 15 } });
  await env.fire("createToken", scene.tokens.contents.at(-1), {}, "gm");
  await settle();
  assert.equal(records()[archer.uuid], undefined);
});

test("setting off: Darkness puts out no Light", async () => {
  set("darknessEndsLight", false);
  await lightBolt();
  await darkness(250, 150);
  assert.ok(records()[archer.uuid]);
  assert.deepEqual(await checkDarkness(scene), []);
});

test("a cast Darkness spell: the area dnd5e draws within 55 ft of a Light ends it", async () => {
  await lightBolt();
  await castArea("dark", 150 + 1000, 150); // 50 ft away
  assert.equal(records()[archer.uuid], undefined, "the Light ended");
  assert.ok(endCards().some(c => /reason\.darkness/.test(c)), "the end card gives the Darkness reason");
  assert.equal(scene.regions.size, 1, "the spell's area is left as dnd5e made it");
});

test("a cast Darkness more than 55 ft away leaves the Light on; moved into reach, it ends it", async () => {
  await lightBolt();
  const r = await castArea("dark", 150 + 1200, 150); // 60 ft away
  assert.ok(records()[archer.uuid], "60 ft: the Light goes on");
  await r.update({ shapes: [{ type: "circle", x: 150 + 900, y: 150, radius: 300, rotation: 0 }] });
  await settle();
  assert.equal(records()[archer.uuid], undefined, "45 ft: the Light ended");
});

test("another spell's area, and a hand-drawn Region, end nothing", async () => {
  await lightBolt();
  await castArea("fog", 250, 150);
  await scene.createEmbeddedDocuments("Region", [{ name: "Darkness [GM]", shapes: [{ type: "circle", x: 250, y: 150, radius: 300 }] }]);
  await settle();
  assert.ok(records()[archer.uuid]);
});

test("a cast Darkness whose spell is gone is known by its name", async () => {
  await lightBolt();
  await castArea("gone", 250, 150, "Darkness [Player 1]");
  assert.equal(records()[archer.uuid], undefined);
});

test("a Light cast next to a Darkness already on the map ends", async () => {
  await castArea("dark", 450, 150);
  await api.castOn({ caster: archer, itemId: "bolts" });
  await settle();
  assert.equal(records()[archer.uuid], undefined);
});

test("setting off: a cast Darkness puts out no Light", async () => {
  set("darknessEndsLight", false);
  await lightBolt();
  await castArea("dark", 250, 150);
  assert.ok(records()[archer.uuid]);
});
