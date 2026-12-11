// GM-side behaviour on the shared Foundry mock: cast, cover, end, scene lights.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
const { registerSettings } = await import("../scripts/settings.mjs");
registerSettings();
const main = await import("../scripts/main.mjs");
await env.fire("init");
await env.fire("ready");
const api = game.modules.get("light-cantrip")?.api ?? main.api;
assert.ok(api, "api set at init");

const scene = env.scene({ id: "s1" });
const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
  { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 20, type: { value: "ammo" } } },
  { id: "torch", name: "Torch", type: "loot", system: { quantity: 1 } }
] });
const archerTok = env.token(scene, archer, { x: 200, y: 200 });
const records = () => game.settings.get("light-cantrip", "records");
const ours = () => scene.lights.filter(l => l.getFlag("light-cantrip", "key"));

test("every script file loads", async () => {
  for (const f of ["attack", "cards", "diag", "geometry", "gm", "main", "net", "picker", "selftest", "settings"]) {
    await import(`../scripts/${f}.mjs`);
  }
});

test("cast on a stack splits one piece off and lights it", async () => {
  await api.castOn({ caster: archer, itemId: "bolts", color: "#ffcc66" });
  const rec = records()[archer.uuid];
  assert.equal(rec.state, "carried");
  assert.equal(rec.split, true);
  assert.equal(archer.items.get("bolts").system.quantity, 19);
  const lit = archer.items.get(rec.itemId);
  assert.equal(lit.system.quantity, 1);
  assert.equal(lit.name, "Bolts (Lit)");
  await env.wait();
  assert.equal(ours().length, 1, "one light on the scene");
  const c = { x: archerTok.x + 50, y: archerTok.y + 50 };
  assert.deepEqual([ours()[0].x, ours()[0].y], [c.x, c.y], "light at the archer");
  assert.ok(env.cards().some(c => c.flags["light-cantrip"].kind === "cast"), "cast card posted");
});

test("cover hides the light, uncover brings it back", async () => {
  await api.cover(archer.uuid);
  await env.wait();
  assert.equal(ours().length, 0);
  await api.cover(archer.uuid);
  await env.wait();
  assert.equal(ours().length, 1);
});

test("dismiss merges the piece back and removes the light", async () => {
  await api.dismiss(archer.uuid);
  await env.wait();
  assert.equal(records()[archer.uuid], undefined);
  assert.equal(archer.items.get("bolts").system.quantity, 20);
  assert.ok(!archer.items.find(i => i.name.endsWith("(Lit)")));
  assert.equal(ours().length, 0);
});

test("a single item is renamed, then gets its name back", async () => {
  await api.castOn({ caster: archer, itemId: "torch" });
  assert.equal(archer.items.get("torch").name, "Torch (Lit)");
  await api.dismiss(archer.uuid);
  assert.equal(archer.items.get("torch").name, "Torch");
  // Foundry keeps a flag set to null as null; the old mock deleted it.
  assert.equal(archer.items.get("torch").getFlag("light-cantrip", "lit"), null, "no Light key left on the item");
});
