import { MODULE_ID, cfg } from "./settings.mjs";
import { log } from "./diag.mjs";
import { isActiveGM } from "./net.mjs";
import { dispelledByDarkness, tokenCenter, tokenElevation } from "./geometry.mjs";
import { serial, getRecords } from "./records.mjs";
import { endRecord } from "./spell.mjs";

/*
 * Darkness puts out Light (2024 PHB p.260). GM only. A darkness source on a scene (an AmbientLight or a token light
 * with config "negative", placed by the GM for the Darkness spell, whose dnd5e 6.1.2 item makes only a template,) counts as the Darkness
 * spell, as in Dark Vision Check. Each Light whose light area overlaps one ends, with the reason "darkness".
 * Checked when a light or token on the scene is made or changes, so a Light carried into Darkness ends too.
 */

const timers = new Map();
const radius = light => Math.max(Number(light?.bright) || 0, Number(light?.dim) || 0);

/** Darkness areas on a scene: lit darkness sources (ambient or token), in pixels and grid units. */
export function darknessAreas(scene) {
  const out = [];
  for (const l of scene.lights) {
    if (l.hidden || !l.config?.negative || l.getFlag(MODULE_ID, "key")) continue;
    out.push({ x: l.x, y: l.y, elevation: l.elevation ?? 0, radius: radius(l.config) });
  }
  for (const t of scene.tokens) {
    if (!t.light?.negative) continue;
    out.push({ ...tokenCenter(t, scene.grid.size), elevation: tokenElevation(t), radius: radius(t.light) });
  }
  return out.filter(d => d.radius > 0);
}

/** This module's lights on a scene that shine now (a covered Light has none), with their record keys. */
function moduleLights(scene) {
  return scene.lights.filter(l => !l.hidden && l.getFlag(MODULE_ID, "key")).map(l => ({
    key: l.getFlag(MODULE_ID, "key"), x: l.x, y: l.y, elevation: l.elevation ?? 0, radius: radius(l.config)
  }));
}

/** End every Light on this scene that a darkness area overlaps. Run through serial(). */
export async function checkDarkness(scene) {
  if (cfg.darknessEndsLight === false) return [];
  const darks = darknessAreas(scene);
  if (!darks.length) return [];
  const records = getRecords();
  const keys = dispelledByDarkness(moduleLights(scene), darks, scene.grid.distance / scene.grid.size).filter(k => records[k]);
  for (const key of keys) await endRecord(key, "darkness");
  if (keys.length) log().info("darkness ended Light", { scene: scene.name, count: keys.length });
  return keys;
}

/** Check a scene shortly after a change, once per burst of changes. Active GM only. */
export function scheduleDarkness(sceneId) {
  if (!isActiveGM() || !sceneId) return;
  clearTimeout(timers.get(sceneId));
  timers.set(sceneId, setTimeout(() => {
    timers.delete(sceneId);
    const scene = game.scenes.get(sceneId);
    if (scene) serial("darkness", () => checkDarkness(scene)).catch(() => null);
  }, 200));
}

/** Hook: a light was made or changed. */
export function onLightChange(light) {
  scheduleDarkness(light.parent?.id);
}

const TOKEN_KEYS = ["x", "y", "elevation", "width", "height", "light"];

/** Hook: a token was made, or moved or changed its light. */
export function onTokenChange(token, change) {
  if (change && !TOKEN_KEYS.some(k => k in change)) return;
  if (!change && !token.light?.negative) return;
  scheduleDarkness(token.parent?.id);
}
