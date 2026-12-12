// The object picker (picker.mjs): which objects it offers, the hand-off house rule, and what the choice sends the GM.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const api = game.modules.get("light-cantrip").api;
const { openPicker } = await import("../scripts/picker.mjs");

const scene = env.scene({ id: "s1" }); // viewed: canvas.scene
const ammo = (id, name, quantity) => ({ id, name, type: "consumable", system: { quantity, type: { value: "ammo" } } });
const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
  { id: "torch", name: "Torch", type: "loot", system: { quantity: 1 } },
  ammo("bolts", "Bolts", 20),
  ammo("arrows", "Arrows", 0),
  { id: "old", name: "Lamp (Lit)", type: "loot", system: { quantity: 1 } },
  { id: "spell", name: "Light", type: "spell", system: { identifier: "light" } },
  { id: "x", name: "<b>Bad</b>", type: "tool", system: {} }
] });
const ally = env.actor({ id: "ally", name: "Ally", owners: ["p2"], items: [{ id: "lamp", name: "Lamp", type: "loot", system: { quantity: 1 } }] });
const far = env.actor({ id: "far", name: "Far", owners: ["p2"], items: [{ id: "rope", name: "Rope", type: "loot", system: { quantity: 1 } }] });
const foe = env.actor({ id: "foe", name: "Foe", type: "npc", items: [{ id: "club", name: "Club", type: "weapon", system: { quantity: 1 } }] });
const empty = env.actor({ id: "empty", name: "Empty", owners: ["p1"], items: [] });
env.token(scene, archer, { x: 100, y: 100 });
env.token(scene, ally, { x: 200, y: 100 });
env.token(scene, far, { x: 900, y: 100 });
env.token(scene, foe, { x: 100, y: 200, disposition: -1 });
const records = () => game.settings.get("light-cantrip", "records");
const rule = (k, v) => env.store.set(`light-cantrip.${k}`, v);
/** The picker's options as [group label, option value, option text]. */
const options = d => [...d.options.content.matchAll(/<optgroup label="([^"]*)">(.*?)<\/optgroup>/gs)]
  .flatMap(([, label, body]) => [...body.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(([, v, t]) => [label, v, t]));

beforeEach(async () => {
  env.clearTimers();
  env.setUser("gm");
  for (const k of Object.keys(records())) await api.end(k);
  for (const k of ["allowHomebrew", "allowHandoff"]) rule(k, false);
  env.dialogs.length = 0;
  env.notes.length = 0;
  env.answerDialogs(() => null);
  env.setUser("p1");
});

test("no caster: a warning, no window", async () => {
  await openPicker(null);
  assert.deepEqual(env.notes.map(n => n.message), ["LIGHTCANTRIP.picker.noCaster"]);
  assert.equal(env.dialogs.length, 0);
});

test("no object to light: a warning, no window", async () => {
  await openPicker(empty);
  assert.deepEqual(env.notes.map(n => n.message), ["LIGHTCANTRIP.picker.nothing"]);
  assert.equal(env.dialogs.length, 0);
});

test("offers physical objects only: projectiles first, then by name, none used up or already lit", async () => {
  await openPicker(archer);
  const opts = options(env.dialogs[0]);
  assert.deepEqual(opts.map(o => o[1]), [`${archer.uuid}|bolts`, `${archer.uuid}|x`, `${archer.uuid}|torch`]);
  assert.match(opts[0][2], /^Bolts \(20\) \[LIGHTCANTRIP\.picker\.projectile\]$/, "quantity and projectile tag");
  assert.equal(opts[2][2], "Torch", "a single object shows no quantity");
});

test("names are escaped in the window", async () => {
  await openPicker(archer);
  const html = env.dialogs[0].options.content;
  assert.ok(!html.includes("<b>Bad</b>"));
  assert.ok(html.includes("&lt;b&gt;Bad&lt;/b&gt;"));
});

test("the choice casts on that object with that color, through the GM", async () => {
  env.answerDialogs(env.submit({ target: `${archer.uuid}|bolts`, color: "#336699" }));
  const out = await openPicker(archer);
  assert.deepEqual(out, { key: archer.uuid });
  const rec = records()[archer.uuid];
  assert.equal(rec.ownerUuid, archer.uuid);
  assert.equal(rec.color, "#336699");
  assert.equal(archer.items.get("bolts").system.quantity, 19, "one bolt split off and lit");
  assert.equal(game.settings.get("light-cantrip", "defaultColor"), "#336699", "the color is offered next time");
});

test("closing the window casts nothing", async () => {
  assert.equal(await openPicker(archer), null);
  assert.equal(records()[archer.uuid], undefined);
});

test("PHB: no hand-off, so allies' objects are not offered", async () => {
  await openPicker(archer);
  assert.ok(options(env.dialogs[0]).every(o => o[1].startsWith(archer.uuid)));
});

test("hand-off house rule: a friendly token within reach offers its objects; far and hostile ones do not", async () => {
  rule("allowHomebrew", true); rule("allowHandoff", true);
  await openPicker(archer);
  const opts = options(env.dialogs[0]);
  const handed = opts.filter(o => !o[1].startsWith(archer.uuid));
  assert.deepEqual(handed.map(o => o[1]), [`${ally.uuid}|lamp`]);
  assert.ok(handed[0][0].startsWith("LIGHTCANTRIP.picker.handoffFrom") && handed[0][0].includes("Ally"), "grouped under the ally's name");
  assert.ok(env.dialogs[0].options.content.includes("LIGHTCANTRIP.picker.handoffHint"));
  assert.ok(!opts.some(o => o[1].startsWith(foe.uuid) || o[1].startsWith(far.uuid)));
});

test("hand-off house rule: picking an ally's object lights it for the caster", async () => {
  rule("allowHomebrew", true); rule("allowHandoff", true);
  env.answerDialogs(env.submit({ target: `${ally.uuid}|lamp`, color: "#ffe7b3" }));
  assert.deepEqual(await openPicker(archer), { key: archer.uuid });
  assert.equal(records()[archer.uuid].ownerUuid, ally.uuid);
});

test("casting the Light spell opens the picker in the caster's browser", async () => {
  Hooks.callAll("dnd5e.postUseActivity", { item: archer.items.get("spell"), actor: archer });
  await env.settle();
  assert.equal(env.dialogs.length, 1);
  assert.equal(env.dialogs[0].kind, "prompt");
  Hooks.callAll("dnd5e.postUseActivity", { item: archer.items.get("torch"), actor: archer });
  await env.settle();
  assert.equal(env.dialogs.length, 1, "another item's use opens nothing");
});
