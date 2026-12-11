import { log } from "./diag.mjs";
import { onHook } from "./copy.mjs";
import { registerGM } from "./gm.mjs";
import { registerCards } from "./cards.mjs";
import { registerAttack } from "./attack.mjs";
import { openPicker } from "./picker.mjs";
import { isLightSpell } from "./geometry.mjs";

let registered = false;

/**
 * Register every hook and GM request, once per loaded copy. main.mjs calls it at init; a dry run calls it for the
 * branch copy after ready. Each hook runs only while its copy acts (copy.mjs).
 */
export function registerAll(api) {
  if (registered) return;
  registered = true;
  registerGM();
  registerAttack();
  registerCards(api);
  // Casting the Light spell opens the picker in the caster's browser.
  onHook("dnd5e.postUseActivity", (activity) => {
    try {
      if (!isLightSpell(activity?.item)) return;
      const actor = activity.actor ?? activity.item.actor;
      openPicker(actor).catch(err => log().error("picker failed", err));
    } catch (err) {
      log().error("postUseActivity", err);
    }
  });
}
