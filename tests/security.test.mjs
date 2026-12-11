// Player requests reach the GM through the usedtp GM helper; the GM checks who sent them and what they carry.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";
import { VALIDATE, safeColor } from "../scripts/validate.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const api = game.modules.get("light-cantrip").api;
const { request } = await import("../scripts/net.mjs");

const scene = env.scene({ id: "s1" });
const other = env.scene({ id: "s2" });
const mine = env.actor({ id: "mine", name: "Mine", owners: ["p1"], items: [{ id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 5, type: { value: "ammo" } } }] });
const ally = env.actor({ id: "ally", name: "Ally", owners: ["p2"], items: [{ id: "lamp", name: "Lamp", type: "loot", system: { quantity: 1 } }] });
const foe = env.actor({ id: "foe", name: "Foe", type: "npc", items: [{ id: "club", name: "Club", type: "weapon", system: { quantity: 1 } }] });
env.token(scene, mine, { x: 100, y: 100 });
env.token(scene, ally, { x: 200, y: 100 });
const foeTok = env.token(scene, foe, { x: 100, y: 200, disposition: -1 });
const otherTok = env.token(other, foe, { x: 500, y: 500, disposition: -1 });
const records = () => game.settings.get("light-cantrip", "records");
const errors = () => env.notes.filter(n => n.type === "error").map(n => n.message);

beforeEach(async () => {
  env.clearTimers();
  env.setUser("gm");
  for (const key of Object.keys(records())) await api.end(key);
  env.notes.length = 0;
  env.setUser("p1");
});

test("validators accept good payloads and refuse extra or bad fields", () => {
  assert.equal(VALIDATE.cast({ casterUuid: "Actor.a", itemId: "i1", color: "#aabbcc" }), true);
  assert.equal(VALIDATE.cast({ casterUuid: "Actor.a", itemId: "i1", userId: "gm" }), false, "no user id in a payload");
  assert.equal(VALIDATE.fired({ key: "Actor.a", state: "ground", sceneId: "s1", x: NaN, y: 1 }), false, "coordinates must be numbers");
  assert.equal(VALIDATE.fired({ key: "Actor.a", state: "attached", sceneId: "s1" }), false, "attached needs a token");
  assert.equal(VALIDATE.fired({ key: "Actor.a", state: "ground", sceneId: "s1", x: 1, y: 2, elevation: 0 }), true);
  assert.equal(VALIDATE.end(null), false);
});

test("only #rrggbb colors are kept (LC-11)", () => {
  assert.equal(safeColor("#A1b2C3"), "#A1b2C3");
  assert.equal(safeColor("url(https://example.com/x)"), "#ffe7b3");
  assert.equal(safeColor("red;background:url(x)", "#123456"), "#123456");
});

test("a player casts on their own item through the GM", async () => {
  await api.castOn({ caster: mine, itemId: "bolts", color: "url(https://example.com/x)" });
  const rec = records()[mine.uuid];
  assert.ok(rec, "Light made");
  assert.equal(rec.color, "#ffe7b3", "bad color replaced by the default");
});

test("a player cannot cast as another actor (LC-1)", async () => {
  const out = await api.castOn({ caster: foe, itemId: "club" });
  assert.equal(out, null);
  assert.equal(records()[foe.uuid], undefined);
  assert.ok(errors().includes("LIGHTCANTRIP.err.notYours"));
});

test("a payload naming the GM is refused, not run as the GM (LC-1)", async () => {
  const out = await request("end", { key: mine.uuid, userId: "gm" });
  assert.equal(out, null);
  assert.ok(env.notes.some(n => n.type === "warning"), "the player is told it was refused");
});

test("only a GM can end any Light", async () => {
  env.setUser("gm");
  await api.castOn({ caster: foe, itemId: "club" });
  env.setUser("p1");
  assert.equal(await api.end(foe.uuid), null);
  assert.ok(records()[foe.uuid], "still on");
  env.setUser("gm");
  assert.equal(await api.end(foe.uuid), true);
});

test("hand-off only from an ally, never from a foe's inventory (LC-2)", async () => {
  // Hand-off is a house rule from 1.6.0.
  env.store.set("light-cantrip.allowHomebrew", true);
  env.store.set("light-cantrip.allowHandoff", true);
  await api.castOn({ caster: mine, owner: foe, itemId: "club" });
  assert.equal(records()[mine.uuid], undefined);
  assert.ok(errors().includes("LIGHTCANTRIP.err.handoffAlly"), JSON.stringify(env.notes));
  await api.castOn({ caster: mine, owner: ally, itemId: "lamp" });
  assert.equal(records()[mine.uuid]?.ownerUuid, ally.uuid, "ally hand-off still works");
});

test("a shot lands only on the shooter's scene and sticks only to a token there (LC-12)", async () => {
  await api.castOn({ caster: mine, itemId: "bolts" });
  const key = mine.uuid;
  assert.equal(await request("fired", { key, state: "ground", sceneId: "s2", x: 10, y: 10 }), null, "other scene refused");
  assert.equal(await request("fired", { key, state: "attached", sceneId: "s1", tokenId: otherTok.id }), null, "token from another scene refused");
  assert.equal(await request("fired", { key, state: "ground", sceneId: "s1", x: "1", y: 2 }), null, "string coordinates refused");
  assert.equal(records()[key].state, "carried");
  assert.equal(await request("fired", { key, state: "attached", sceneId: "s1", tokenId: foeTok.id }), true, JSON.stringify(env.notes));
  assert.equal(records()[key].state, "attached");
});

test("the notify socket message is gone (LC-13)", async () => {
  const net = await import("../scripts/net.mjs");
  assert.equal(net.notifyUser, undefined);
  assert.equal(env.emitted.length, 0, "nothing goes out on the module socket");
});
