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
