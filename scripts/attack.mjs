import { onHook } from "./copy.mjs";
import { houseRule } from "./settings.mjs";
import { liveRecords } from "./util.mjs";
import { log } from "./diag.mjs";
import { request } from "./net.mjs";
import { postShotCard } from "./cards.mjs";
import { landingPoint, attackHits, tokenCenter, tokenElevation } from "./geometry.mjs";

/*
 * Lit ammunition and thrown weapons. Runs in the attacker's browser.
 *  - dnd5e.preRollAttack: if the weapon uses ammunition and the attacker carries a lit piece that fits, it is
 *    loaded (preselected in the attack dialog). The player can still pick other ammunition there.
 *  - dnd5e.postRollAttack (after ammunition is used up): if the lit piece was fired or thrown, tell the GM where
 *    the light goes. 2024 PHB: the lit object ends up in the target's space, hit or miss. House rules: a hit
 *    sticks the light to the target (hitSticks), a miss scatters 1d8 direction and 1d4 squares (missScatter).
 * Logging: debug for the steps, one info per shot outcome (these run in players' browsers and each info is saved).
 */

const records = () => Object.values(liveRecords());

function carriedLit(actor) {
  if (!actor) return [];
  return records().filter(r => r.ownerUuid === actor.uuid && r.state === "carried");
}

function onPreRollAttack(config) {
  const activity = config?.subject;
  const weapon = activity?.item;
  const actor = activity?.actor ?? weapon?.actor;
  const lit = carriedLit(actor);
  if (!lit.length) return;
  if (!weapon?.system?.properties?.has?.("amm")) {
    log().debug("attack with a Light active, weapon takes no ammunition", { weapon: weapon?.name, mode: config.attackMode });
    return;
  }
  const wanted = weapon.system.ammunition?.type;
  for (const rec of lit) {
    const ammo = actor.items.get(rec.itemId);
    if (!ammo || ammo.system?.type?.value !== "ammo" || (ammo.system.quantity ?? 0) < 1) continue;
    if (wanted && ammo.system.type.subtype !== wanted) continue;
    config.ammunition = ammo.id;
    if (config.rolls?.[0]?.options) config.rolls[0].options.ammunition = ammo.id;
    log().debug("lit ammunition loaded", { weapon: weapon.name, ammo: ammo.name, ammoId: ammo.id });
    return;
  }
  log().debug("lit item does not fit this weapon", { weapon: weapon.name, wanted, lit: lit.map(r => r.originalName) });
}

function firedRecord(roll, activity) {
  const actor = activity?.actor ?? activity?.item?.actor;
  const lit = carriedLit(actor);
  if (!lit.length) return null;
  const ammoId = roll.options?.ammunition;
  if (ammoId) return lit.find(r => r.itemId === ammoId) ?? null;
  const mode = roll.options?.attackMode ?? "";
  if (mode.startsWith("thrown") && !activity.item.system?.properties?.has?.("ret")) {
    return lit.find(r => r.itemId === activity.item.id) ?? null;
  }
  return null;
}

/**
 * Tell the GM where the shot went, then post the card. The GM goes first: by now dnd5e may have deleted the last
 * lit piece, and the card should only say where the light landed once the GM has placed it (LC-8).
 */
async function shoot(rec, where, text, extra) {
  const ok = await request("fired", { key: rec.key, ...where });
  if (ok !== true) return false;
  await postShotCard(rec, text, extra);
  return true;
}

async function onPostRollAttack(rolls, { subject } = {}) {
  const roll = rolls?.[0];
  if (!roll || !subject) return;
  const rec = firedRecord(roll, subject);
  if (!rec) {
    if (carriedLit(subject.actor).length) {
      log().debug("attack did not use the lit item", { item: subject.item?.name, ammunition: roll.options?.ammunition ?? null, mode: roll.options?.attackMode ?? null });
    }
    return;
  }
  log().debug("lit item fired", { item: rec.originalName, weapon: subject.item?.name, total: roll.total, targets: game.user.targets.size });
  const ammo = subject.actor?.items.get(rec.itemId);
  if (ammo?.system?.properties?.has?.("ret")) return; // returning ammunition comes back with its light

  const scene = canvas?.scene;
  if (!scene) return;
  const size = scene.grid.size;
  const targetToken = [...game.user.targets][0]?.document ?? null;
  const shooter = scene.tokens.find(t => t.actor?.uuid === subject.actor?.uuid);

  if (!targetToken) {
    const at = shooter ? tokenCenter(shooter, size) : null;
    if (!at) {
      log().unclear("no-target-no-token", "lit projectile fired with no target and no token on the scene", { item: rec.originalName });
      return;
    }
    ui.notifications.warn(game.i18n.localize("LIGHTCANTRIP.attack.noTarget"));
    log().unclear(`no-target-${rec.key}`, "lit projectile fired with no target; light dropped at the shooter", { item: rec.originalName });
    return shoot(rec, { state: "ground", sceneId: scene.id, x: at.x, y: at.y, elevation: tokenElevation(shooter) },
      game.i18n.format("LIGHTCANTRIP.attack.noTargetCard", { item: rec.originalName }), { speaker: ChatMessage.getSpeaker({ actor: subject.actor }) });
  }

  const ac = roll.options?.target ?? targetToken.actor?.system?.attributes?.ac?.value;
  const hit = attackHits({ total: roll.total, isCritical: roll.isCritical, isFumble: roll.isFumble, ac });
  if (hit === null) log().unclear(`no-ac-${targetToken.id}`, "could not read target AC; treated as a miss", { target: targetToken.name });

  const speaker = ChatMessage.getSpeaker({ actor: subject.actor });
  if (hit && houseRule("hitSticks")) {
    log().info("lit projectile hit, light sticks", { item: rec.originalName, target: targetToken.name, total: roll.total, ac });
    return shoot(rec, { state: "attached", sceneId: scene.id, tokenId: targetToken.id },
      game.i18n.format("LIGHTCANTRIP.attack.hit", { item: rec.originalName, target: targetToken.name }), { speaker });
  }
  if (hit || !houseRule("missScatter")) {
    const at = tokenCenter(targetToken, size);
    log().info(`lit projectile ${hit ? "hit" : "missed"}, light in the target's space`, { item: rec.originalName, target: targetToken.name, total: roll.total, ac });
    return shoot(rec, { state: "ground", sceneId: scene.id, x: at.x, y: at.y, elevation: tokenElevation(targetToken) },
      game.i18n.format(`LIGHTCANTRIP.attack.${hit ? "hitDrop" : "missDrop"}`, { item: rec.originalName, target: targetToken.name }), { speaker });
  }

  // Miss: d8 picks the direction, d4 the distance in squares from the target.
  const dirRoll = await new Roll("1d8").evaluate();
  const distRoll = await new Roll("1d4").evaluate();
  const center = tokenCenter(targetToken, size);
  const rect = scene.dimensions?.sceneRect;
  const land = landingPoint(center, dirRoll.total, distRoll.total, size, rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : undefined);
  log().info("lit projectile missed", { item: rec.originalName, target: targetToken.name, d8: dirRoll.total, d4: distRoll.total });
  return shoot(rec, { state: "ground", sceneId: scene.id, x: land.x, y: land.y, elevation: tokenElevation(targetToken) },
    game.i18n.format("LIGHTCANTRIP.attack.miss", {
      item: rec.originalName, squares: distRoll.total, feet: distRoll.total * scene.grid.distance,
      units: scene.grid.units ?? "ft", dir: land.dir, target: targetToken.name
    }), { rolls: [dirRoll, distRoll], speaker });
}

export function registerAttack() {
  onHook("dnd5e.preRollAttack", config => {
    try { onPreRollAttack(config); } catch (err) { log().error("preRollAttack", err); }
  });
  onHook("dnd5e.postRollAttack", (rolls, data) => {
    log().guard("lit projectile", () => onPostRollAttack(rolls, data));
  });
}
