import { MODULE_ID, FLAG, cfg, houseRule } from "./settings.mjs";
import { log } from "./diag.mjs";
import { tokenCenter, tokenElevation } from "./geometry.mjs";
import { postCollectCard } from "./cards.mjs";
import { OPT, serial, getRecords, saveRecords, actorFrom } from "./records.mjs";
import { scheduleReconcile, scheduleReconcileFor } from "./lights.mjs";
import { endRecord } from "./spell.mjs";
import { TIMEOUT_MS } from "./net.mjs";

/* Watching the world: tokens, items, scenes and combats that move or end a Light. GM only. */

/*
 * Firing the last lit piece deletes the item before the shot reaches the GM. The GM ends a Light whose item stays
 * gone, but only after the player's request could no longer arrive: longer than the player's own wait for the GM.
 * A fixed 3 seconds ended Lights on a slow connection while the shot card still said where they landed (LC-8).
 */
export const ITEM_GONE_GRACE_MS = TIMEOUT_MS + 5000;

const POSITION_KEYS = ["x", "y", "elevation", "width", "height"];

export function onUpdateToken(token, change) {
  if (!POSITION_KEYS.some(k => k in change) && !("actorId" in change) && !("actorLink" in change)) return;
  scheduleReconcile(token.parent?.id);
}

export async function onDeleteToken(token) {
  const records = getRecords();
  let changed = false;
  const size = token.parent?.grid?.size ?? 100;
  for (const rec of Object.values(records)) {
    if (rec.state === "attached" && rec.tokenId === token.id && rec.sceneId === token.parent?.id) {
      const c = tokenCenter(token, size);
      Object.assign(rec, { state: "ground", tokenId: null, x: Math.round(c.x), y: Math.round(c.y), elevation: tokenElevation(token) });
      changed = true;
    }
  }
  if (changed) await saveRecords(records);
  scheduleReconcile(token.parent?.id);
}

function actorScenes(actor) {
  if (!actor) return [];
  return game.scenes.filter(s => s.tokens.some(t => t.actor?.uuid === actor.uuid)).map(s => s.id);
}

export async function onCreateItem(item, options) {
  if (options?.lightCantrip) return;
  const key = item.getFlag(MODULE_ID, FLAG);
  if (!key || !item.actor) return;
  const records = getRecords();
  const rec = records[key];
  const strip = () => item.update({ name: rec?.originalName ?? item.name.replace(/ \(Lit\)$/, ""), [`flags.${MODULE_ID}.${FLAG}`]: null }, OPT);
  if (!rec || rec.state !== "carried") return strip();
  if (item.actor.uuid === rec.ownerUuid) {
    if (item.id !== rec.itemId) return strip(); // a copy on the same actor
    return;
  }
  // The lit object went to another actor.
  if (houseRule("darkOnHandChange")) {
    // The moved piece becomes a plain object. The rest of a split stack stays with the old owner.
    await strip();
    await endRecord(key, "changedHands", { restore: false });
    return;
  }
  rec.ownerUuid = item.actor.uuid;
  rec.ownerName = item.actor.name;
  rec.itemId = item.id;
  await saveRecords(records);
  log().info("light moved with object", { to: item.actor.name, item: rec.originalName });
  scheduleReconcileFor(key);
}

export function onDeleteItem(item, options) {
  if (options?.lightCantrip) return;
  const key = item.getFlag(MODULE_ID, FLAG);
  if (!key) return;
  const ownerUuid = item.actor?.uuid;
  setTimeout(() => serial("item gone check", async () => {
    const rec = getRecords()[key];
    if (!rec || rec.state !== "carried" || rec.itemId !== item.id || rec.ownerUuid !== ownerUuid) return;
    if (actorFrom(ownerUuid)?.items.get(item.id)) return;
    await endRecord(key, "itemGone", { restore: false });
  }).catch(() => null), ITEM_GONE_GRACE_MS);
}

export function onUpdateItem(item, change) {
  if (!item.actor) return;
  const flat = foundry.utils.flattenObject(change);
  const relevant = Object.keys(flat).some(k => k.startsWith("system.container") || k.startsWith("system.quantity") || k.startsWith("name"));
  if (!relevant) return;
  const records = getRecords();
  const touches = Object.values(records).some(r => r.ownerUuid === item.actor.uuid);
  if (!touches) return;
  for (const id of actorScenes(item.actor)) scheduleReconcile(id);
}

export function onUpdateScene(scene, change) {
  if ("grid" in change || "tokens" in change) scheduleReconcile(scene.id);
}

export async function onDeleteCombat(combat) {
  const sceneId = combat.scene?.id ?? null;
  for (const rec of Object.values(getRecords())) {
    if (rec.state === "carried") continue;
    if (rec.combatId !== combat.id && !(sceneId && rec.sceneId === sceneId && rec.combatId)) continue;
    await postCollectCard(rec);
  }
}

export async function ensureMacro() {
  if (!cfg.createMacro) return;
  if (game.macros.find(m => m.getFlag(MODULE_ID, "macro"))) return;
  await Macro.create({
    name: "Light Cantrip",
    type: "script",
    img: "icons/svg/light.svg",
    command: "game.modules.get(\"light-cantrip\")?.api?.menu();",
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    flags: { [MODULE_ID]: { macro: true } }
  });
  log().info("created Light Cantrip macro");
}
