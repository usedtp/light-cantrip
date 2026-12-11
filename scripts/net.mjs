import { MODULE_ID } from "./settings.mjs";
import { log } from "./diag.mjs";
import { acting } from "./copy.mjs";

/*
 * Players cannot edit other players' actors or create scene lights, so every change runs in the active GM's
 * browser. A request goes through usedtp Logger's GM helper (UsedtpLogger.gm, built on Foundry queries): Foundry
 * names the sender, the helper runs validate first and answers { ok, value } or { ok: false, reason }.
 * Never trust a user id inside a payload: on v14 a socket message does not say who sent it.
 */

/** How long a player waits for the GM. The GM waits longer before it gives up on a shot (watch.mjs). */
export const TIMEOUT_MS = 15000;
const helper = () => globalThis.UsedtpLogger?.gm ?? game.modules?.get("usedtp-logger")?.api?.gm ?? null;

export const isActiveGM = () => !!game.user?.isGM && game.users?.activeGM?.id === game.user.id;

/*
 * Each loaded copy keeps its own handlers here. Only one registration per action lives in the GM helper (the last
 * copy to register wins), so that registration asks which copy acts and runs that copy's handler (copy.mjs).
 */
const copies = (globalThis.lightCantripCopies ??= []);
const mine = { acting, handlers: new Map() };
copies.push(mine);
const handlerFor = action => (copies.find(c => c.acting() && c.handlers.has(action)) ?? mine).handlers.get(action);

/**
 * Register an action the active GM runs. Call at init, on every client.
 * @param {string} action
 * @param {(payload, user) => boolean} validate  shape check; must return exactly true
 * @param {(payload, user) => any} fn  throws an Error whose message is shown to the sender
 */
export function registerHandler(action, validate, fn) {
  mine.handlers.set(action, {
    validate,
    run: async (payload, user) => {
      try { return { value: (await fn(payload, user)) ?? null }; } catch (err) { return { error: String(err?.message ?? err) }; }
    }
  });
  const gm = helper();
  if (!gm) return log().warn(`usedtp Logger GM helper missing; ${action} works only for the GM`);
  gm.register(MODULE_ID, action, {
    validate: (payload, user) => handlerFor(action).validate(payload, user),
    handler: (payload, user) => handlerFor(action).run(payload, user)
  });
}

const REASON_KEY = { "no-gm": "noGM", timeout: "gmTimeout", unreachable: "gmTimeout" };

/** Run an action in the active GM's browser. Resolves with the handler's result, or null after telling the user why not. */
export async function request(action, payload) {
  const gm = helper();
  if (!gm) {
    ui.notifications.warn(game.i18n.localize("LIGHTCANTRIP.noGM"));
    return null;
  }
  const r = await gm.request(MODULE_ID, action, payload, { timeout: TIMEOUT_MS });
  if (r.ok && r.value?.error === undefined) return r.value?.value ?? null;
  if (r.ok) {
    ui.notifications.error(r.value.error);
    return null;
  }
  log().warn(`GM request ${action} refused: ${r.reason}`, payload);
  const key = REASON_KEY[r.reason];
  ui.notifications.warn(key ? game.i18n.localize(`LIGHTCANTRIP.${key}`) : game.i18n.format("LIGHTCANTRIP.refused", { reason: r.reason }));
  return null;
}
