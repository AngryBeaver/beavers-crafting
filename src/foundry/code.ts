/**
 * The Code port: runs the recipe's code at the moments of the core (chosen, start, check, finish).
 *
 * One form: an object with a function per moment; the code sees `ctx` (the 5.0 API) and `actor`.
 * Old recipes (4.x) keep working (FEATURES #38, compatibility view, core/compat.ts): their code also sees `result`
 * and `recipeData` in the old shapes, the old moment names requiredChosen / inputChosen / resultChosen are called for
 * chosen (with the old component), and a plain function body runs at start. Changes made through the views are
 * carried back when the code is done. Removed in 6.0.
 *
 * Trust (design 10): code runs when it is the trusted code of the recipe item. Old code that rewrites the macro of
 * its crafting (beavers-looting): what trusted code wrote is trusted in this session (trustDerivedCode).
 */
import type { Ctx } from "../core/ctx.js";
import type { Code, CodeMoment } from "../core/ports.js";
import type { Crafting, Section } from "../core/model.js";
import { contextFor } from "../core/ctx.js";
import { Settings } from "../Settings.js";
import { sendChatCard } from "./view.js";
import { openLegacyView, recipeToLegacy, type LegacyView } from "../core/compat.js";
import { assertTrustedCode, assertTrustedMacro, compileFunction, compileObject, trustDerivedCode } from "../helpers/UserCode.js";
import { isHandlerMacro } from "../helpers/RecipeMacro.js";

const PARAMS = ["ctx", "actor", "result", "recipeData"];
const OLD_CHOSEN: Record<Section, string> = { requires: "requiredChosen", costs: "inputChosen", results: "resultChosen" };

/** the old shapes for old code; their changes go back into ctx, a macro it rewrote is trusted (4.21.5) */
/** what 4.x code got: BSA components (getEntity, isSame, …) */
export function bsaComponent(data: any): any {
  try {
    return beaversSystemInterface.componentCreate(data);
  } catch {
    return data;
  }
}

/** the recipe in the 4.x shape, for Script handlers (actor, recipe, quantity) */
export function legacyRecipe(recipe: any): any {
  return recipe ? recipeToLegacy(recipe, bsaComponent) : recipe;
}

export function openViews(ctx: Ctx, success?: boolean): LegacyView {
  const view = openLegacyView(ctx, { success, wrap: bsaComponent });
  return {
    ...view,
    done() {
      const out = view.done();
      if (out.macro) trustDerivedCode(ctx.recipeUuid, out.macro.before, out.macro.after);
      return out;
    },
  };
}

/** the documents the code works with: the Foundry layer turns uuids into documents */
export function actorDoc(ctx: Ctx) {
  return (globalThis as any).fromUuidSync?.(ctx.crafter);
}

/** ctx in Foundry: ctx.actor (the crafter) and ctx.targetActor as documents, read when used */
export function withDocs<T extends Ctx>(ctx: T): T & { actor: any; targetActor: any } {
  if (!Object.getOwnPropertyDescriptor(ctx, "actor")) {
    const doc = (uuid?: string) => (uuid ? (globalThis as any).fromUuidSync?.(uuid) : undefined);
    Object.defineProperty(ctx, "actor", { get: () => doc(ctx.crafter), enumerable: false });
    Object.defineProperty(ctx, "targetActor", { get: () => doc(ctx.target), enumerable: false });
    Object.defineProperty(ctx, "sharedActor", { get: () => doc(ctx.shared), enumerable: false });
  }
  return ctx as T & { actor: any; targetActor: any };
}

/**
 * the Foundry hooks of the moments: "beavers-crafting.chosen" (ctx, ingredient, section, preview),
 * "beavers-crafting.check" (ctx, { check, result, progress }), "beavers-crafting.finish" (ctx, success).
 * A listener that needs time passes its promise to ctx.waitFor; the crafting waits for it.
 */
const HOOKED: CodeMoment[] = ["chosen", "check", "finish"];
function callMomentHook(moment: CodeMoment, ctx: Ctx, args: any[]) {
  if (HOOKED.includes(moment)) Hooks.callAll(`${Settings.NAMESPACE}.${moment}`, ctx, ...args);
}

const warned = new Set<string>();
/** once per recipe: it still uses the 4.x API */
function warnLegacy(ctx: Ctx, what: string) {
  const key = `${ctx.recipeUuid ?? ctx.recipe.name}`;
  if (warned.has(key)) return;
  warned.add(key);
  const utils = (globalThis as any).foundry?.utils;
  const text = `Beavers Crafting | the recipe "${ctx.recipe.name}" uses ${what} of 4.x; it works until 6.0, see the 5.0 API (ctx)`;
  if (typeof utils?.logCompatibilityWarning === "function") utils.logCompatibilityWarning(text, { since: "5.0", until: "6.0", once: true });
  else console.warn(text);
}

async function runRecipeCode(moment: CodeMoment, ctx: Ctx, args: any[]) {
  const code = ctx.recipe.code;
  if (!code) return;
  assertTrustedCode("recipe", ctx.recipeUuid, code, ctx.recipe.name);
  const views = openViews(ctx, moment === "finish" ? args[0] : undefined);
  try {
    const values = [ctx, actorDoc(ctx), views.result, views.recipeData];
    if (!isHandlerMacro(code)) {
      // old form: a function body, run when the crafting starts
      if (moment === "start") {
        warnLegacy(ctx, "a macro body");
        await compileFunction(PARAMS, code)(...values);
      }
      return;
    }
    const handlers = await compileObject(PARAMS, code)(...values);
    if (!handlers || typeof handlers !== "object") return;
    if (moment === "chosen") {
      const [ing, section, preview] = args;
      if (typeof handlers.chosen === "function") await handlers.chosen(ing, section, preview);
      const old = handlers[OLD_CHOSEN[section as Section]];
      if (typeof old === "function") {
        warnLegacy(ctx, OLD_CHOSEN[section as Section]);
        // the old handlers got the component, the one recipeData shows
        await old(views.component(ing), preview);
      }
      return;
    }
    if (typeof handlers[moment] === "function") await handlers[moment](...args);
  } finally {
    views.done();
  }
}

export const recipeCode: Code = {
  async run(moment, ctx, ...args) {
    withDocs(ctx);
    await runRecipeCode(moment, ctx, args);
    callMomentHook(moment, ctx, args);
  },
  async runMacro(ref, ctx, qty) {
    const macro: any = await fromUuid(ref);
    if (typeof macro?.execute !== "function") return;
    // a player's Macro never runs on the client of a Gamemaster or another player
    assertTrustedMacro(macro);
    const views = openViews(ctx);
    try {
      for (let i = 0; i < Math.max(1, qty); i++) {
        await macro.execute({ actor: actorDoc(ctx), ctx, recipeData: views.recipeData, result: views.result });
      }
    } finally {
      views.done();
    }
  },
};

/**
 * The Foundry hooks of 4.x at their moments (Ports.hooks): "beavers-crafting.start" (recipe, actor, waitFor) after
 * the choices, with the recipe in the old shape (crafting hook rows, e.g. artificer's halved crafting time);
 * "beavers-crafting.processed" ({ recipe, result, processed }) when the crafting has ended.
 */
export const legacyHooks = {
  async start(ctx: Ctx) {
    const views = openViews(ctx);
    try {
      const waiting: Promise<unknown>[] = [];
      const waitFor = (promise: unknown) => {
        waiting.push(Promise.resolve(promise).catch((e) => console.error("Beavers Crafting | start hook:", e)));
      };
      // 5.0: ctx as the fourth argument (ctx.waitFor works as well)
      Hooks.call(`${Settings.NAMESPACE}.start`, views.recipeData, actorDoc(ctx), waitFor, withDocs(ctx));
      while (waiting.length) await Promise.all(waiting.splice(0));
    } finally {
      views.done();
    }
  },
  async processed(crafting: Crafting) {
    const ctx = withDocs(contextFor(crafting));
    // result.updateActorProperty of old code: applied on success, as 4.x did
    const update = crafting.data?.legacyActorUpdate;
    if (crafting.status === "succeeded" && update && Object.keys(update).length) await actorDoc(ctx)?.update(update);
    const views = openViews(ctx, crafting.status === "succeeded");
    Hooks.call(`${Settings.NAMESPACE}.processed`, { recipe: views.recipeData, result: views.result, processed: undefined, crafting, ctx });
    // the chat card, as 4.x posted it at the end
    await sendChatCard(crafting);
  },
};
