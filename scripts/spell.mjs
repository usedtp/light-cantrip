import { MODULE_ID, FLAG, cfg, houseRule } from "./settings.mjs";
import { log } from "./diag.mjs";
import { safeColor } from "./validate.mjs";
import { PHYSICAL_TYPES, litName, reachDistance } from "./geometry.mjs";
import { postCastCard, postEndNote, postCollectCard } from "./cards.mjs";
import {
  OPT, DURATION_S, getRecords, saveRecords, actorFrom, tokensOf, firstTokenAnywhere, requireRecord
} from "./records.mjs";
import { canControl, handoffProblem } from "./auth.mjs";
import { scheduleReconcile, scheduleReconcileAll } from "./lights.mjs";

/* The spell itself: cast, end, cover, dismiss, collect, expire and fired. GM only, run through serial(). */

/* ---------------- Cast ---------------- */

export async function cast({ casterUuid, ownerUuid, itemId, color }, user) {
  const caster = actorFrom(casterUuid);
  const owner = actorFrom(ownerUuid ?? casterUuid);
  if (!caster || !owner) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.noActor"));
  if (!canControl(user, caster)) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
  const item = owner.items.get(itemId);
  if (!item || !PHYSICAL_TYPES.has(item.type)) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notObject"));
  if ((item.system.quantity ?? 1) < 1) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.noQuantity"));

  const handoff = owner.uuid !== caster.uuid;
  if (handoff) {
    if (!houseRule("allowHandoff")) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.handoffOff"));
    const ct = firstTokenAnywhere(caster.uuid);
    const ot = ct ? tokensOf(ct.parent, owner.uuid)[0] : null;
    const scene = ct?.parent;
    const reach = ct && ot ? reachDistance(ct, ot, scene.grid.size, scene.grid.distance) : 0;
    // Only an ally within reach takes an object: the player's picker lists same-disposition tokens, and the GM checks it too.
    const problem = handoffProblem(ct, ot, reach, cfg.handoffRange);
    if (problem === "handoffRange") {
      throw new Error(game.i18n.format("LIGHTCANTRIP.err.handoffRange", { range: cfg.handoffRange, units: scene.grid.units ?? "ft" }));
    }
    if (problem) throw new Error(game.i18n.localize(`LIGHTCANTRIP.err.${problem}`));
  }

  const key = caster.uuid;
  let records = getRecords();
  if (records[key]) {
    await endRecord(key, "recast");
    records = getRecords();
  }
  // One object holds one Light. If someone else's Light is on this item, it ends.
  const flagged = item.getFlag(MODULE_ID, FLAG);
  if (flagged && records[flagged]) {
    await endRecord(flagged, "relit");
    records = getRecords();
  }

  const fresh = owner.items.get(itemId);
  if (!fresh) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notObject"));
  const qty = fresh.system.quantity ?? 1;
  const snapshot = fresh.toObject();
  delete snapshot._id;
  if (snapshot.flags?.[MODULE_ID]) delete snapshot.flags[MODULE_ID];
  const record = {
    key,
    casterUuid: caster.uuid,
    casterName: caster.name,
    ownerUuid: owner.uuid,
    ownerName: owner.name,
    split: qty > 1,
    sourceId: fresh.id,
    originalName: fresh.name,
    snapshot,
    color: safeColor(color, cfg.defaultColor),
    covered: false,
    state: "carried",
    startedWorld: game.time?.worldTime ?? 0,
    handoff
  };

  if (record.split) {
    const data = fresh.toObject();
    delete data._id;
    data.name = litName(fresh.name);
    foundry.utils.setProperty(data, "system.quantity", 1);
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.${FLAG}`, key);
    await owner.updateEmbeddedDocuments("Item", [{ _id: fresh.id, "system.quantity": qty - 1 }], OPT);
    const [lit] = await owner.createEmbeddedDocuments("Item", [data], OPT);
    record.itemId = lit.id;
  } else {
    await owner.updateEmbeddedDocuments("Item", [{ _id: fresh.id, name: litName(fresh.name), [`flags.${MODULE_ID}.${FLAG}`]: key }], OPT);
    record.itemId = fresh.id;
  }

  records[key] = record;
  await saveRecords(records);
  log().info("cast", { by: user?.name, caster: caster.name, owner: owner.name, item: fresh.name, split: record.split, handoff });
  await postCastCard(record);
  scheduleReconcileAll();
  return { key };
}

/* ---------------- End ---------------- */

/**
 * Ends a Light. Puts the object back: a split-off piece merges into its stack, a whole item gets its name back.
 * Fired ammunition comes back to the stack (collected).
 * @param {string} reason  recast | relit | dismiss | expired | changedHands | itemGone | gm
 * @param {{restore?: boolean}} [opts]  restore false: the object is gone or moved, leave inventories alone.
 */
export async function endRecord(key, reason, { restore = true } = {}) {
  const records = getRecords();
  const rec = records[key];
  if (!rec) return false;
  delete records[key];
  await saveRecords(records);

  const owner = actorFrom(rec.ownerUuid);
  try {
    if (owner) await restoreItem(owner, rec, restore);
  } catch (err) {
    log().error("restore item failed", err, { rec: { ...rec, snapshot: undefined } });
  }
  log().info("end", { reason, caster: rec.casterName, item: rec.originalName, state: rec.state });
  await postEndNote(rec, reason);
  scheduleReconcileAll();
  return true;
}

/**
 * @param {boolean} collect  Fired ammunition comes back (+1). False when the object left this inventory.
 */
async function restoreItem(owner, rec, collect) {
  const lit = owner.items.get(rec.itemId);
  const back = rec.state !== "carried" && collect ? 1 : 0;
  if (rec.split) {
    // Merge whatever is left of the lit piece (1 if still carried, 0 after firing) plus any collected one.
    const add = (lit ? (lit.system.quantity ?? 0) : 0) + back;
    if (lit) await owner.deleteEmbeddedDocuments("Item", [lit.id], OPT);
    if (!add) return;
    const source = owner.items.get(rec.sourceId);
    if (source) {
      await owner.updateEmbeddedDocuments("Item", [{ _id: source.id, "system.quantity": (source.system.quantity ?? 0) + add }], OPT);
    } else {
      const data = foundry.utils.deepClone(rec.snapshot);
      foundry.utils.setProperty(data, "system.quantity", add);
      await owner.createEmbeddedDocuments("Item", [data], OPT);
    }
    return;
  }
  if (lit) {
    const update = { _id: lit.id, name: rec.originalName, [`flags.${MODULE_ID}.${FLAG}`]: null };
    if (back) update["system.quantity"] = (lit.system.quantity ?? 0) + 1;
    await owner.updateEmbeddedDocuments("Item", [update], OPT);
  } else if (back) {
    const data = foundry.utils.deepClone(rec.snapshot);
    foundry.utils.setProperty(data, "system.quantity", 1);
    await owner.createEmbeddedDocuments("Item", [data], OPT);
  }
}

/* ---------------- Player actions ---------------- */

export async function setCover({ key, covered }, user) {
  const rec = requireRecord(key);
  if (!canControl(user, actorFrom(rec.casterUuid), actorFrom(rec.ownerUuid))) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
  const records = getRecords();
  records[key].covered = covered ?? !rec.covered;
  await saveRecords(records);
  log().info(records[key].covered ? "covered" : "uncovered", { by: user?.name, item: rec.originalName });
  scheduleReconcileAll();
  return { covered: records[key].covered };
}

export async function dismiss({ key }, user) {
  const rec = requireRecord(key);
  if (!canControl(user, actorFrom(rec.casterUuid))) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
  return endRecord(key, user?.isGM && !actorFrom(rec.casterUuid)?.testUserPermission(user, "OWNER") ? "gm" : "dismiss");
}

/**
 * The owner picks a fired object back up. By the 2024 PHB the spell stays on the object: it comes back lit and
 * carried, and the Light goes on until it expires, is dismissed or is cast again.
 */
export async function collect({ key }, user) {
  const rec = requireRecord(key);
  const owner = actorFrom(rec.ownerUuid);
  if (!canControl(user, owner, actorFrom(rec.casterUuid))) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
  if (rec.state === "carried") return false;
  if (!owner) return endRecord(key, "itemGone", { restore: false });
  const lit = owner.items.get(rec.itemId);
  let itemId = rec.itemId;
  if (lit) {
    await owner.updateEmbeddedDocuments("Item", [{ _id: lit.id, "system.quantity": (lit.system.quantity ?? 0) + 1 }], OPT);
  } else {
    const data = foundry.utils.deepClone(rec.snapshot);
    data.name = litName(rec.originalName);
    foundry.utils.setProperty(data, "system.quantity", 1);
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.${FLAG}`, key);
    const [made] = await owner.createEmbeddedDocuments("Item", [data], OPT);
    itemId = made.id;
  }
  const records = getRecords();
  Object.assign(records[key], { state: "carried", itemId, sceneId: null, tokenId: null, x: null, y: null, elevation: 0, combatId: null, covered: false });
  await saveRecords(records);
  log().info("collected, still lit", { by: user?.name, item: rec.originalName });
  scheduleReconcileAll();
  return true;
}

/** End every Light older than 1 hour of game time, unless the "until dismissed" house rule is on. */
export async function expire(worldTime = game.time?.worldTime ?? 0) {
  if (houseRule("untilDismissed")) return [];
  const records = getRecords();
  let migrated = false;
  const ended = [];
  for (const rec of Object.values(records)) {
    // Records from before 1.6.0 have no start in game time: their hour starts now.
    if (typeof rec.startedWorld !== "number") { rec.startedWorld = worldTime; migrated = true; continue; }
    if (worldTime - rec.startedWorld >= DURATION_S) ended.push(rec.key);
  }
  if (migrated) await saveRecords(records);
  for (const key of ended) await endRecord(key, "expired");
  return ended;
}

/** A lit projectile was fired or thrown. payload: { key, state: "attached"|"ground", sceneId, tokenId?, x?, y?, elevation? } */
export async function fired(payload, user) {
  const rec = requireRecord(payload.key);
  if (!canControl(user, actorFrom(rec.ownerUuid))) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
  if (rec.state !== "carried") {
    log().unclear(`fired-twice-${payload.key}`, "fired a light that is already in flight", { rec: rec.originalName });
    return false;
  }
  // The light lands on the scene the shooter stands on, and sticks only to a token there.
  const scene = game.scenes.get(payload.sceneId);
  if (!scene || !tokensOf(scene, rec.ownerUuid).length) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.badShot"));
  if (payload.state === "attached" && !scene.tokens.get(payload.tokenId)) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.badShot"));
  const records = getRecords();
  const r = records[payload.key];
  r.state = payload.state === "attached" ? "attached" : "ground";
  r.sceneId = scene.id;
  r.tokenId = r.state === "attached" ? payload.tokenId : null;
  r.x = r.state === "ground" ? payload.x : null;
  r.y = r.state === "ground" ? payload.y : null;
  r.elevation = payload.elevation ?? 0;
  const combat = game.combats.find(c => c.started && (c.scene?.id ?? scene.id) === scene.id);
  r.combatId = combat?.id ?? null;
  r.covered = false;
  await saveRecords(records);
  log().info("fired", { by: user?.name, item: rec.originalName, state: r.state, inCombat: !!combat });
  scheduleReconcile(scene.id);
  if (!combat) await postCollectCard(r);
  return true;
}
