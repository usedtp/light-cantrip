// usedtp Logger's dry run loads a branch copy next to the installed one: only one copy may act at a time (LC-18).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setup } from "./helpers/env.mjs";

test("acting(): the installed copy acts, a dry-run copy takes over, then hands back", async () => {
  const installed = await import("../scripts/copy.mjs?installed");
  const branch = await import("../scripts/copy.mjs?branch");
  assert.equal(installed.acting(), true);
  const stop = branch.startDryRun();
  assert.equal(installed.acting(), false);
  assert.equal(branch.acting(), true);
  assert.throws(() => installed.startDryRun(), /another Light Cantrip dry run/);
  stop();
  assert.equal(installed.acting(), true);
  assert.equal(branch.acting(), false, "a dry-run copy stays quiet after its run");
  delete globalThis.lightCantripDryRun;
});

test("dryRunSetup: the branch copy answers GM requests and hooks, then the installed copy again", async () => {
  const env = setup();
  (await import("../scripts/settings.mjs")).registerSettings();
  await import("../scripts/main.mjs");
  await env.fire("init");
  const mod = game.modules.get("light-cantrip");
  const installedApi = mod.api;

  // The branch: a copy of scripts/ whose cast and reconcile count their own runs.
  const dir = mkdtempSync(join(tmpdir(), "lc-branch-"));
  try {
    cpSync(new URL("../scripts/", import.meta.url), dir, { recursive: true });
    const patch = (file, from, to) => {
      const p = join(dir, file);
      const src = readFileSync(p, "utf8");
      assert.ok(src.includes(from), `${file} has ${from}`);
      writeFileSync(p, src.replace(from, to));
    };
    globalThis.branchRuns = { cast: 0, reconcile: 0 };
    patch("spell.mjs", "export async function cast({ casterUuid, ownerUuid, itemId, color }, user) {",
      "export async function cast({ casterUuid, ownerUuid, itemId, color }, user) {\n  globalThis.branchRuns.cast++;");
    patch("lights.mjs", "async function reconcile(scene) {", "async function reconcile(scene) {\n  globalThis.branchRuns.reconcile++;");
    const branch = await import(pathToFileURL(join(dir, "selftest.mjs")).href);

    const scene = env.scene({ id: "s1" });
    const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
      { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 10, type: { value: "ammo" } } }
    ] });
    const tok = env.token(scene, archer, { gx: 1, gy: 1 });
    const lights = () => scene.lights.filter(l => l.getFlag("light-cantrip", "key"));

    const run = await branch.dryRunSetup();
    assert.equal(typeof run.suite, "function");
    assert.equal(run.title, "Light Cantrip");
    assert.notEqual(mod.api, installedApi, "the suite uses the branch api");

    // Even the installed api's request is answered by the branch while the dry run runs.
    await installedApi.castOn({ caster: archer, itemId: "bolts" });
    await env.settle();
    assert.equal(globalThis.branchRuns.cast, 1);
    assert.ok(globalThis.branchRuns.reconcile >= 1, "branch places the light");
    assert.equal(lights().length, 1);
    assert.equal(archer.items.get("bolts").system.quantity, 9, "split once");

    await run.cleanup();
    assert.equal(mod.api, installedApi);
    globalThis.branchRuns = { cast: 0, reconcile: 0 };
    await tok.update({ x: 300 });
    await installedApi.dismiss(archer.uuid);
    await installedApi.castOn({ caster: archer, itemId: "bolts" });
    await env.settle();
    assert.deepEqual(globalThis.branchRuns, { cast: 0, reconcile: 0 }, "the branch stays quiet after its run");
    assert.equal(lights().length, 1, "installed copy placed the light");
    assert.equal(archer.items.get("bolts").system.quantity, 9);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    delete globalThis.branchRuns;
  }
});
