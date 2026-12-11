// The pure parts of the GM files: who may do what (auth.mjs) and the scene light diff (lights.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

setup();
const { canControl, handoffProblem } = await import("../scripts/auth.mjs");
const { diffLights, lightData } = await import("../scripts/lights.mjs");

const owns = id => ({ testUserPermission: u => u.id === id });

test("canControl: GM always, player only for an owned actor, nobody without a user", () => {
  assert.equal(canControl({ id: "gm", isGM: true }, owns("p1")), true);
  assert.equal(canControl({ id: "p1" }, owns("p1")), true);
  assert.equal(canControl({ id: "p2" }, owns("p1")), false);
  assert.equal(canControl({ id: "p2" }, owns("p1"), owns("p2")), true);
  assert.equal(canControl({ id: "p1" }, null), false);
  assert.equal(canControl(null, owns("p1")), false);
});

test("handoffProblem: tokens, ally and range, in that order", () => {
  const friend = { disposition: 1 };
  assert.equal(handoffProblem(null, friend, 0, 5), "handoffTokens");
  assert.equal(handoffProblem(friend, null, 0, 5), "handoffTokens");
  assert.equal(handoffProblem(friend, { disposition: -1 }, 0, 5), "handoffAlly");
  assert.equal(handoffProblem(friend, { disposition: 1 }, 10, 5), "handoffRange");
  assert.equal(handoffProblem(friend, { disposition: 1 }, 5, 5), null);
});

const radii = { bright: 20, dim: 40 };
const rec = (key, color = "#ffe7b3") => ({ key, color });

test("diffLights: creates what is missing, deletes what is not wanted, drops duplicates", () => {
  const records = { a: rec("a"), b: rec("b") };
  const want = new Map([["a", { x: 150, y: 150 }], ["b", { x: 50, y: 50, elevation: 5 }]]);
  const existing = [
    { id: "L1", key: "a", ...lightData(records.a, { x: 150, y: 150 }, radii), color: "#ffe7b3", bright: 20, dim: 40, elevation: 0 },
    { id: "L2", key: "a", x: 0, y: 0, elevation: 0, color: "#ffe7b3", bright: 20, dim: 40 },
    { id: "L3", key: "gone", x: 0, y: 0, elevation: 0, color: "#ffe7b3", bright: 20, dim: 40 }
  ];
  const { deletes, updates, creates } = diffLights(existing, want, records, radii);
  assert.deepEqual(deletes, ["L2", "L3"]);
  assert.deepEqual(updates, []);
  assert.equal(creates.length, 1);
  assert.equal(creates[0].flags["light-cantrip"].key, "b");
  assert.equal(creates[0].elevation, 5);
});

test("diffLights: moves and recolors a light, and a bad color stays the default", () => {
  const records = { a: rec("a", "javascript:alert(1)") };
  const want = new Map([["a", { x: 250.4, y: 150 }]]);
  const existing = [{ id: "L1", key: "a", x: 150, y: 150, elevation: 0, color: "#ff0000", bright: 20, dim: 40 }];
  const { deletes, updates, creates } = diffLights(existing, want, records, radii);
  assert.deepEqual(deletes, []);
  assert.deepEqual(creates, []);
  assert.deepEqual(updates, [{ _id: "L1", x: 250, y: 150, elevation: 0, "config.color": "#ffe7b3", "config.bright": 20, "config.dim": 40 }]);
});

const { slimSnapshot, itemFromSnapshot } = await import("../scripts/records.mjs");
const { sceneNeedsLights, scenesForRecord } = await import("../scripts/lights.mjs");

test("slimSnapshot keeps what remaking the object needs (LC-16)", async () => {
  const item = {
    _id: "i1", name: "Bolts", type: "consumable", img: "b.webp", sort: 5, folder: "f", ownership: { default: 0 },
    system: { quantity: 3, description: { value: "<p>long</p>" } }, effects: [{ name: "glow" }],
    flags: { "light-cantrip": { lit: "k" }, other: { x: 1 } }, _stats: { compendiumSource: "Compendium.dnd5e.equipment24.Item.bolts" }
  };
  const snap = slimSnapshot(item);
  assert.deepEqual(Object.keys(snap).sort(), ["effects", "flags", "img", "name", "source", "system", "type"]);
  assert.equal(snap.system.description, undefined, "description left to the compendium");
  assert.deepEqual(snap.flags, { other: { x: 1 } });
  assert.equal(item.flags["light-cantrip"].lit, "k", "the item itself is untouched");

  globalThis.fromUuid = async uuid => (uuid === snap.source ? { toObject: () => ({ system: { description: { value: "<p>long</p>" } } }) } : null);
  try {
    const back = await itemFromSnapshot(snap);
    assert.deepEqual(back.system.description, { value: "<p>long</p>" });
    assert.equal(back._stats.compendiumSource, snap.source);
    assert.equal(back.source, undefined);
  } finally {
    delete globalThis.fromUuid;
  }

  const homebrew = slimSnapshot({ name: "Lamp", type: "loot", system: { description: { value: "mine" } } });
  assert.equal(homebrew.system.description.value, "mine", "no compendium: the description stays");
  const old = { name: "Old", type: "loot", system: {}, _stats: { x: 1 } };
  assert.deepEqual(await itemFromSnapshot(old), old, "a pre-1.7.2 snapshot is used as it is");
});

test("sceneNeedsLights: only scenes with our lights or a Light's token (LC-16)", () => {
  const coll = arr => ({ some: f => arr.some(f) });
  const scene = (id, tokens, lights = []) => ({ id, tokens: coll(tokens), lights: coll(lights) });
  const carried = { state: "carried", ownerUuid: "Actor.a" };
  const ground = { state: "ground", sceneId: "s2" };
  assert.equal(sceneNeedsLights(scene("s1", [{ actor: { uuid: "Actor.b" } }]), [carried]), false, "token moves here are idle");
  assert.equal(sceneNeedsLights(scene("s1", [{ actor: { uuid: "Actor.a" } }]), [carried]), true);
  assert.equal(sceneNeedsLights(scene("s2", []), [ground]), true);
  assert.equal(sceneNeedsLights(scene("s3", [], [{ getFlag: () => "old" }]), []), true, "a leftover light is cleaned up");
  assert.equal(sceneNeedsLights(scene("s3", [{ actor: { uuid: "Actor.a" } }]), []), false, "no Lights, nothing to do");
});

test("scenesForRecord: a click checks only the scenes that Light can touch (LC-9)", () => {
  const coll = arr => ({ some: f => arr.some(f) });
  const light = key => ({ getFlag: () => key });
  const scene = (id, tokens = [], lights = []) => ({ id, tokens: coll(tokens), lights: coll(lights) });
  const world = Array.from({ length: 30 }, (_, i) => scene(`x${i}`, [{ actor: { uuid: "Actor.other" } }], [light("k2")]));
  world.push(scene("home", [{ actor: { uuid: "Actor.a" } }]));
  world.push(scene("camp", [{ actor: { uuid: "Actor.a" } }], [light("k1")]));
  world.push(scene("field", [], [light("k1")]));
  const carried = { state: "carried", ownerUuid: "Actor.a" };
  assert.deepEqual(scenesForRecord(world, "k1", carried).sort(), ["camp", "field", "home"], "owner's scenes and old lights, not 30 others");
  assert.deepEqual(scenesForRecord(world, "k1", { state: "ground", sceneId: "home" }).sort(), ["camp", "field", "home"]);
  assert.deepEqual(scenesForRecord(world, "k1", undefined).sort(), ["camp", "field"], "an ended Light: only where its lights are");
  assert.deepEqual(scenesForRecord(world, "k3", { state: "attached", sceneId: "x4" }), ["x4"]);
});
