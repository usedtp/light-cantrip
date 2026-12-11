// scripts/diag.mjs is usedtp Logger's template adapter (LC-15): it asks forModule each time, and falls back to the console.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { log } = await import("../scripts/diag.mjs");

test("uses usedtp Logger's forModule with this module's id and title", () => {
  const calls = [];
  const fake = { info: (m, d) => calls.push(["info", m, d]), trace: () => [{ msg: "ready" }] };
  globalThis.UsedtpLogger = { forModule: (id, opts) => { calls.push(["forModule", id, opts]); return fake; } };
  try {
    log().info("ready", { gm: true });
    assert.deepEqual(calls, [["forModule", "light-cantrip", { title: "Light Cantrip" }], ["info", "ready", { gm: true }]]);
    assert.deepEqual(log().trace(), [{ msg: "ready" }], "trace comes from the logger");
  } finally {
    delete globalThis.UsedtpLogger;
  }
});

test("without usedtp Logger: console only, and a report says it was not saved", async () => {
  delete globalThis.UsedtpLogger;
  const out = await log().guard("fire", async () => { throw new Error("bad"); }, { fallback: "none" });
  assert.equal(out, "none");
  assert.equal(await log().report("error", {}), "not-saved");
  assert.deepEqual(log().trace(), []);
});

test("the file is the template with only MODULE_ID and TITLE changed", () => {
  const mine = readFileSync(new URL("../scripts/diag.mjs", import.meta.url), "utf8");
  const template = readFileSync(new URL("../node_modules/usedtp-logger/templates/diag.mjs", import.meta.url), "utf8")
    .replace('"<module-id>"', '"light-cantrip"').replace('"<Module Title>"', '"Light Cantrip"');
  assert.equal(mine, template);
});
