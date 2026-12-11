import { cfg } from "./settings.mjs";

/* Small helpers every file shares. */

/** Text for HTML. Foundry's escapeHTML escapes & < > " and ', so it is safe in attributes too. */
export const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** A document from its UUID, or null when it is gone or the UUID is bad. */
export const actorFrom = uuid => { try { return fromUuidSync(uuid); } catch (err) { return null; } };

/** The records setting as stored. Read only: GM code copies it with getRecords() before changing it. */
export const liveRecords = () => cfg.records ?? {};
