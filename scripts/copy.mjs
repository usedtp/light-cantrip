/*
 * Which loaded copy of Light Cantrip acts. Normally only the installed copy is loaded. A usedtp Logger dry run
 * loads a branch copy next to it: while the dry run runs only the branch copy acts, and afterwards only the
 * installed copy does again. Every hook and GM request goes through acting(), so two copies never both act.
 * Copies before 1.7.0 do not check this: dry-run a branch only in a world that runs 1.7.0 or newer.
 */

const me = Symbol("light-cantrip copy");
let dryRunCopy = false;

/** Does this copy act right now? */
export function acting() {
  const active = globalThis.lightCantripDryRun;
  return active ? active === me : !dryRunCopy;
}

/** Make this copy the acting one until the returned function is called. */
export function startDryRun() {
  if (globalThis.lightCantripDryRun && globalThis.lightCantripDryRun !== me) throw new Error("another Light Cantrip dry run is running");
  dryRunCopy = true;
  globalThis.lightCantripDryRun = me;
  return () => { if (globalThis.lightCantripDryRun === me) delete globalThis.lightCantripDryRun; };
}

/** Hooks.on, but the handler runs only while this copy acts. */
export function onHook(name, fn) {
  return Hooks.on(name, (...args) => (acting() ? fn(...args) : undefined));
}
