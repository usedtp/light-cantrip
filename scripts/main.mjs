import { MODULE_ID, registerSettings, registerWithHub, cfg } from "./settings.mjs";
import { log, recentTrace } from "./diag.mjs";
import { registerSocket, request } from "./net.mjs";
import { registerGM } from "./gm.mjs";
import { registerCards } from "./cards.mjs";
import { registerAttack } from "./attack.mjs";
import { openPicker } from "./picker.mjs";
import { isLightSpell } from "./geometry.mjs";
import { suite } from "./selftest.mjs";

const L = (key, data) => (data ? game.i18n.format(`LIGHTCANTRIP.menu.${key}`, data) : game.i18n.localize(`LIGHTCANTRIP.menu.${key}`));

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
const record = key => (cfg.records ?? {})[key] ?? null;
const actorFrom = uuid => { try { return fromUuidSync(uuid); } catch (err) { return null; } };

function canControl(rec, action) {
  if (game.user.isGM) return true;
  const caster = actorFrom(rec.casterUuid);
  const owner = actorFrom(rec.ownerUuid);
  if (action === "dismiss") return !!caster?.isOwner;
  return !!(caster?.isOwner || owner?.isOwner);
}

function defaultActor() {
  return canvas?.tokens?.controlled?.[0]?.actor ?? game.user.character ?? null;
}

/** The actor's Light spell, if it has one. */
function lightSpell(actor) {
  return actor?.items.find(i => isLightSpell(i)) ?? null;
}

/** Cast Light: uses the spell (so the chat card and any automation run), then the picker opens. */
async function cast(actor = defaultActor()) {
  if (!actor) return ui.notifications.warn(L("selectToken"));
  const spell = lightSpell(actor);
  if (spell) return spell.use();
  if (game.user.isGM) return openPicker(actor);
  return ui.notifications.warn(L("noSpell", { name: actor.name }));
}

/** One-button menu for the macro: cast, or manage the active Light. */
async function menu(actor = defaultActor()) {
  if (!actor) return ui.notifications.warn(L("selectToken"));
  const rec = record(actor.uuid);
  if (!rec) return cast(actor);
  const { DialogV2 } = foundry.applications.api;
  const where = rec.state === "carried" ? L("whereCarried", { owner: rec.ownerName }) : rec.state === "attached" ? L("whereAttached") : L("whereGround");
  const buttons = [
    { action: "cover", label: rec.covered ? L("uncover") : L("cover"), icon: "fa-solid fa-mitten" },
    { action: "dismiss", label: L("dismiss"), icon: "fa-solid fa-xmark" },
    { action: "recast", label: L("recast"), icon: "fa-solid fa-lightbulb" }
  ];
  buttons.push({ action: "report", label: L("report"), icon: "fa-solid fa-flag" });
  if (rec.state !== "carried") buttons.unshift({ action: "collect", label: L("collect"), icon: "fa-solid fa-hand", default: true });
  const choice = await DialogV2.wait({
    window: { title: L("title", { name: actor.name }), icon: "fa-solid fa-lightbulb" },
    content: `<p>${esc(L("status", { item: rec.originalName, where }))}${rec.covered ? ` ${esc(L("isCovered"))}` : ""}</p>`,
    buttons,
    rejectClose: false
  });
  if (choice === "cover") return api.cover(rec.key);
  if (choice === "dismiss") return api.dismiss(rec.key);
  if (choice === "collect") return api.collect(rec.key);
  if (choice === "recast") return cast(actor);
  if (choice === "report") return api.report("error", { key: rec.key });
  return null;
}

const api = {
  menu,
  cast,
  pick: actor => openPicker(actor ?? defaultActor()),
  record,
  records: () => foundry.utils.deepClone(cfg.records ?? {}),
  canControl,
  cover: key => request("cover", { key }),
  dismiss: key => request("dismiss", { key }),
  collect: key => request("collect", { key }),
  /** GM: end any Light. */
  end: key => request("end", { key }),
  /** GM or tests: light an item without the spell or the picker. */
  castOn: ({ caster, owner, itemId, color }) => request("cast", { casterUuid: caster.uuid, ownerUuid: (owner ?? caster).uuid, itemId, color }),
  /** Open the Error/Unclear dialog with the Light's state and this browser's recent trace attached. */
  report: (category = "error", { key = null, messageId = null } = {}) => {
    const strip = r => (r ? { ...r, snapshot: undefined } : null);
    const all = foundry.utils.deepClone(cfg.records ?? {});
    const context = {
      messageId,
      record: strip(key ? all[key] : null),
      records: key ? undefined : Object.values(all).map(strip),
      targets: [...(game.user.targets ?? [])].map(t => ({ name: t.name, id: t.id })),
      controlled: (canvas?.tokens?.controlled ?? []).map(t => ({ name: t.name, id: t.id })),
      trace: recentTrace()
    };
    return log().openReport(category, context);
  }
};

Hooks.once("init", () => {
  registerSettings();
  game.modules.get(MODULE_ID).api = api;
  registerGM();
  registerAttack();
  registerCards(api);
});

// Table Rules sets its api at "init", so the house rule is registered at "setup".
Hooks.once("setup", () => log().guard("table rules register", () => registerWithHub()));

Hooks.once("ready", () => {
  registerSocket();
  log().info("ready", { gm: game.user.isGM });
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Light Cantrip" });
  } catch (err) {
    log().error("self-test register failed", err);
  }
});

// Casting the Light spell opens the picker in the caster's browser.
Hooks.on("dnd5e.postUseActivity", (activity) => {
  try {
    if (!isLightSpell(activity?.item)) return;
    const actor = activity.actor ?? activity.item.actor;
    openPicker(actor).catch(err => log().error("picker failed", err));
  } catch (err) {
    log().error("postUseActivity", err);
  }
});
