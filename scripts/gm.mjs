import { log } from "./diag.mjs";
import { isActiveGM, registerHandler } from "./net.mjs";
import { acting, onHook } from "./copy.mjs";
import { VALIDATE } from "./validate.mjs";
import { serial } from "./records.mjs";
import { scheduleReconcile, scheduleReconcileAll } from "./lights.mjs";
import { cast, setCover, dismiss, collect, fired, endRecord, expire } from "./spell.mjs";
import {
  onUpdateToken, onDeleteToken, onCreateItem, onDeleteItem, onUpdateItem, onUpdateScene, onDeleteCombat, ensureMacro
} from "./watch.mjs";

/*
 * GM side wiring. The work lives in:
 *   records.mjs  the record store and serial()   auth.mjs   who may do what
 *   spell.mjs    cast, end, collect, expire       lights.mjs scene lights
 *   watch.mjs    world hooks and the macro
 */

export { DURATION_S, getRecords, serial } from "./records.mjs";
export { endRecord, expire } from "./spell.mjs";
export { scheduleReconcile, scheduleReconcileAll } from "./lights.mjs";

export function registerGM() {
  const on = (action, fn) => registerHandler(action, VALIDATE[action], (p, u) => serial(action, () => fn(p, u)));
  on("cast", cast);
  on("cover", setCover);
  on("dismiss", dismiss);
  on("collect", collect);
  on("fired", fired);
  on("end", (p, u) => {
    if (!u?.isGM) throw new Error(game.i18n.localize("LIGHTCANTRIP.err.notYours"));
    return endRecord(p.key, "gm");
  });

  const gm = fn => (...args) => { if (isActiveGM()) fn(...args); };
  const Hooks = { on: onHook };
  Hooks.on("updateToken", gm(onUpdateToken));
  Hooks.on("createToken", gm(t => scheduleReconcile(t.parent?.id)));
  Hooks.on("deleteToken", gm(t => serial("token deleted", () => onDeleteToken(t)).catch(() => null)));
  Hooks.on("createItem", gm((i, o) => serial("item created", () => onCreateItem(i, o)).catch(() => null)));
  Hooks.on("deleteItem", gm(onDeleteItem));
  Hooks.on("updateItem", gm(onUpdateItem));
  Hooks.on("updateScene", gm(onUpdateScene));
  Hooks.on("deleteCombat", gm(c => serial("combat ended", () => onDeleteCombat(c)).catch(() => null)));
  Hooks.on("updateWorldTime", gm(t => serial("expire", () => expire(t)).catch(() => null)));

  globalThis.Hooks.once("ready", () => {
    if (!isActiveGM() || !acting()) return;
    scheduleReconcileAll();
    serial("expire", () => expire()).catch(() => null);
    ensureMacro().catch(err => log().error("macro create failed", err));
  });
}
