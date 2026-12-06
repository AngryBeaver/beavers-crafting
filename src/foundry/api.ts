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
import { Recipe as LegacyRecipe } from "../Recipe.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";
import type { Recipe } from "../core/model.js";
import { effectiveRecipe, previewOf, statusOf } from "./catalog.js";
import { legacyReport } from "./report.js";

type CraftOptions = PlanOptions & { time?: "instantly" | "interaction" };

/** plans and runs a 5.0 recipe; refusals are told as 4.x told them */
async function run(actorUuid: string, recipe: Recipe, recipeUuid: string | undefined, options: CraftOptions) {
  const ports = foundryPorts();
  recipe = effectiveRecipe(recipe);
  const p = await plan(recipe, actorUuid, ports, { ...options, recipeUuid });
  const machine = new Machine(ports);
  const time = options.time ?? recipe.time ?? Settings.get(Settings.TIME_TO_CRAFT);
  const result = time === "interaction" ? await machine.start(p) : await machine.craft(p);
  if (result.refused?.reasons.length) {
    const actor: any = await fromUuid(actorUuid);
    ports.warn?.(game["i18n"].format("beaversCrafting.crafting-app.notEnough", { actor: actor?.name, recipe: recipe.name, items: result.refused.reasons.join(", ") }));
  }
  return result;
}

/** a blueprint the actor has not learned is refused (4.x: Crafting.mayCraft) */
async function mayCraft(actorUuid: string, legacy: any): Promise<boolean> {
  const actor: any = await fromUuid(actorUuid);
  if (!legacy || RecipeKnowledge.mayCraft(actor, legacy)) return true;
  ui.notifications?.warn(game["i18n"].format("beaversCrafting.knowledge.notKnown", { actor: actor?.name, recipe: legacy.name }));
  return false;
}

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
  previewOf,
  statusOf,
  /** recipes and crafting hooks still on the 4.x API */
  legacyReport,
  /** plans and crafts (time "instantly": all checks at once; "interaction": started) */
  async craft(actorUuid: string, recipeUuid: string, options: CraftOptions = {}) {
    const item: any = await fromUuid(recipeUuid);
    if (item && !(await mayCraft(actorUuid, LegacyRecipe.fromItem(item)))) return { refused: { reasons: [] } };
    return run(actorUuid, await recipeOf(recipeUuid), recipeUuid, options);
  },
  /**
   * crafts a recipe as the crafting window holds it (4.x Recipe: its choices made, checks picked);
   * the code comes from its recipe item (codeSource)
   */
  async craftRecipe(actorUuid: string, legacy: any, options: CraftOptions = {}) {
    if (!(await mayCraft(actorUuid, legacy))) return { refused: { reasons: [] } };
    const data = typeof legacy?.serialize === "function" ? legacy.serialize() : legacy;
    const recipe = recipeOfData(data, legacy.name, legacy.img);
    return run(actorUuid, recipe, legacy.codeSource ?? legacy.uuid, options);
  },
  /**
   * crafts a 5.0 recipe with the choices made in the crafting window (Plan.choices); legacy: the Recipe of the
   * window, for the blueprint check
   */
  async craftChosen(actorUuid: string, recipe: Recipe, recipeUuid: string | undefined, choices: Record<string, number>, legacy?: any) {
    if (!(await mayCraft(actorUuid, legacy))) return { refused: { reasons: [] } };
    return run(actorUuid, recipe, recipeUuid, { choices });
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
