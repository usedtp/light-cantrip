// Foundry globals for light-cantrip Node tests: the shared usedtp test kit (usedtp-logger/test-kit) plus the
// documents this module touches: actors with items, scenes with tokens and lights, chat cards, combats, macros.
import { installFoundry, OWNERSHIP } from "usedtp-logger/test-kit";
// The real GM request helper from the pinned usedtp-logger (not in its package exports, so by path).
const gmRequest = await import(new URL("../../node_modules/usedtp-logger/scripts/gm-request.mjs", import.meta.url));

/** A Map with the Foundry Collection calls the module uses. */
class Coll extends Map {
  find(fn) { for (const v of this.values()) if (fn(v)) return v; return undefined; }
  filter(fn) { return [...this.values()].filter(fn); }
  some(fn) { return [...this.values()].some(fn); }
  map(fn) { return [...this.values()].map(fn); }
  get contents() { return [...this.values()]; }
  [Symbol.iterator]() { return this.values(); }
}

/**
 * @param {object} [o]
 * @param {Array} [o.users] default gm (GM), p1 and p2 (players)
 * @param {string} [o.me] game.user id
 */
export function setup(o = {}) {
  const env = installFoundry({
    users: o.users ?? [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player 1" }, { id: "p2", name: "Player 2" }],
    me: o.me ?? "gm",
    modules: { "light-cantrip": { id: "light-cantrip", active: true, version: "test" }, ...o.modules }
  });
  Object.assign(env, { cards: [], actors: new Map(), macros: [] });
  gmRequest._reset();
  globalThis.UsedtpLogger = { gm: { register: gmRequest.registerGMRequest, request: gmRequest.requestGM } };
  const uuids = new Map();
  const { doc, store } = env;

  // Settings hold copies, as in Foundry: a later edit of the value passed in must not change what is stored.
  game.settings.get = (m, k) => structuredClone(store.get(`${m}.${k}`));

  const embedded = (owner, name, coll, make) => ({
    async create(list) { return list.map(d => { const x = make(d); coll.set(x.id, x); env.created.push({ owner: owner.id, name, data: d }); return x; }); },
    async update(list) {
      return list.map(({ _id, ...ch }) => {
        const x = coll.get(_id);
        if (!x) return null;
        for (const [k, v] of Object.entries(ch)) {
          if (v === null && k.startsWith("flags.")) { const parts = k.split("."); const last = parts.pop(); const parent = foundry.utils.getProperty(x, parts.join(".")); if (parent) delete parent[last]; }
          else foundry.utils.setProperty(x, k, v);
        }
        env.updates.push({ owner: owner.id, name, id: _id, changes: ch });
        return x;
      });
    },
    async delete(ids) { for (const i of ids) coll.delete(i); env.deleted.push(...ids); return ids; }
  });

  /** An actor that players in `owners` own. Items: [{ name, type, system }]. */
  env.actor = ({ id, name, type = "character", owners = [], items = [] }) => {
    const ownership = { default: OWNERSHIP.NONE };
    for (const u of owners) ownership[u] = OWNERSHIP.OWNER;
    const a = doc({ id, name, type }, { ownership });
    a.uuid = `Actor.${a.id}`;
    a.items = new Coll();
    const makeItem = ({ _id, id: _ignored, ...d }) => {
      // Foundry document data carries _id; a copy without _id becomes a new document.
      const it = doc(_id ? { ...d, id: _id } : d, { ownership });
      Object.defineProperty(it, "actor", { value: a, enumerable: false });
      it.system ??= {};
      it.flags ??= {};
      it.toObject = () => {
        const data = Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(it))
          .filter(([k, d]) => "value" in d && d.enumerable && typeof d.value !== "function" && !["ownership", "author", "deleted"].includes(k))
          .map(([k, d]) => [k, d.value]));
        const { id: _id, ...rest } = structuredClone(data);
        return { _id, ...rest };
      };
      it.update = async ch => { await ops.Item.update([{ _id: it.id, ...ch }]); return it; };
      return it;
    };
    const ops = { Item: embedded(a, "Item", a.items, makeItem) };
    a.createEmbeddedDocuments = (n, l) => ops[n].create(l);
    a.updateEmbeddedDocuments = (n, l) => ops[n].update(l);
    a.deleteEmbeddedDocuments = (n, l) => ops[n].delete(l);
    for (const it of items) { const x = makeItem({ ...it, _id: it.id }); a.items.set(x.id, x); }
    uuids.set(a.uuid, a);
    env.actors.set(a.id, a);
    return a;
  };

  const scenes = new Coll();
  env.scene = ({ id, name = id, gridSize = 100, distance = 5 } = {}) => {
    const s = doc({ id, name });
    s.grid = { size: gridSize, distance, units: "ft" };
    s.tokens = new Coll();
    s.lights = new Coll();
    s.dimensions = { sceneRect: { x: 0, y: 0, width: 4000, height: 4000 } };
    const makeLight = d => {
      const l = doc({ ...d, config: { ...d.config, color: d.config?.color ? { css: d.config.color } : null } });
      return l;
    };
    const ops = { AmbientLight: embedded(s, "AmbientLight", s.lights, makeLight) };
    const fixColor = list => list.map(u => ("config.color" in u ? { ...u, "config.color": { css: u["config.color"] } } : u));
    s.createEmbeddedDocuments = (n, l) => ops[n].create(l);
    s.updateEmbeddedDocuments = (n, l) => ops[n].update(fixColor(l));
    s.deleteEmbeddedDocuments = (n, l) => ops[n].delete(l);
    scenes.set(s.id, s);
    game.scenes.viewed ??= s;
    return s;
  };

  /** A token for an actor on a scene, at grid square (gx, gy). */
  env.token = (scene, actor, { gx = 0, gy = 0, disposition = 1, id } = {}) => {
    const t = doc({ ...(id ? { id } : {}), x: gx * scene.grid.size, y: gy * scene.grid.size, width: 1, height: 1, elevation: 0, disposition, name: actor.name });
    Object.defineProperty(t, "actor", { value: actor, enumerable: false });
    Object.defineProperty(t, "parent", { value: scene, enumerable: false });
    t.document = t;
    scene.tokens.set(t.id, t);
    return t;
  };

  Object.assign(game.scenes, {
    get: id => scenes.get(id) ?? null,
    active: null,
    filter: fn => scenes.filter(fn),
    find: fn => scenes.find(fn),
    [Symbol.iterator]: () => scenes.values()
  });
  game.users[Symbol.iterator] = () => game.users.contents.values();
  game.combats = new Coll();
  game.macros = { find: fn => env.macros.find(fn) };
  globalThis.Macro = { create: async d => { const m = doc(d); env.macros.push(m); return m; } };
  globalThis.fromUuidSync = uuid => uuids.get(uuid) ?? null;
  globalThis.ChatMessage = {
    create: async d => { env.cards.push(d); return d; },
    getSpeaker: ({ actor } = {}) => ({ alias: actor?.name })
  };
  game.i18n.format = (k, data) => `${k} ${JSON.stringify(data ?? {})}`;
  game.user.targets = new Set();

  /** Run every hook registered under name with these arguments, and wait for the async ones. */
  env.fire = (name, ...args) => Promise.all([...env.hooks.values()].filter(h => h.name === name).map(h => h.fn(...args)));
  /** Log entries at one level. */
  env.at = level => env.logged.filter(e => e.level === level);
  /** Wait for queued GM jobs and the 150 ms reconcile timers. */
  env.settle = (ms = 200) => new Promise(r => setTimeout(r, ms));
  return env;
}

export { OWNERSHIP };
