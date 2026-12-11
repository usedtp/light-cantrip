import { MODULE_ID, registerSettings, registerWithHub } from "./settings.mjs";
import { log } from "./diag.mjs";
import { api } from "./api.mjs";
import { registerAll } from "./wire.mjs";
import { suite } from "./selftest.mjs";

Hooks.once("init", () => {
  registerSettings();
  game.modules.get(MODULE_ID).api = api;
  registerAll(api);
});

// Table Rules sets its api at "init", so the house rule is registered at "setup".
Hooks.once("setup", () => log().guard("table rules register", () => registerWithHub()));

Hooks.once("ready", () => {
  log().info("ready", { gm: game.user.isGM });
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Light Cantrip" });
  } catch (err) {
    log().error("self-test register failed", err);
  }
});
