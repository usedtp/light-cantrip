// The live self-test (selftest.mjs) run against the kit world, so a broken step shows here before a live run.
// The runner below is a small stand-in for usedtp Logger's self-test runner (t.scene, t.step, t.waitFor...).
// "shots" is left out: it needs dnd5e's attack activity and dice, which only a live world has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const { suite } = await import("../scripts/selftest.mjs");

/** Run fn while ticking fake time, so the steps' waits (t.never windows, waitFor) move on. */
async function ticking(fn) {
  let done = false;
  const run = Promise.resolve().then(fn).finally(() => { done = true; });
  for (let i = 0; i < 400 && !done; i++) await env.wait(100);
  return run;
}

function runner(only) {
  const fails = [], steps = [];
  let scene = null;
  const t = {
    fails, steps,
    scene: async data => { scene = env.scene({ id: "selftest", ...data }); env.templatePlacement(scene); return scene; },
    actor: async data => env.actor({ id: data.name.replace(/\W/g, ""), ...data }),
    // KIT-GAP: no dnd5e.equipment24 compendium in the kit; plain items with the names asked for (no attack activity).
    items: async (actor, pack, names) => actor.createEmbeddedDocuments("Item", names.map(name => name === "Darkness" ? {
      name, type: "spell", system: { level: 2, identifier: "darkness", activities: [{ type: "utility", target: { template: { type: "sphere", size: 15 } } }] }
    } : ({
      name, type: name === "Bolts" ? "consumable" : name === "Light Crossbow" ? "weapon" : "container",
      system: { quantity: name === "Bolts" ? 20 : 1, activities: [], ...(name === "Bolts" ? { type: { value: "ammo" } } : {}) }
    }))).then(items => {
      // The activity's item, as dnd5e links them.
      for (const i of items) for (const a of i.system.activities ?? []) Object.assign(a, { item: i, uuid: `${i.uuid}.Activity.a` });
      return items;
    }),
    token: async (actor, data) => env.token(scene, actor, data),
    target: () => null,
    fixDice: () => null,
    skip: reason => fails.push(`skipped: ${reason}`),
    // A step that needs what only a live world has (a dnd5e compendium or map placement).
    notRun: reason => steps.push(`not run: ${reason}`),
    ok: (v, msg) => { if (!v) fails.push(msg); },
    equal: (a, b, msg) => { if (a !== b) fails.push(`${msg}: ${a} !== ${b}`); },
    waitFor: async (fn, { message = "waitFor" } = {}) => {
      for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await env.wait(100); }
      throw new Error(`timed out: ${message}`);
    },
    // As the kit's t.never (logger 1.17.0): read fn every 100 ms for ms and fail the moment it is true.
    never: async (fn, message, { ms = 1500 } = {}) => {
      for (let waited = 0; waited <= ms; waited += 100) { if (fn()) throw new Error(`happened but must not: ${message}`); await env.wait(100); }
      return true;
    },
    step: async (name, fn) => { steps.push(name); try { await ticking(fn); } catch (err) { fails.push(`${name}: ${err.message}`); } },
    feature: async (name, fn) => (only.includes(name) ? fn() : null)
  };
  return t;
}

test("self-test: setup, card, containers, follow and darkness steps pass on the kit world", async () => {
  // KIT-GAP: game.packs is not in the kit; the suite only checks that the dnd5e item compendium exists.
  game.packs = new Map([["dnd5e.equipment24", { id: "dnd5e.equipment24" }]]);
  game.i18n.localize = k => k;
  const t = runner(["card", "containers", "follow", "darkness"]);
  await ticking(() => suite(t));
  assert.deepEqual(t.fails, []);
  assert.ok(t.steps.some(s => /darkness source next to the archer puts the Light out/.test(s)), t.steps.join(" | "));
  assert.ok(t.steps.some(s => /GM list of Lights/.test(s)));
  assert.ok(t.steps.some(s => /Darkness spell, cast 2 squares from the archer, puts the Light out/.test(s)), t.steps.join(" | "));
  assert.equal(game.scenes.get("selftest").regions.size, 0, "the step removes the area it made");
});
