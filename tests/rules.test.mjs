// 2024 PHB defaults and the house rules that change them: 1-hour duration, hand-off, shot landing, collect.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
game.time = { worldTime: 1000 };
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const api = game.modules.get("light-cantrip").api;
const { expire, DURATION_S } = await import("../scripts/gm.mjs");

const scene = env.scene({ id: "s1" });
const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
  { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 10, type: { value: "ammo" } } }
] });
const ally = env.actor({ id: "ally", name: "Ally", owners: ["p2"], items: [{ id: "lamp", name: "Lamp", type: "loot", system: { quantity: 1 } }] });
const goblin = env.actor({ id: "gob", name: "Goblin", type: "npc", items: [] });
env.token(scene, archer, { gx: 1, gy: 1 });
env.token(scene, ally, { gx: 2, gy: 1 });
const gobTok = env.token(scene, goblin, { gx: 6, gy: 1, disposition: -1 });
gobTok.actor.system = { attributes: { ac: { value: 12 } } };
const records = () => game.settings.get("light-cantrip", "records");
const key = archer.uuid;
const rule = (k, v) => env.store.set(`light-cantrip.${k}`, v);
const HOUSE = ["allowHomebrew", "allowHandoff", "untilDismissed", "hitSticks", "missScatter"];

beforeEach(async () => {
  env.setUser("gm");
  for (const k of Object.keys(records())) await api.end(k);
  for (const k of HOUSE) rule(k, false);
  game.time.worldTime = 1000;
  env.notes.length = 0;
  env.cards.length = 0;
});

/** Fire the archer's lit bolt at the goblin as the shooter's browser does. */
async function shoot({ total, crit = false, fumble = false }) {
  const rec = records()[key];
  // dnd5e uses up the ammunition before postRollAttack; the last piece is deleted.
  const ammo = archer.items.get(rec.itemId);
  if (ammo.system.quantity > 1) await archer.updateEmbeddedDocuments("Item", [{ _id: ammo.id, "system.quantity": ammo.system.quantity - 1 }]);
  else await archer.deleteEmbeddedDocuments("Item", [ammo.id]);
  game.user.targets = new Set([{ document: gobTok }]);
  globalThis.canvas = { scene };
  const crossbow = { name: "Crossbow", actor: archer, system: { properties: new Set(["amm"]) } };
  const roll = { total, isCritical: crit, isFumble: fumble, options: { ammunition: rec.itemId } };
  await env.fire("dnd5e.postRollAttack", [roll], { subject: { actor: archer, item: crossbow } });
  await env.settle(20);
  return records()[key];
}

test("Light lasts 1 hour of game time (LC-5)", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  assert.equal(records()[key].startedWorld, 1000);
  assert.deepEqual(await expire(1000 + DURATION_S - 1), [], "still on just before the hour");
  assert.deepEqual(await expire(1000 + DURATION_S), [key], "ends at the hour");
  assert.equal(records()[key], undefined);
  assert.equal(archer.items.get("bolts").system.quantity, 10, "bolt merged back");
  assert.ok(env.cards.some(c => c.content.includes("LIGHTCANTRIP.card.reason.expired")), "end card says why");
});

test("the 'until dismissed' house rule keeps it on past the hour", async () => {
  rule("allowHomebrew", true); rule("untilDismissed", true);
  await api.castOn({ caster: archer, itemId: "bolts" });
  assert.deepEqual(await expire(1000 + 10 * DURATION_S), []);
  assert.ok(records()[key]);
});

test("a Light from before 1.6.0 gets its hour from now", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  const all = records();
  delete all[key].startedWorld;
  all[key].startedAt = Date.now();
  await game.settings.set("light-cantrip", "records", all);
  assert.deepEqual(await expire(5000), []);
  assert.equal(records()[key].startedWorld, 5000);
});

test("hand-off is off by default, a house rule when on (LC-6)", async () => {
  await api.castOn({ caster: archer, owner: ally, itemId: "lamp" });
  assert.equal(records()[key], undefined);
  assert.ok(env.notes.some(n => n.message === "LIGHTCANTRIP.err.handoffOff"));
  rule("allowHandoff", true);
  await api.castOn({ caster: archer, owner: ally, itemId: "lamp" });
  assert.equal(records()[key], undefined, "needs Allow house rules too");
  rule("allowHomebrew", true);
  await api.castOn({ caster: archer, owner: ally, itemId: "lamp" });
  assert.equal(records()[key]?.ownerUuid, ally.uuid);
});

test("PHB: hit or miss, the light ends up in the target's space, no dice (LC-7)", async () => {
  const space = { x: gobTok.x + 50, y: gobTok.y + 50 };
  await api.castOn({ caster: archer, itemId: "bolts" });
  let rec = await shoot({ total: 20 });
  assert.equal(rec.state, "ground");
  assert.deepEqual([rec.x, rec.y], [space.x, space.y]);
  await api.collect(key);
  rec = await shoot({ total: 2 });
  assert.equal(rec.state, "ground");
  assert.deepEqual([rec.x, rec.y], [space.x, space.y]);
  assert.ok(!env.cards.some(c => c.rolls?.length), "no scatter dice rolled");
});

test("house rules: a hit sticks, a miss scatters", async () => {
  rule("allowHomebrew", true); rule("hitSticks", true); rule("missScatter", true);
  let face = 1;
  globalThis.Roll = class { constructor(f) { this.formula = f; } async evaluate() { this.total = face; return this; } };
  await api.castOn({ caster: archer, itemId: "bolts" });
  let rec = await shoot({ total: 20 });
  assert.equal(rec.state, "attached");
  assert.equal(rec.tokenId, gobTok.id);
  await api.collect(key);
  rec = await shoot({ total: 2 });
  assert.equal(rec.state, "ground");
  assert.deepEqual([rec.x, rec.y], [gobTok.x + 50, gobTok.y + 50 - 100], "d8 1 = north, d4 1 = one square");
});

test("collect brings the object back still lit (LC-10)", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  await shoot({ total: 20 });
  assert.equal(await api.collect(key), true);
  const rec = records()[key];
  assert.equal(rec.state, "carried");
  const back = archer.items.get(rec.itemId);
  assert.equal(back.name, "Bolts (Lit)");
  assert.equal(back.system.quantity, 1);
  assert.equal(back.getFlag("light-cantrip", "lit"), key);
  assert.equal(archer.items.get("bolts").system.quantity, 9, "stack unchanged while lit");
  await api.dismiss(key);
  assert.equal(archer.items.get("bolts").system.quantity, 10, "merges back on dismiss");
});

test("a shot logs one info entry, the rest at debug level (LC-17)", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  const seen = [];
  const spy = { ...Object.fromEntries(["debug", "info", "warn", "unclear"].map(l => [l, (...a) => seen.push([l, a[0]])])),
    error: (m, e) => seen.push(["error", m, e]), async guard(l, fn) { return fn(); }, trace: () => [] };
  globalThis.UsedtpLogger.forModule = () => spy;
  try {
    await shoot({ total: 25 });
  } finally {
    delete globalThis.UsedtpLogger.forModule;
  }
  const infos = seen.filter(([l]) => l === "info").map(([, m]) => m);
  assert.ok(infos.length >= 1 && infos.filter(m => /lit projectile/.test(m)).length === 1, `one shot outcome, got ${JSON.stringify(infos)}`);
  assert.ok(seen.some(([l, m]) => l === "debug" && m === "lit item fired"));
  assert.ok(!seen.some(([l]) => l === "error"));
});

test("a shot reaches the GM before its card is posted (LC-8)", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  const create = ChatMessage.create;
  let stateAtCard = null;
  ChatMessage.create = async d => {
    if (d.flags?.["light-cantrip"]?.kind === "shot") stateAtCard = records()[key]?.state ?? "gone";
    return create(d);
  };
  try {
    await shoot({ total: 20 });
  } finally {
    ChatMessage.create = create;
  }
  assert.equal(stateAtCard, "ground", "the card says where the light landed only once the GM placed it");
});

test("a shot the GM never answers posts no card (LC-8)", async () => {
  await api.castOn({ caster: archer, itemId: "bolts" });
  const gm = globalThis.UsedtpLogger.gm;
  const request = gm.request;
  gm.request = async () => ({ ok: false, reason: "timeout" }); // slow connection: the player's wait ran out
  const before = env.cards.length;
  try {
    await shoot({ total: 20 });
  } finally {
    gm.request = request;
  }
  assert.equal(env.cards.length, before, "no card says where a light landed when the GM did not place it");
});

test("the GM waits longer than the player's request before it ends a Light whose item is gone (LC-8)", async t => {
  const { ITEM_GONE_GRACE_MS } = await import("../scripts/watch.mjs");
  const { TIMEOUT_MS } = await import("../scripts/net.mjs");
  assert.ok(ITEM_GONE_GRACE_MS > TIMEOUT_MS, "a shot the player still waits on can always arrive");
  await api.castOn({ caster: archer, itemId: "bolts" });
  const lit = archer.items.get(records()[key].itemId);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await archer.deleteEmbeddedDocuments("Item", [lit.id]); // last piece used up, the shot report not here yet
  await env.fire("deleteItem", lit, {}); // the mock does not fire document hooks
  t.mock.timers.tick(3500);
  await Promise.resolve();
  assert.equal(records()[key]?.state, "carried", "still lit after the old 3 seconds");
  t.mock.timers.tick(ITEM_GONE_GRACE_MS);
  t.mock.timers.reset();
  await env.settle(20);
  assert.equal(records()[key], undefined, "no shot came: the Light ends");
});
