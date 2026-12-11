// Table Rules support: settings move to the hub's window only while it is on, and the house rule registers.
import assert from "node:assert/strict";
import fs from "node:fs";

const lang = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url)));
const text = key => key.split(".").reduce((o, k) => o?.[k], lang) ?? key;
let hubActive = false, boom = false, got = null;
const defs = new Map(), errors = [];
const logger = { error: (m, e) => errors.push([m, e]), info() {}, warn() {}, debug() {}, async guard(l, fn) { try { return await fn(); } catch (err) { this.error(`${l} failed`, err); return undefined; } } };
globalThis.game = {
  modules: { get: id => id === "table-rules" ? { active: hubActive, api: { register: (m, d) => { if (boom) throw new Error("hub broke"); got = [m, d]; } } } : id === "usedtp-logger" ? { api: { register: () => logger } } : null },
  settings: { register: (m, k, d) => defs.set(k, d), get: () => false },
  i18n: { localize: text }
};

const { registerSettings, registerWithHub } = await import("../scripts/settings.mjs");
const { log } = await import("../scripts/diag.mjs");
const KEYS = ["allowHomebrew", "darkOnHandChange", "allowHandoff", "untilDismissed", "hitSticks", "missScatter"];
let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };

// Fallback: hub off, the settings show on this module's page as before.
registerSettings();
ok(KEYS.every(k => defs.get(k).config === true), "hub off: config true");
registerWithHub();
ok(got === null, "hub off: nothing registered");

hubActive = true;
registerSettings();
ok(KEYS.every(k => defs.get(k).config === false && defs.get(k).scope === "world"), "hub on: off the settings page, still world settings");
ok(defs.get("handoffRange").config === true, "normal settings stay on the page");
ok(KEYS.slice(1).every(k => defs.get(k).default === false), "every house rule is off by default");
registerWithHub();
ok(got[0] === "light-cantrip" && got[1].allowKey === "allowHomebrew", "allow key");
assert.deepEqual(got[1].rules.map(r => r.key), KEYS.slice(1)); pass++;
ok(got[1].rules.every(r => r.phb.startsWith("PHB: ") && !r.label.startsWith("LIGHTCANTRIP") && !r.hint.startsWith("LIGHTCANTRIP")), "localized text");

boom = true;
await log().guard("table rules register", () => registerWithHub());
ok(errors.some(e => e[0] === "table rules register failed" && e[1].message === "hub broke"), "a failure reaches the logger");
console.log(`table rules support: ${pass} checks passed`);
