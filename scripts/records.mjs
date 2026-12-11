import { MODULE_ID } from "./settings.mjs";
import { actorFrom, liveRecords } from "./util.mjs";
import { log } from "./diag.mjs";

/*
 * Light records: the store every GM file shares. Runs in the active GM's browser.
 *
 * A record is one active Light spell, keyed by the caster's actor UUID (casting again ends the old one):
 *   { key, casterUuid, casterName, ownerUuid, ownerName, itemId, split, sourceId, originalName, snapshot,
 *     color, covered, state: "carried"|"attached"|"ground", sceneId, tokenId, x, y, elevation, combatId,
 *     startedWorld, handoff }
 * startedWorld is game.time.worldTime at the cast: by the 2024 PHB, Light lasts 1 hour (DURATION_S).
 * Records live in the hidden world setting "records" so every browser can read them.
 * Scene lights made by this module carry flags["light-cantrip"].key = record key.
 * snapshot holds only what remaking the object needs (slimSnapshot); every save rewrites and sends the whole setting.
 */

/** Update option on every change this module makes, so its own hooks skip them. */
export const OPT = { lightCantrip: true };
export const DURATION_S = 3600;
let chain = Promise.resolve();

/** Run GM work one job at a time so records are never written over each other. */
export function serial(label, fn) {
  const job = chain.then(() => fn()).catch(err => { log().error(`${label} failed`, err); throw err; });
  chain = job.catch(() => null);
  return job;
}

export const getRecords = () => foundry.utils.deepClone(liveRecords());
export const saveRecords = records => game.settings.set(MODULE_ID, "records", records);

export { actorFrom };

/** Tokens on a scene that stand for an actor (linked or unlinked). */
export function tokensOf(scene, actorUuid) {
  return scene.tokens.filter(t => t.actor?.uuid === actorUuid);
}

export function firstTokenAnywhere(actorUuid) {
  for (const scene of [game.scenes.viewed, game.scenes.active, ...game.scenes].filter(Boolean)) {
    const t = tokensOf(scene, actorUuid)[0];
    if (t) return t;
  }
  return null;
}

/**
 * What restore needs to remake the object. No stats, sort, folder, ownership or this module's flag. An item from a
 * compendium leaves out its description and keeps the compendium UUID instead; itemFromSnapshot copies it back.
 * Records from before 1.7.2 hold the whole item, and itemFromSnapshot takes those as they are.
 */
export function slimSnapshot(data) {
  const { name, type, img, system, effects, flags } = data;
  const snap = foundry.utils.deepClone({ name, type, img, system: system ?? {}, effects: effects ?? [], flags: flags ?? {} });
  delete snap.flags[MODULE_ID];
  const source = data._stats?.compendiumSource ?? null;
  if (source && snap.system.description) {
    delete snap.system.description;
    snap.source = source;
  }
  return snap;
}

/** Item data from a snapshot, with the description copied back from the compendium when it was left out. */
export async function itemFromSnapshot(snapshot) {
  const { source, ...data } = foundry.utils.deepClone(snapshot);
  if (!source) return data;
  foundry.utils.setProperty(data, "_stats.compendiumSource", source);
  try {
    const from = await fromUuid(source);
    const description = from?.toObject?.().system?.description;
    if (description) data.system.description = description;
  } catch (err) {
    log().debug("snapshot source not found", { source });
  }
  return data;
}

export function requireRecord(key) {
  const rec = getRecords()[key];
  if (!rec) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.noSpell"));
  return rec;
}
