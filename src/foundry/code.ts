/**
 * The Code port: runs the recipe's code at the moments of the core (chosen, start, check, finish).
 *
 * One form: an object with a function per moment; the code sees `ctx` (the 5.0 API) and `actor`.
 * Old recipes (4.x) keep working (FEATURES #38, compatibility view): their code also sees `result` and
 * `recipeData` as the old shapes, the old moment names requiredChosen / inputChosen / resultChosen are called for
 * chosen, and a plain function body runs at start. The views come from legacyViews (compat/), changes made through
 * them are carried back when the code is done.
 */
import type { Ctx } from "../core/ctx.js";
import type { Code, CodeMoment } from "../core/ports.js";
import type { Section } from "../core/model.js";
import { assertTrustedCode, compileFunction, compileObject } from "../helpers/UserCode.js";
import { isHandlerMacro } from "../helpers/RecipeMacro.js";

/** the old shapes for old code; set by the compatibility view (compat/legacyViews.ts) */
export interface LegacyViews {
  /** result and recipeData for the code, and done() to carry their changes back into ctx */
  open(ctx: Ctx): { result: any; recipeData: any; done(): void };
}

let legacyViews: LegacyViews | undefined;
export function setLegacyViews(views: LegacyViews) {
  legacyViews = views;
}

const PARAMS = ["ctx", "actor", "result", "recipeData"];
const OLD_CHOSEN: Record<Section, string> = { requires: "requiredChosen", costs: "inputChosen", results: "resultChosen" };

/** the documents the code works with: the Foundry layer turns uuids into documents */
function actorDoc(ctx: Ctx) {
  return (globalThis as any).fromUuidSync?.(ctx.crafter);
}

async function runRecipeCode(moment: CodeMoment, ctx: Ctx, args: any[]) {
  const code = ctx.recipe.code;
  if (!code) return;
  assertTrustedCode("recipe", ctx.recipeUuid, code, ctx.recipe.name);
  const views = legacyViews?.open(ctx);
  try {
    const values = [ctx, actorDoc(ctx), views?.result, views?.recipeData];
    if (!isHandlerMacro(code)) {
      // old form: a function body, run when the crafting starts
      if (moment === "start") await compileFunction(PARAMS, code)(...values);
      return;
    }
    const handlers = await compileObject(PARAMS, code)(...values);
    if (!handlers || typeof handlers !== "object") return;
    if (moment === "chosen") {
      const [ing, section, preview] = args;
      if (typeof handlers.chosen === "function") await handlers.chosen(ing, section, preview);
      const old = handlers[OLD_CHOSEN[section as Section]];
      // the old handlers got the component of the ingredient
      if (typeof old === "function") await old(views ? viewOfIngredient(ing) : ing, preview);
      return;
    }
    if (typeof handlers[moment] === "function") await handlers[moment](...args);
  } finally {
    views?.done();
  }
}

/** an ingredient as the old component: quantity and name live on the ingredient, changes go back to it */
function viewOfIngredient(ing: any) {
  const component = ing.data?.component ?? {};
  return new Proxy(component, {
    get(target, key) {
      if (key === "quantity") return ing.qty;
      if (key === "name") return ing.name;
      if (key === "uuid") return target.uuid ?? ing.ref;
      return target[key as any];
    },
    set(target, key, value) {
      if (key === "quantity") ing.qty = Number(value);
      else target[key as any] = value;
      return true;
    },
  });
}

export const recipeCode: Code = {
  async run(moment, ctx, ...args) {
    await runRecipeCode(moment, ctx, args);
  },
  async runMacro(ref, ctx, qty) {
    const macro: any = await fromUuid(ref);
    if (typeof macro?.execute !== "function") return;
    const views = legacyViews?.open(ctx);
    try {
      for (let i = 0; i < Math.max(1, qty); i++) {
        await macro.execute({ actor: actorDoc(ctx), ctx, recipeData: views?.recipeData ?? ctx.recipe, result: views?.result });
      }
    } finally {
      views?.done();
    }
  },
};
