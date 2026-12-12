import { esc, actorFrom, liveRecords } from "./util.mjs";
import { canControl as allowed } from "./auth.mjs";
import { log } from "./diag.mjs";
import { request } from "./net.mjs";
import { openPicker } from "./picker.mjs";
import { openRoster } from "./roster.mjs";
import { isLightSpell } from "./geometry.mjs";

/* game.modules.get("light-cantrip").api: the macro menu, casting and the actions players run on a Light. */

const L = (key, data) => (data ? game.i18n.format(`LIGHTCANTRIP.menu.${key}`, data) : game.i18n.localize(`LIGHTCANTRIP.menu.${key}`));

const record = key => liveRecords()[key] ?? null;

/** Whether this user may press a card button. Same rule as the GM's check: only the caster dismisses. */
function canControl(rec, action) {
  const caster = actorFrom(rec.casterUuid);
  return action === "dismiss" ? allowed(game.user, caster) : allowed(game.user, caster, actorFrom(rec.ownerUuid));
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

/** One-button menu for the macro: cast, or manage the active Light. A GM with no token selected gets the list of every Light. */
async function menu(actor = defaultActor()) {
  if (!actor && game.user.isGM) return openRoster();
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
  if (game.user.isGM) buttons.push({ action: "all", label: L("allLights"), icon: "fa-solid fa-list" });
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
  if (choice === "all") return openRoster();
  if (choice === "report") return api.report("error", { key: rec.key });
  return null;
}

export const api = {
  menu,
  cast,
  pick: actor => openPicker(actor ?? defaultActor()),
  record,
  records: () => foundry.utils.deepClone(liveRecords()),
  canControl,
  cover: key => request("cover", { key }),
  dismiss: key => request("dismiss", { key }),
  collect: key => request("collect", { key }),
  /** GM: the list of every active Light, with a Dismiss button for each. */
  lights: () => openRoster(),
  /** GM: end any Light. */
  end: key => request("end", { key }),
  /** GM or tests: light an item without the spell or the picker. */
  castOn: ({ caster, owner, itemId, color }) => request("cast", { casterUuid: caster.uuid, ownerUuid: (owner ?? caster).uuid, itemId, color }),
  /** Open the Error/Unclear dialog with the Light's state attached. usedtp Logger adds this browser's recent trace. */
  report: (category = "error", { key = null, messageId = null } = {}) => {
    const strip = r => (r ? { ...r, snapshot: undefined } : null);
    const all = foundry.utils.deepClone(liveRecords());
    const context = {
      messageId,
      record: strip(key ? all[key] : null),
      records: key ? undefined : Object.values(all).map(strip),
      targets: [...(game.user.targets ?? [])].map(t => ({ name: t.name, id: t.id })),
      controlled: (canvas?.tokens?.controlled ?? []).map(t => ({ name: t.name, id: t.id }))
    };
    return log().openReport(category, context);
  }
};
