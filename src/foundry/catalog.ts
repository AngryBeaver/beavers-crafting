/**
 * What the crafting window, the recipe list and the token menu show (FEATURES #38, step 3b): one check for all of
 * them, plan(preview) + evaluate, the same the crafting itself runs.
 */
import { copy, type Recipe, type Section } from "../core/model.js";
import { plan, type Plan } from "../core/plan.js";
import { evaluate, type Evaluation } from "../core/evaluate.js";
import type { Ports } from "../core/ports.js";
import { foundryPorts } from "./ports.js";
import { recipeOfData } from "./models.js";
import { Settings } from "../Settings.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";

/** the recipe as it is crafted: without the setting "Use attendants" there are no requirements (as in 4.x) */
export function effectiveRecipe(recipe: Recipe): Recipe {
  if (Settings.get(Settings.USE_ATTENDANTS) || recipe.requires.length === 0) return recipe;
  return { ...recipe, requires: [] };
}

/** the 5.0 recipe of a 4.x Recipe of the window / the list */
export function recipeOfLegacy(legacy: any): Recipe {
  // stored in the 5.0 shape: as it is (the 4.x shape can not hold everything, e.g. the actor of an ingredient)
  if (legacy?.source5) return recipeOfData(legacy.source5, legacy.name, legacy.img);
  const data = typeof legacy?.serialize === "function" ? legacy.serialize() : legacy;
  return recipeOfData(data, legacy?.name, legacy?.img);
}

export interface Preview {
  plan: Plan;
  evaluation: Evaluation;
}

/** the window: the plan with the choices made so far (open ones stay open), and whether the actor has it */
export async function previewOf(actorUuid: string, recipe: Recipe, options: { recipeUuid?: string; choices?: Record<string, number>; runCode?: boolean; ports?: Ports } = {}): Promise<Preview> {
  const ports = options.ports ?? foundryPorts();
  const p = await plan(effectiveRecipe(copy(recipe)), actorUuid, ports, {
    preview: true,
    choices: options.choices,
    recipeUuid: options.recipeUuid,
    runCode: options.runCode,
  });
  if (p.error) console.warn("Beavers Crafting | recipe code (preview):", p.error);
  return { plan: p, evaluation: await evaluate(p, ports) };
}

export interface RecipeStatus {
  /** something of the costs is there (the filter "available") */
  available: boolean;
  /** everything is there, it can be crafted now (the filter "usable", the yellow icon) */
  usable: boolean;
}

/**
 * the recipe list: without code, as 4.x listed them. Available: one of the costs is there (a recipe without costs
 * always); when the costs have AnyOf, one of them must match.
 */
export async function statusOf(actor: any, legacy: any, ports?: Ports): Promise<RecipeStatus> {
  if (!RecipeKnowledge.mayCraft(actor, legacy)) return { available: false, usable: false };
  const { plan: p, evaluation } = await previewOf(actor.uuid, recipeOfLegacy(legacy), { recipeUuid: legacy.uuid, runCode: false, ports });
  const costs = evaluation.lines.filter((l) => l.section === "costs" && !l.ing.data?.recipeCurrency);
  const anyOfs = costs.filter((l) => isAnyOfLine(l));
  if (anyOfs.length && !anyOfs.some((l) => (l.have ?? 0) > 0 || l.ok === true)) return { available: false, usable: false };
  const there = (l: (typeof costs)[number]) => (l.have !== undefined ? l.have > 0 : l.ok === true);
  const available = costs.length === 0 || costs.some(there);
  return { available, usable: evaluation.ok && p.problems.length === 0 };
}

/** an AnyOf cost: still open, or resolved to one of its candidates */
function isAnyOfLine(line: { ing: { kind: string; data?: Record<string, any> } }) {
  return line.ing.kind === "anyOf" || !!line.ing.data?.anyOf;
}

/** the 4.x section names the window's template uses */
export const SECTION_TYPE: Record<Section, "required" | "input" | "output"> = { requires: "required", costs: "input", results: "output" };
export const TYPE_SECTION: Record<string, Section> = { required: "requires", input: "costs", output: "results" };
