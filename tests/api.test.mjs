// The module api (api.mjs): the macro menu, casting, who may press a card's buttons, and the report context.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const api = game.modules.get("light-cantrip").api;

const scene = env.scene({ id: "s1" }); // viewed: canvas.scene
const caster = env.actor({ id: "caster", name: "Caster", owners: ["p1"], items: [
  { id: "spell", name: "Light", type: "spell", system: { identifier: "light" } },
  { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 5, type: { value: "ammo" } } }
] });
const plain = env.actor({ id: "plain", name: "Plain", owners: ["p1"], items: [{ id: "torch", name: "Torch", type: "loot", system: { quantity: 1 } }] });
const ally = env.actor({ id: "ally", name: "Ally", owners: ["p2"], items: [{ id: "lamp", name: "Lamp", type: "loot", system: { quantity: 1 } }] });
const casterTok = env.token(scene, caster, { x: 100, y: 100 });
env.token(scene, plain, { x: 300, y: 100 });
env.token(scene, ally, { x: 200, y: 100 });
const spell = caster.items.get("spell");
let used = 0;
spell.use = async () => { used++; }; // dnd5e Item#use, not in the kit
const records = () => game.settings.get("light-cantrip", "records");
const rule = (k, v) => env.store.set(`light-cantrip.${k}`, v);
/** Open the macro menu and press the button with this action. */
const press = action => { env.answerDialogs(() => action); return api.menu(caster); };
const reports = () => env.logged.filter(e => e.level === "report");

beforeEach(async () => {
  env.clearTimers();
  env.setUser("gm");
  for (const k of Object.keys(records())) await api.end(k);
  for (const k of ["allowHomebrew", "allowHandoff"]) rule(k, false);
  for (const t of canvas.tokens.placeables) t.controlled = false;
  env.dialogs.length = 0;
  env.notes.length = 0;
  env.logged.length = 0;
  env.answerDialogs(() => null);
  used = 0;
  env.setUser("p1");
});

test("menu with no token selected and no character: a warning", async () => {
  await api.menu();
  assert.deepEqual(env.notes.map(n => n.message), ["LIGHTCANTRIP.menu.selectToken"]);
});

test("menu uses the selected token's actor", async () => {
  canvas.tokens.get(casterTok.id).controlled = true;
  await api.menu();
  assert.equal(used, 1, "no Light yet: the menu casts the spell");
});

test("cast uses the actor's Light spell, so its chat card and automation run", async () => {
  await api.cast(caster);
  assert.equal(used, 1);
  assert.equal(env.dialogs.length, 0, "the picker opens from the spell's use, not here");
});

test("cast without the spell: a player is told, a GM gets the picker", async () => {
  await api.cast(plain);
  assert.deepEqual(env.notes.map(n => n.message), [`LIGHTCANTRIP.menu.noSpell {"name":"Plain"}`]);
  env.setUser("gm");
  await api.cast(plain);
  assert.equal(env.dialogs.length, 1);
  assert.equal(env.dialogs[0].kind, "prompt");
});

test("menu on a carried Light: cover, dismiss, recast and report, no collect", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  await press(null);
  const actions = env.dialogs[0].options.buttons.map(b => b.action);
  assert.deepEqual(actions, ["cover", "dismiss", "recast", "report"]);
});

test("menu on a Light on the ground offers collect first", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  env.setUser("gm");
  const all = records();
  // As a shot does: the lit piece leaves the inventory and the Light lies on the scene.
  await caster.deleteEmbeddedDocuments("Item", [all[caster.uuid].itemId]);
  Object.assign(all[caster.uuid], { state: "ground", sceneId: scene.id, x: 150, y: 150 });
  await game.settings.set("light-cantrip", "records", all);
  env.setUser("p1");
  await press(null);
  const first = env.dialogs[0].options.buttons[0];
  assert.equal(first.action, "collect");
  assert.equal(first.default, true);
});

test("menu buttons: cover toggles, dismiss ends the Light", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  await press("cover");
  assert.equal(records()[caster.uuid].covered, true);
  env.dialogs.length = 0;
  await press(null);
  assert.equal(env.dialogs[0].options.buttons[0].label, "LIGHTCANTRIP.menu.uncover");
  await press("dismiss");
  assert.equal(records()[caster.uuid], undefined);
  assert.equal(caster.items.get("bolts").system.quantity, 5, "merged back");
});

test("menu recast casts the spell again", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  await press("recast");
  assert.equal(used, 1);
});

test("menu report opens the report dialog with the Light, without its item snapshot", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  assert.ok(records()[caster.uuid].snapshot, "the record keeps a snapshot");
  await press("report");
  const [r] = reports();
  assert.equal(r.msg, "error");
  assert.equal(r.data.record.key, caster.uuid);
  assert.equal(r.data.record.snapshot, undefined);
  assert.equal(r.data.records, undefined, "one Light, not the whole list");
});

test("report without a key lists every Light, the user's targets and selected tokens", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  game.user.targets = new Set([{ name: "Ally", id: "t1" }]);
  canvas.tokens.get(casterTok.id).controlled = true;
  try {
    await api.report("unclear");
  } finally {
    game.user.targets = new Set();
  }
  const [r] = reports();
  assert.equal(r.msg, "unclear");
  assert.deepEqual(r.data.records.map(x => x.key), [caster.uuid]);
  assert.ok(r.data.records.every(x => x.snapshot === undefined));
  assert.deepEqual(r.data.targets, [{ name: "Ally", id: "t1" }]);
  assert.deepEqual(r.data.controlled, [{ name: "Caster", id: casterTok.id }]);
});

test("records() is a copy: editing it changes no Light", async () => {
  await api.castOn({ caster, itemId: "bolts" });
  const copy = api.records();
  copy[caster.uuid].covered = true;
  assert.equal(api.record(caster.uuid).covered, false);
});

test("canControl: only the caster dismisses; the object's owner may also cover (hand-off)", async () => {
  rule("allowHomebrew", true); rule("allowHandoff", true);
  await api.castOn({ caster, owner: ally, itemId: "lamp" });
  const rec = api.record(caster.uuid);
  assert.equal(rec.ownerUuid, ally.uuid);
  env.setUser("p2");
  assert.equal(api.canControl(rec, "dismiss"), false);
  assert.equal(api.canControl(rec, "cover"), true);
  env.setUser("p1");
  assert.equal(api.canControl(rec, "dismiss"), true);
});

test("pick opens the picker for the selected token's actor", async () => {
  canvas.tokens.get(casterTok.id).controlled = true;
  await api.pick();
  assert.equal(env.dialogs.length, 1);
  assert.match(env.dialogs[0].options.window.title, /Caster/);
});
