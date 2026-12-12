export const MODULE_ID = "light-cantrip";
export const FLAG = "lit";
const HUB = "table-rules";

/** House rules: each counts only while "Allow house rules" is on. Off, the module follows the 2024 PHB. */
export const HOUSE_RULES = ["darkOnHandChange", "allowHandoff", "untilDismissed", "hitSticks", "missScatter"];

const S = key => `LIGHTCANTRIP.settings.${key}`;

export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `${S(key)}.name`, hint: `${S(key)}.hint`, config: true, ...data
  });

  // While Table Rules is on, the house rules are edited in its window instead of on this module's settings page.
  const config = !(game.modules?.get(HUB)?.active === true);
  reg("allowHomebrew", { scope: "world", type: Boolean, default: false, config });
  for (const key of HOUSE_RULES) reg(key, { scope: "world", type: Boolean, default: false, config });
  reg("handoffRange", { scope: "world", type: Number, default: 5 });
  reg("openContainers", { scope: "world", type: String, default: "Quiver" });
  reg("brightRadius", { scope: "world", type: Number, default: 20 });
  reg("dimRadius", { scope: "world", type: Number, default: 40 });
  reg("darknessEndsLight", { scope: "world", type: Boolean, default: true });
  reg("createMacro", { scope: "world", type: Boolean, default: true });
  reg("defaultColor", { scope: "client", type: String, default: "#ffe7b3" });

  // Active spells, keyed by caster actor UUID. Written only by the active GM.
  game.settings.register(MODULE_ID, "records", { scope: "world", config: false, type: Object, default: {} });
}

/** List the house rule in Table Rules, when it is on. The value stays in this module's own setting. */
export function registerWithHub() {
  const hub = game.modules?.get(HUB);
  if (!hub?.active) return;
  const t = key => game.i18n.localize(`LIGHTCANTRIP.hub.${key}`);
  hub.api.register(MODULE_ID, {
    title: "Light Cantrip",
    allowKey: "allowHomebrew",
    rules: HOUSE_RULES.map(key => ({ key, label: t(`${key}.label`), hint: t(`${key}.hint`), phb: t(`${key}.phb`) }))
  });
}

/** A house rule counts only while "Allow house rules" is on. */
export const houseRule = key => !!(cfg.allowHomebrew && cfg[key]);

export const cfg = new Proxy({}, {
  get(target, key) {
    try { return game.settings.get(MODULE_ID, key); } catch (err) { return undefined; }
  }
});
