import { MODULE_ID, cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { isActiveGM } from "./net.mjs";
import { safeColor } from "./validate.mjs";
import { parseKeywords, blockedByContainer, tokenCenter, tokenElevation } from "./geometry.mjs";
import { OPT, serial, getRecords, actorFrom, tokensOf } from "./records.mjs";
import { liveRecords } from "./util.mjs";

/* Scene lights: keep each scene's module lights in line with the records. GM only. */

const reconcileTimers = new Map();

/** Does this scene hold a light of ours, or should it? Token moves on other scenes then skip the reconcile. */
export function sceneNeedsLights(scene, records) {
  if (scene.lights.some(l => l.getFlag(MODULE_ID, "key"))) return true;
  return records.some(r => (r.state === "carried" ? scene.tokens.some(t => t.actor?.uuid === r.ownerUuid) : r.sceneId === scene.id));
}

/**
 * Scenes one Light can touch: a scene with a light flagged with its key (where it was), the scene it landed on,
 * and, while carried, every scene with its owner's token. rec may be gone (an ended Light). Pure, so it runs in Node tests.
 */
export function scenesForRecord(scenes, key, rec) {
  const ids = new Set();
  for (const s of scenes) {
    if (s.lights.some(l => l.getFlag(MODULE_ID, "key") === key)) ids.add(s.id);
    else if (rec && rec.state !== "carried" && rec.sceneId === s.id) ids.add(s.id);
    else if (rec?.state === "carried" && s.tokens.some(t => t.actor?.uuid === rec.ownerUuid)) ids.add(s.id);
  }
  return [...ids];
}

export function scheduleReconcile(sceneId, records = Object.values(liveRecords())) {
  if (!isActiveGM() || !sceneId) return;
  const target = game.scenes.get(sceneId);
  if (!target || !sceneNeedsLights(target, records)) return;
  clearTimeout(reconcileTimers.get(sceneId));
  reconcileTimers.set(sceneId, setTimeout(() => {
    reconcileTimers.delete(sceneId);
    const scene = game.scenes.get(sceneId);
    if (scene) serial("reconcile", () => reconcile(scene)).catch(() => null);
  }, 150));
}

/** Reconcile only the scenes one Light can touch (LC-9). Pass rec when the record is already gone. */
export function scheduleReconcileFor(key, rec = liveRecords()[key]) {
  if (!isActiveGM()) return;
  const records = Object.values(liveRecords());
  for (const id of scenesForRecord(game.scenes, key, rec)) scheduleReconcile(id, records);
}

/** Every scene: at ready, when nothing narrower is known. */
export function scheduleReconcileAll() {
  if (!isActiveGM()) return;
  const records = Object.values(liveRecords());
  for (const s of game.scenes) scheduleReconcile(s.id, records);
}

function blocked(owner, item, rec, keywords) {
  if (rec.covered) return true;
  const lookup = id => {
    const c = owner.items.get(id);
    return c ? { name: c.name, container: c.system?.container ?? null } : null;
  };
  return blockedByContainer(item.system?.container ?? null, lookup, keywords);
}

/** Where a record's light should be on this scene, or null. */
function placement(scene, rec, keywords) {
  const size = scene.grid.size;
  if (rec.state === "carried") {
    const owner = actorFrom(rec.ownerUuid);
    const item = owner?.items.get(rec.itemId);
    if (!item || (item.system.quantity ?? 1) < 1 || blocked(owner, item, rec, keywords)) return null;
    const t = tokensOf(scene, rec.ownerUuid)[0];
    if (!t) return null;
    return { ...tokenCenter(t, size), elevation: tokenElevation(t) };
  }
  if (rec.sceneId !== scene.id || rec.covered) return null;
  if (rec.state === "attached") {
    const t = scene.tokens.get(rec.tokenId);
    if (!t) return null;
    return { ...tokenCenter(t, size), elevation: tokenElevation(t) };
  }
  if (rec.state === "ground" && rec.x !== null) return { x: rec.x, y: rec.y, elevation: rec.elevation ?? 0 };
  return null;
}

export function lightData(rec, at, radii) {
  return {
    x: Math.round(at.x),
    y: Math.round(at.y),
    elevation: at.elevation ?? 0,
    walls: true,
    vision: false,
    hidden: false,
    config: {
      bright: radii.bright,
      dim: radii.dim,
      color: safeColor(rec.color),
      alpha: 0.4,
      angle: 360,
      animation: { type: null }
    },
    flags: { [MODULE_ID]: { key: rec.key } }
  };
}

/**
 * What to change so a scene's module lights match the records. Pure, so it runs in Node tests.
 * @param {{id:string,x:number,y:number,elevation:number,key:string,color:string,bright:number,dim:number}[]} existing
 * @param {Map<string, {x:number,y:number,elevation?:number}>} want  record key to placement
 * @param {Record<string, object>} records
 * @param {{bright:number, dim:number}} radii
 */
export function diffLights(existing, want, records, radii) {
  const seen = new Set();
  const updates = [];
  const deletes = [];
  for (const light of existing) {
    const at = want.get(light.key);
    if (!at || seen.has(light.key)) { deletes.push(light.id); continue; }
    seen.add(light.key);
    const d = lightData(records[light.key], at, radii);
    if (light.x !== d.x || light.y !== d.y || light.elevation !== d.elevation || light.color !== d.config.color
      || light.bright !== d.config.bright || light.dim !== d.config.dim) {
      updates.push({ _id: light.id, x: d.x, y: d.y, elevation: d.elevation, "config.color": d.config.color, "config.bright": d.config.bright, "config.dim": d.config.dim });
    }
  }
  const creates = [...want].filter(([key]) => !seen.has(key)).map(([key, at]) => lightData(records[key], at, radii));
  return { deletes, updates, creates };
}

async function reconcile(scene) {
  const records = getRecords();
  const want = new Map();
  const keywords = parseKeywords(cfg.openContainers); // once per reconcile, not once per Light (LC-9)
  for (const rec of Object.values(records)) {
    const at = placement(scene, rec, keywords);
    if (at) want.set(rec.key, at);
  }
  const existing = scene.lights.filter(l => l.getFlag(MODULE_ID, "key")).map(l => ({
    id: l.id, key: l.getFlag(MODULE_ID, "key"), x: l.x, y: l.y, elevation: l.elevation,
    color: l.config.color?.css ?? null, bright: l.config.bright, dim: l.config.dim
  }));
  const { deletes, updates, creates } = diffLights(existing, want, records, { bright: cfg.brightRadius ?? 20, dim: cfg.dimRadius ?? 40 });
  if (deletes.length) await scene.deleteEmbeddedDocuments("AmbientLight", deletes, OPT);
  if (updates.length) await scene.updateEmbeddedDocuments("AmbientLight", updates, OPT);
  if (creates.length) await scene.createEmbeddedDocuments("AmbientLight", creates, OPT);
  if (creates.length || deletes.length) log().debug("lights", { scene: scene.name, created: creates.length, updated: updates.length, deleted: deletes.length });
}
