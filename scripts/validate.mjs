/* Shape checks for requests the GM runs. Pure: no Foundry globals, so they run in Node tests. */

export const DEFAULT_COLOR = "#ffe7b3";
const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[A-Za-z0-9.-]{1,200}$/;

/** A Light color, only as #rrggbb. Anything else (CSS such as url(...)) gives the fallback. */
export const safeColor = (c, fallback = DEFAULT_COLOR) => (HEX.test(c ?? "") ? c : HEX.test(fallback ?? "") ? fallback : DEFAULT_COLOR);

const isId = v => typeof v === "string" && ID.test(v);
const isNum = v => typeof v === "number" && Number.isFinite(v);
const optional = (v, test) => v === undefined || v === null || test(v);
const only = (p, keys) => !!p && typeof p === "object" && !Array.isArray(p) && Object.keys(p).every(k => keys.includes(k));

/** Validators by action. Each returns exactly true for a payload of the right shape. */
export const VALIDATE = {
  cast: p => only(p, ["casterUuid", "ownerUuid", "itemId", "color"]) && isId(p.casterUuid) && optional(p.ownerUuid, isId)
    && isId(p.itemId) && optional(p.color, c => typeof c === "string" && c.length <= 32),
  cover: p => only(p, ["key", "covered"]) && isId(p.key) && optional(p.covered, v => typeof v === "boolean"),
  dismiss: p => only(p, ["key"]) && isId(p.key),
  collect: p => only(p, ["key"]) && isId(p.key),
  end: p => only(p, ["key"]) && isId(p.key),
  fired: p => only(p, ["key", "state", "sceneId", "tokenId", "x", "y", "elevation"]) && isId(p.key) && isId(p.sceneId)
    && optional(p.elevation, isNum)
    && (p.state === "attached" ? isId(p.tokenId) : p.state === "ground" && isNum(p.x) && isNum(p.y))
};
