// The GM's list of every active Light (roster.mjs): rows, time left, Dismiss, and who may open it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers/env.mjs";

const env = setup();
(await import("../scripts/settings.mjs")).registerSettings();
await import("../scripts/main.mjs");
await env.fire("init");
const api = game.modules.get("light-cantrip").api;
const { request } = await import("../scripts/net.mjs");
const { rosterRows, secondsLeft } = await import("../scripts/roster.mjs");

const scene = env.scene({ id: "s1", name: "Crypt" });
const archer = env.actor({ id: "archer", name: "Archer", owners: ["p1"], items: [
  { id: "bolts", name: "Bolts", type: "consumable", system: { quantity: 5, type: { value: "ammo" } } }
] });
const mage = env.actor({ id: "mage", name: "Mage", owners: ["p2"], items: [{ id: "torch", name: "Torch", type: "loot", system: { quantity: 1 } }] });
const goblin = env.actor({ id: "goblin", name: "Goblin" });
env.token(scene, archer, { x: 100, y: 100 });
env.token(scene, mage, { x: 200, y: 100 });
const gobTok = env.token(scene, goblin, { x: 400, y: 100 });
const records = () => game.settings.get("light-cantrip", "records");
const rule = (k, v) => env.store.set(`light-cantrip.${k}`, v);
/** Answer the list's dialogs in turn with these button actions; the last answer repeats. */
const answers = list => { let i = 0; env.answerDialogs(() => list[Math.min(i++, list.length - 1)]); };
/** The last dialog's HTML with &quot; read back as ", so the readable i18n keys can be matched. */
const lastContent = () => env.dialogs.at(-1).options.content.replaceAll("&quot;", "\"");

/** A lit bolt shot into the goblin, as dnd5e does it: the lit piece leaves the inventory, then the GM places the light. */
async function shootBolt() {
  await api.castOn({ caster: archer, itemId: "bolts" });
  await archer.deleteEmbeddedDocuments("Item", [records()[archer.uuid].itemId]);
  await request("fired", { key: archer.uuid, state: "attached", sceneId: scene.id, tokenId: gobTok.id });
}

beforeEach(async () => {
  env.clearTimers();
  env.setUser("gm");
  for (const k of Object.keys(records())) await api.end(k);
  await archer.updateEmbeddedDocuments("Item", [{ _id: "bolts", "system.quantity": 5 }]);
  for (const k of ["allowHomebrew", "untilDismissed"]) rule(k, false);
  game.time.worldTime = 0;
  env.dialogs.length = 0;
  env.notes.length = 0;
  env.answerDialogs(() => null);
});

test("2024 PHB Light lasts 1 hour: time left counts down in game time and never goes below 0", () => {
  assert.equal(secondsLeft({ startedWorld: 100 }, 100, false), 3600);
  assert.equal(secondsLeft({ startedWorld: 100 }, 1900, false), 1800);
  assert.equal(secondsLeft({ startedWorld: 100 }, 9999, false), 0);
  assert.equal(secondsLeft({ startedWorld: 100 }, 1900, true), null, "house rule: until dismissed");
});

test("rows: the Light that ends soonest comes first, with who holds it and where", () => {
  const rows = rosterRows({
    a: { key: "a", originalName: "Torch", casterName: "Mage", ownerName: "Mage", state: "carried", startedWorld: 600 },
    b: { key: "b", originalName: "Bolt", casterName: "Archer", state: "attached", sceneId: "s1", tokenId: "t9", startedWorld: 0, covered: false },
    c: { key: "c", originalName: "Dagger", casterName: "Archer", state: "ground", sceneId: "s1", startedWorld: 300, covered: true }
  }, 900, false, { scene: () => "Crypt", token: () => "Goblin" });
  assert.deepEqual(rows.map(r => [r.item, r.left]), [["Bolt", 2700], ["Dagger", 3000], ["Torch", 3300]]);
  assert.deepEqual(rows[0], { key: "b", item: "Bolt", caster: "Archer", state: "attached", holder: "Goblin", scene: "Crypt", covered: false, left: 2700 });
  assert.equal(rows[1].covered, true);
  assert.equal(rows[2].holder, "Mage");
  assert.equal(rows[2].scene, null, "a carried Light names no scene");
});

test("GM opens the list from the api: every Light, its holder, caster and minutes left", async () => {
  await api.castOn({ caster: mage, itemId: "torch" });
  game.time.worldTime = 610;
  await shootBolt();
  answers(["close"]);
  await api.lights();
  const html = lastContent();
  assert.match(html, /<td>Torch<\/td>/, "the object by its own name, without (Lit)");
  assert.match(html, /LIGHTCANTRIP\.roster\.carried \{"who":"Mage"\}/);
  assert.match(html, /LIGHTCANTRIP\.roster\.attached \{"who":"Goblin","scene":"Crypt"\}/);
  assert.match(html, /LIGHTCANTRIP\.roster\.minutes \{"m":50\}/, "the torch was lit at 0 and it is now 610 s: 50 minutes left, rounded up");
  assert.match(html, /LIGHTCANTRIP\.roster\.minutes \{"m":60\}/, "the bolt was lit at 610: a full hour left");
  const labels = env.dialogs[0].options.buttons.map(b => b.label);
  assert.equal(labels.length, 3, "one Dismiss per Light and Close");
  assert.equal(labels.at(-1), "LIGHTCANTRIP.roster.close");
});

test("Dismiss on the list ends that Light only, gives the object back, and the list opens again", async () => {
  await api.castOn({ caster: mage, itemId: "torch" });
  game.time.worldTime = 10;
  await api.castOn({ caster: archer, itemId: "bolts" });
  answers(["end-0", "close"]); // the torch ends soonest
  await api.lights();
  assert.equal(records()[mage.uuid], undefined, "the torch's Light ended");
  assert.ok(records()[archer.uuid], "the bolt's Light goes on");
  assert.equal(mage.items.get("torch").name, "Torch", "the torch got its name back");
  assert.equal(env.dialogs.length, 2, "the list opened again after the Dismiss");
  assert.equal(env.dialogs[1].options.buttons.length, 2, "one Light left, and Close");
  assert.ok(env.cards().some(c => /LIGHTCANTRIP\.card\.ended/.test(c.content) && /reason\.gm|ended by the GM/.test(c.content)),
    "the end card says the GM ended it");
});

test("no Light: the list says so and has only Close", async () => {
  answers(["close"]);
  await api.lights();
  assert.match(lastContent(), /LIGHTCANTRIP\.roster\.none/);
  assert.deepEqual(env.dialogs[0].options.buttons.map(b => b.action), ["close"]);
});

test("house rule Light lasts until dismissed: the list shows no time limit", async () => {
  rule("allowHomebrew", true); rule("untilDismissed", true);
  await api.castOn({ caster: mage, itemId: "torch" });
  answers(["close"]);
  await api.lights();
  assert.match(lastContent(), /LIGHTCANTRIP\.roster\.untilDismissed/);
  assert.doesNotMatch(lastContent(), /roster\.minutes/);
});

test("a player cannot open the list and is told why", async () => {
  await api.castOn({ caster: mage, itemId: "torch" });
  env.setUser("p1");
  await api.lights();
  assert.equal(env.dialogs.length, 0);
  assert.deepEqual(env.notes.map(n => n.message), ["LIGHTCANTRIP.roster.gmOnly"]);
});

test("a player cannot end someone else's Light through the GM's end request", async () => {
  await api.castOn({ caster: mage, itemId: "torch" });
  env.setUser("p1");
  await request("end", { key: mage.uuid });
  env.setUser("gm");
  assert.ok(records()[mage.uuid], "the Light goes on");
});

test("the macro menu: a GM with no token selected gets the list; with a Light, an All Lights button", async () => {
  answers(["close"]);
  await api.menu();
  assert.equal(env.dialogs[0].options.window.title, "LIGHTCANTRIP.roster.title");
  await api.castOn({ caster: mage, itemId: "torch" });
  env.dialogs.length = 0;
  answers(["all", "close"]);
  await api.menu(mage);
  assert.ok(env.dialogs[0].options.buttons.some(b => b.action === "all"));
  assert.equal(env.dialogs[1].options.window.title, "LIGHTCANTRIP.roster.title");
});

test("the macro menu for a player has no All Lights button", async () => {
  await api.castOn({ caster: mage, itemId: "torch" });
  env.setUser("p2");
  await api.menu(mage);
  assert.ok(!env.dialogs[0].options.buttons.some(b => b.action === "all"));
});
