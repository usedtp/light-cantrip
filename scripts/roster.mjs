import { houseRule } from "./settings.mjs";
import { esc, liveRecords } from "./util.mjs";
import { request } from "./net.mjs";
import { DURATION_S } from "./records.mjs";

/* The GM's list of every active Light: the lit object, who holds it, time left, and a Dismiss button for each. */

const L = (key, data) => (data ? game.i18n.format(`LIGHTCANTRIP.roster.${key}`, data) : game.i18n.localize(`LIGHTCANTRIP.roster.${key}`));

/** Seconds of game time a Light has left, or null when it lasts until dismissed. Pure. */
export function secondsLeft(rec, worldTime, untilDismissed) {
  if (untilDismissed) return null;
  const start = typeof rec.startedWorld === "number" ? rec.startedWorld : worldTime;
  return Math.max(0, start + DURATION_S - worldTime);
}

/**
 * Plain rows for the list, the Light that ends soonest first. Pure.
 * @param {Record<string, object>} records
 * @param {number} worldTime
 * @param {boolean} untilDismissed
 * @param {{scene?: (id:string)=>string|null, token?: (sceneId:string, tokenId:string)=>string|null}} [names]
 */
export function rosterRows(records, worldTime, untilDismissed, names = {}) {
  return Object.values(records).map(rec => {
    const scene = rec.state === "carried" ? null : (names.scene?.(rec.sceneId) ?? null);
    const holder = rec.state === "carried" ? rec.ownerName
      : rec.state === "attached" ? (names.token?.(rec.sceneId, rec.tokenId) ?? null) : null;
    return {
      key: rec.key, item: rec.originalName, caster: rec.casterName, state: rec.state, holder, scene,
      covered: !!rec.covered, left: secondsLeft(rec, worldTime, untilDismissed)
    };
  }).sort((a, b) => ((a.left ?? Infinity) - (b.left ?? Infinity)) || a.item.localeCompare(b.item));
}

function whereText(row) {
  if (row.state === "carried") return L("carried", { who: row.holder ?? "?" });
  if (row.state === "attached") return L("attached", { who: row.holder ?? "?", scene: row.scene ?? "?" });
  return L("ground", { scene: row.scene ?? "?" });
}

function leftText(left) {
  if (left === null) return L("untilDismissed");
  if (left <= 0) return L("ending");
  return L("minutes", { m: Math.ceil(left / 60) });
}

function table(rows) {
  if (!rows.length) return `<p>${esc(L("none"))}</p>`;
  const head = ["item", "holder", "caster", "left"].map(k => `<th>${esc(L(`col.${k}`))}</th>`).join("");
  const body = rows.map(r => `<tr><td>${esc(r.item)}${r.covered ? ` <em>${esc(L("covered"))}</em>` : ""}</td>`
    + `<td>${esc(whereText(r))}</td><td>${esc(r.caster)}</td><td>${esc(leftText(r.left))}</td></tr>`).join("");
  return `<table class="light-cantrip-roster"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

const sceneName = id => game.scenes.get(id)?.name ?? null;
const tokenName = (sceneId, tokenId) => game.scenes.get(sceneId)?.tokens.get(tokenId)?.name ?? null;

/** GM: open the list. Dismiss ends that Light and the list opens again with what is left; Close shuts it. */
export async function openRoster() {
  if (!game.user?.isGM) return ui.notifications.warn(L("gmOnly"));
  const { DialogV2 } = foundry.applications.api;
  for (;;) {
    const rows = rosterRows(liveRecords(), game.time?.worldTime ?? 0, houseRule("untilDismissed"), { scene: sceneName, token: tokenName });
    const buttons = rows.map((r, i) => ({ action: `end-${i}`, label: L("dismiss", { item: r.item, caster: r.caster }), icon: "fa-solid fa-xmark" }));
    buttons.push({ action: "close", label: L("close"), icon: "fa-solid fa-check", default: true });
    const choice = await DialogV2.wait({
      window: { title: L("title"), icon: "fa-solid fa-lightbulb" },
      content: table(rows),
      buttons,
      rejectClose: false
    });
    const row = typeof choice === "string" && choice.startsWith("end-") ? rows[Number(choice.slice(4))] : null;
    if (!row) return null;
    await request("end", { key: row.key });
  }
}
