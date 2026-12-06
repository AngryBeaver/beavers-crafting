/**
 * The 5.0 core in Foundry, next to the 4.x code until the UI is connected (FEATURES #38, step 3):
 * game["beavers-crafting"].v5.craft(actorUuid, recipeUuid) and the parts it is made of.
 */
import { plan, type PlanOptions } from "../core/plan.js";
import { evaluate } from "../core/evaluate.js";
import { Machine } from "../core/machine.js";
import { recipeFromLegacy } from "../core/legacy.js";
import { craftingFromLegacy } from "../core/legacyCrafting.js";
import { foundryPorts } from "./ports.js";
import { craftingOf, craftingsOf, recipeOfData, recipeOfItem } from "./models.js";
import { Settings } from "../Settings.js";
import { trustStoredCode } from "../helpers/UserCode.js";

/** the 5.0 recipe of a recipe item (4.x data converted by the RecipeModel) */
export async function recipeOf(uuid: string) {
  const item: any = await fromUuid(uuid);
  if (!item) throw new Error(`Beavers Crafting | recipe ${uuid} not found`);
  return recipeOfItem(item);
}

export const v5 = {
  plan,
  evaluate,
  Machine,
  recipeFromLegacy,
  craftingFromLegacy,
  recipeOfData,
  craftingOf,
  craftingsOf,
  foundryPorts,
  recipeOf,
  /** plans and crafts (time "instantly": all checks at once; "interaction": started) */
  async craft(actorUuid: string, recipeUuid: string, options: PlanOptions & { time?: "instantly" | "interaction" } = {}) {
    const ports = foundryPorts();
    const recipe = await recipeOf(recipeUuid);
    const p = await plan(recipe, actorUuid, ports, { ...options, recipeUuid });
    const machine = new Machine(ports);
    const time = options.time ?? recipe.time ?? Settings.get(Settings.TIME_TO_CRAFT);
    const result = time === "interaction" ? await machine.start(p) : await machine.craft(p);
    if (result.refused?.reasons.length) ports.warn?.(result.refused.reasons.join(", "));
    return result;
  },
  /** the next check of a running crafting stored on the actor; a crafting stored by 4.x goes on as well */
  async rollCheck(actorUuid: string, craftingId: string) {
    const actor: any = await fromUuid(actorUuid);
    const data = craftingOf(actor, craftingId.replace(/\./g, "-"));
    if (!data) throw new Error(`Beavers Crafting | no crafting ${craftingId}`);
    // old code that rewrote its macro (4.21.5): runs for the player who stored the crafting
    trustStoredCode(data.recipeUuid, data.recipe.code ?? "", actor);
    return { outcome: await new Machine(foundryPorts()).rollCheck(data), crafting: data };
  },
};
