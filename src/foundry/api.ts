/**
 * The public API of Beaver's Crafting 5.x: game["beavers-crafting"].v5 (macros.md "Code and API", with the versioning rule), and the
 * crafting functions crafting itself uses.
 */
import { plan, type PlanOptions } from "../core/plan.js";
import { hasKind, registerPublicKind } from "../core/kinds.js";
import { evaluate } from "../core/evaluate.js";
import { Machine } from "../core/machine.js";
import { foundryPorts } from "./ports.js";
import { craftingOf, craftingsOf, recipeOfData, recipeOfItem } from "./models.js";
import { deprecated, deprecatedProperty } from "./deprecate.js";
import { recipeFromLegacy } from "../core/legacy.js";
import { craftingFromLegacy } from "../core/legacyCrafting.js";
import { Settings } from "../Settings.js";
import { Recipe as LegacyRecipe, missingModules } from "../Recipe.js";
import { RecipeKnowledge } from "../RecipeKnowledge.js";
import type { Recipe } from "../core/model.js";
import { effectiveRecipe, previewOf, statusOf } from "./catalog.js";
import { legacyReport } from "./report.js";
import { addBuiltinHook } from "../CraftingHooks.js";
import { choicesForToken } from "../TokenChoices.js";
import { tokenActions } from "../TokenActions.js";
import { resetUsed, usedOf } from "./bodies.js";
import { registerInventory, sharedActorOf } from "./shared.js";

type CraftOptions = PlanOptions & {
  time?: "instantly" | "interaction";
  /**
   * uuid of a token document (5.5.0): the token the crafting is started on. It fills the AnyOf lines of Required it
   * fits (choices given win). On a client without a canvas (a mobile) the caller vouches it is in reach: it counts
   * without the reach and wall check. With a canvas the normal check runs.
   */
  token?: string;
};

/** plans and runs a 5.0 recipe; refusals are told as 4.x told them */
async function run(actorUuid: string, recipe: Recipe, recipeUuid: string | undefined, options: CraftOptions) {
  const { token: tokenUuid, ...planOptions } = options;
  const token: any = tokenUuid ? await fromUuid(tokenUuid) : undefined;
  if (tokenUuid && !token?.actor) throw new Error(`Beavers Crafting | token ${tokenUuid} not found`);
  const ports = foundryPorts(undefined, { tokens: token ? [token] : [] });
  const missing = missingModules(recipe.modules);
  if (missing.length) {
    ports.warn?.(game["i18n"].format("beaversCrafting.v5.modulesMissing", { recipe: recipe.name, modules: missing.join(", ") }));
    return { refused: { reasons: [] } };
  }
  recipe = effectiveRecipe(recipe);
  if (token) {
    planOptions.choices = { ...(await choicesForToken(recipe, actorUuid, token, undefined, ports)), ...(planOptions.choices ?? {}) };
  }
  const p = await plan(recipe, actorUuid, ports, { ...planOptions, recipeUuid });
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

/**
 * crafts a recipe as the crafting window holds it (4.x Recipe: its choices made, checks picked); the code comes from
 * its recipe item (codeSource). Crafting itself (the 4.x facade) calls it directly.
 */
export async function craftRecipe(actorUuid: string, legacy: any, options: CraftOptions = {}) {
  if (!(await mayCraft(actorUuid, legacy))) return { refused: { reasons: [] } };
  const data = typeof legacy?.serialize === "function" ? legacy.serialize() : legacy;
  const recipe = recipeOfData(data, legacy.name, legacy.img);
  return run(actorUuid, recipe, legacy.codeSource ?? legacy.uuid, options);
}

/**
 * crafts a 5.0 recipe with the choices made in the crafting window (Plan.choices); legacy: the Recipe of the window,
 * for the blueprint check. The crafting window calls it directly.
 */
export async function craftChosen(actorUuid: string, recipe: Recipe, recipeUuid: string | undefined, choices: Record<string, number>, legacy?: any, checkPicks?: Record<number, number>) {
  if (!(await mayCraft(actorUuid, legacy))) return { refused: { reasons: [] } };
  return run(actorUuid, recipe, recipeUuid, { choices, checkPicks });
}

const NS = 'game["beavers-crafting"]';
const WINDOW = "It is a part of the crafting window, not of the API (see macros.md).";
const REMOVED = `It is removed without a replacement. ${WINDOW}`;

/**
 * The API of Beaver's Crafting (macros.md "Code and API"): directly on game["beavers-crafting"]. What is here stays;
 * what changes warns for a whole major version first (src/foundry/deprecate.ts), then it may be removed.
 */
export const api = {
  /** plans and crafts (time "instantly": all checks at once; "interaction": started) */
  async craft(actorUuid: string, recipeUuid: string, options: CraftOptions = {}) {
    const item: any = await fromUuid(recipeUuid);
    if (item && !(await mayCraft(actorUuid, LegacyRecipe.fromItem(item)))) return { refused: { reasons: [] } };
    return run(actorUuid, await recipeOf(recipeUuid), recipeUuid, options);
  },
  /** the next check of a running crafting stored on the actor; a crafting stored by 4.x goes on as well */
  async rollCheck(actorUuid: string, craftingId: string) {
    const actor: any = await fromUuid(actorUuid);
    const data = craftingOf(actor, craftingId.replace(/\./g, "-"));
    if (!data) throw new Error(`Beavers Crafting | no crafting ${craftingId}`);
    return { outcome: await new Machine(foundryPorts()).rollCheck(data), crafting: data };
  },
  /**
   * the recipes the actor can start on the token (token context, 5.5.0), as the token menu shows them; needs the
   * canvas of the token's scene (reach and walls), e.g. on a table screen for a mobile. Start one with
   * craft(actorUuid, recipeUuid, { token: tokenUuid }) when atOnce and ready, otherwise it needs the crafting window.
   * picks (5.5.1): check steps whose alternatives must be picked first (step, options: index and the check as html);
   * readyWithPicks: then it can start, craft(…, { token, checkPicks: { [step]: index } }).
   */
  async tokenActions(tokenUuid: string, actorUuid: string): Promise<{ recipeUuid: string, name: string, img: string, check: string, atOnce: boolean, ready: boolean, picks: { step: number, options: { index: number, check: string }[] }[], readyWithPicks: boolean }[]> {
    const document: any = await fromUuid(tokenUuid);
    const crafter: any = await fromUuid(actorUuid);
    const token = document?.object;
    if (!token || !crafter) return [];
    return (await tokenActions(token, crafter)).map(a => ({
      recipeUuid: a.recipe.uuid, name: a.recipe.name, img: a.recipe.img, check: a.check, atOnce: a.atOnce, ready: a.ready,
      picks: a.picks, readyWithPicks: a.readyWithPicks,
    }));
  },
  /** the recipe of a recipe item */
  recipeOf,
  /** a crafting stored on an actor (key: its id) */
  craftingOf,
  /** all craftings stored on an actor */
  craftingsOf,
  /** recipes and crafting hooks still on the 4.x API */
  legacyReport,
  /**
   * another module adds an ingredient kind (types/beavers-crafting.d.ts, KindDefinition); call it in
   * Hooks.once("beavers-crafting.ready", api => api.registerKind({...})). Built-in kinds can not be replaced.
   */
  registerKind: registerPublicKind,
  /** whether an ingredient kind is registered */
  hasKind,
  /**
   * a module ships a row of the setting "Crafting hooks" (types: CraftingHookRow); call it in
   * Hooks.once("beavers-crafting.ready", api => api.addBuiltinHook({...})). The same name again replaces the row.
   */
  addBuiltinHook,
  /**
   * the marks of a token (uuid of the token document) used up as a body in Cost (5.6.0): key (shared name or the
   * line's id) → { by: crafter actor uuids, at: world time, name?: the recipe's name for a line's id (5.8.0) }
   */
  usedOf,
  /**
   * takes the marks of a token away (key: only that one), so it can pay again; a Gamemaster or the token's owner. Then
   * the hook "beavers-crafting.resetUsed" (token document, key) runs on this client (5.8.0).
   */
  resetUsed,
  /**
   * another module brings a shared inventory (5.7.0, types: SharedInventoryDefinition), e.g. Beaver's Party Stash; call it
   * in Hooks.once("beavers-crafting.ready", api => api.registerInventory({...})). It is offered in the setting "Shared
   * inventory" ("Automatic" takes it).
   */
  registerInventory,
  /** the shared inventory the actor (document or uuid) crafts with, as the settings say; undefined: none (5.7.0) */
  sharedInventoryOf(actor: any) {
    const doc = typeof actor === "string" ? (globalThis as any).fromUuidSync?.(actor) : actor;
    return sharedActorOf(doc);
  },
};


/**
 * game["beavers-crafting"].v5, published in 5.0: the same functions, warns from 5.2.0, removed in 6.0.
 * Its parts of the crafting window are removed in 6.0.
 */
export const v5 = {
  craft: api.craft,
  rollCheck: api.rollCheck,
  recipeOf: api.recipeOf,
  craftingOf: api.craftingOf,
  craftingsOf: api.craftingsOf,
  legacyReport: api.legacyReport,
  plan: deprecated(`${NS}.v5.plan`, "6.0", `Use ${NS}.craft. ${WINDOW}`, plan),
  evaluate: deprecated(`${NS}.v5.evaluate`, "6.0", `Use ${NS}.craft. ${WINDOW}`, evaluate),
  previewOf: deprecated(`${NS}.v5.previewOf`, "6.0", REMOVED, previewOf),
  statusOf: deprecated(`${NS}.v5.statusOf`, "6.0", REMOVED, statusOf),
  craftRecipe: deprecated(`${NS}.v5.craftRecipe`, "6.0", `Use ${NS}.craft with the recipe item. ${WINDOW}`, craftRecipe),
  craftChosen: deprecated(`${NS}.v5.craftChosen`, "6.0", `Use ${NS}.craft with the recipe item. ${WINDOW}`, craftChosen),
};

// reachable in v5 since 5.0 without being announced: they keep working, warn on the first read, removed in 6.0
const INTERNAL = "It is removed without a replacement: it is a part of crafting itself, not of the API (see macros.md).";
for (const [key, value] of Object.entries({ Machine, foundryPorts, recipeFromLegacy, craftingFromLegacy, recipeOfData })) {
  deprecatedProperty(v5, key, `${NS}.v5.${key}`, "6.0", INTERNAL, value);
}
