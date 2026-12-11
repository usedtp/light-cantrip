// Foundry globals for light-cantrip Node tests: the shared usedtp test kit v2 (installWorld from usedtp-logger/test-kit)
// with fake timers. Documents, hooks, permissions, chat messages, macros, the logger and the GM helper are the kit's.
//   const env = setup();                 users gm (GM), p1 and p2 (players); game.user is gm
//   const scene = env.scene({ id: "s1" }); const a = env.actor({ id: "a", owners: ["p1"], items: [...] });
//   env.token(scene, a, { x: 100, y: 100 });
//   await env.wait();                    runs the 150 ms reconcile timers and waits for what they start
import { mock } from "node:test";
import { installWorld, OWNERSHIP } from "usedtp-logger/test-kit";

/**
 * @param {object} [o]
 * @param {Array} [o.users] default gm (GM), p1 and p2 (players)
 * @param {string} [o.me] game.user id
 */
export function setup(o = {}) {
  const env = installWorld({
    users: o.users ?? [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player 1" }, { id: "p2", name: "Player 2" }],
    me: o.me ?? "gm",
    modules: { "light-cantrip": { id: "light-cantrip", active: true, version: "test" }, ...o.modules }
  });

  // KIT-GAP: game.settings.get returns the stored value; Foundry returns a copy, so code that edits a fetched
  // records object without saving it must not change what is stored.
  game.settings.get = (m, k) => structuredClone(env.store.get(`${m}.${k}`));
  // KIT-GAP: an AmbientLight's config.color is a Color in Foundry (the module reads .css); the kit keeps the string.
  const toColor = light => { if (typeof light.config?.color === "string") light.config.color = { css: light.config.color }; };
  Hooks.on("createAmbientLight", toColor);
  Hooks.on("updateAmbientLight", toColor);
  // KIT-GAP: User#targets (the tokens a user targets) is not in the kit.
  for (const u of game.users.contents) u.targets = new Set();
  game.time = { worldTime: 0 };
  // KIT-GAP: foundry.applications.api.DialogV2 is not in the kit. Each dialog is recorded in env.dialogs and answered
  // by the function given to env.answerDialogs; the default closes it (null).
  env.dialogs = [];
  let answer = () => null;
  env.answerDialogs = fn => { answer = fn; };
  const dialog = kind => async options => { const d = { kind, options }; env.dialogs.push(d); return answer(d); };
  foundry.applications.api = { DialogV2: { prompt: dialog("prompt"), wait: dialog("wait") } };
  /** An answer that presses a prompt's OK with these form values, through the dialog's own callback. */
  env.submit = values => ({ options }) => options.ok.callback(new Event("submit"), {
    form: { elements: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])) }
  });
  // Readable keys with their data in assertions: "LIGHTCANTRIP.x {"item":"Bolts"}".
  game.i18n.format = (k, data) => `${k} ${JSON.stringify(data ?? {})}`;

  // Every timer in the file is fake: reconcile (150 ms) and the item-gone grace (20 s) run only when a test ticks.
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  /** Advance fake time (default past the 150 ms reconcile) and wait for the work the timers start. */
  env.wait = async (ms = 200) => { mock.timers.tick(ms); await env.settle(); };
  /** Drop every pending fake timer, so a timer one test started never runs in the next. */
  env.clearTimers = () => { mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout"] }); };
  /** Fire a hook as Foundry does and wait for its async handlers. */
  env.fire = async (name, ...args) => { Hooks.callAll(name, ...args); await env.settle(); };
  /** Chat cards this module posted, in order. */
  env.cards = () => game.messages.contents;
  return env;
}

export { OWNERSHIP };
