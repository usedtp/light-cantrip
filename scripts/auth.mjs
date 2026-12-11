/* Who may do what. Pure: takes users and documents, no Foundry globals, so it runs in Node tests. */

/** A GM may do anything; a player only for an actor they own. */
export function canControl(user, ...actors) {
  if (!user) return false;
  if (user.isGM) return true;
  return actors.some(a => a?.testUserPermission?.(user, "OWNER"));
}

/**
 * Why a hand-off between two tokens is refused, or null when it is allowed.
 * @param {{disposition:number}|null} casterTok
 * @param {{disposition:number}|null} ownerTok  on the caster token's scene
 * @param {number} reach  distance between them in grid units
 * @param {number} range  allowed reach
 * @returns {null|"handoffTokens"|"handoffAlly"|"handoffRange"}
 */
export function handoffProblem(casterTok, ownerTok, reach, range) {
  if (!casterTok || !ownerTok) return "handoffTokens";
  if (ownerTok.disposition !== casterTok.disposition) return "handoffAlly";
  if (reach > range) return "handoffRange";
  return null;
}
