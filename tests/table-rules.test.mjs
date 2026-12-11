// Table Rules support: settings move to the hub's window only while it is on, and the house rule registers.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { setup } from "./helpers/env.mjs";

const lang = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url)));
const text = key => key.split(".").reduce((o, k) => o?.[k], lang) ?? key;
let boom = false, got = null;
const hub = { id: "table-rules", active: false, api: { register: (m, d) => { if (boom) throw new Error("hub broke"); got = [m, d]; } } };
const env = setup({ modules: { "table-rules": hub } });
game.i18n.localize = text; // the real English text, to check the hub gets words, not keys
const defs = new Map();
const register = game.settings.register;
game.settings.register = (m, k, d) => { defs.set(k, d); return register(m, k, d); };

const { registerSettings, registerWithHub } = await import("../scripts/settings.mjs");
const { log } = await import("../scripts/diag.mjs");
const KEYS = ["allowHomebrew", "darkOnHandChange", "allowHandoff", "untilDismissed", "hitSticks", "missScatter"];

test("hub off: the house rules stay on this module's settings page and nothing registers", () => {
  hub.active = false; got = null;
  registerSettings();
  assert.ok(KEYS.every(k => defs.get(k).config === true));
  registerWithHub();
  assert.equal(got, null);
});

test("hub on: house rules leave the settings page, stay world settings, off by default", () => {
  hub.active = true;
  registerSettings();
  assert.ok(KEYS.every(k => defs.get(k).config === false && defs.get(k).scope === "world"));
  assert.equal(defs.get("handoffRange").config, true, "normal settings stay on the page");
  assert.ok(KEYS.slice(1).every(k => defs.get(k).default === false), "every house rule is off by default (2024 PHB)");
});

test("hub on: the hub gets the allow key and each rule with localized text and its PHB rule", () => {
  hub.active = true; got = null;
  registerWithHub();
  assert.equal(got[0], "light-cantrip");
  assert.equal(got[1].allowKey, "allowHomebrew");
  assert.deepEqual(got[1].rules.map(r => r.key), KEYS.slice(1));
  assert.ok(got[1].rules.every(r => r.phb.startsWith("PHB: ") && !r.label.startsWith("LIGHTCANTRIP") && !r.hint.startsWith("LIGHTCANTRIP")));
});

test("a hub that throws: the failure reaches the logger", async () => {
  hub.active = true; boom = true;
  try {
    await log().guard("table rules register", () => registerWithHub(), { notify: false });
  } finally {
    boom = false;
  }
  assert.ok(env.logged.some(e => e.level === "error" && e.msg === "table rules register failed" && e.err?.message === "hub broke"));
});
