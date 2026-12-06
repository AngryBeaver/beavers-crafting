/**
 * The compatibility view (FEATURES #38, step 4; removed in 6.0): code written for 4.x sees the crafting in the old
 * shapes and its changes are carried back into ctx when it is done.
 *
 * - `recipeData`: the recipe as 4.x had it (input / required / output as group → key → component, currency,
 *   beaversTests, macro), built from what ctx holds now: before the start the plan, after it the ledger.
 *   Changes to it (quantities, replaced or new groups, currency, checks, macro) are carried back by `done()`.
 * - `result`: the old Result API: updateComponent, deleteComponent, hasError, payCurrency, updateActorProperty,
 *   addChatComponent. It works on ctx directly.
 *
 * Plain TypeScript, no Foundry: the Foundry layer (foundry/code.ts) adds the trust of a changed macro.
 */
import { copy, type CheckPlan, type Ingredient } from "./model.js";
import type { Ctx, IngredientList } from "./ctx.js";
import { checkPlanFromLegacy, ingredientFromComponent, kindOf } from "./legacy.js";

const NS = "beavers-crafting";

type OldSection = "input" | "required" | "output";
type ComponentType = "required" | "consumed" | "produced";

const TYPE_OF_KIND: Record<string, string> = {
  item: "Item", anyOf: "AnyOf", script: "Script", actor: "Actor", table: "RollTable", macro: "Macro", money: "item",
};

export interface LegacyView {
  recipeData: any;
  result: any;
  /** the old component of an ingredient (the one in recipeData when it is there) */
  component(ing: Ingredient): any;
  /** carries the changes of recipeData back into ctx; returns the macro before and after when the code changed it */
  done(): { macro?: { before: string; after: string } };
}

export interface LegacyViewOptions {
  /** finish(success): what result.hasError() says */
  success?: boolean;
}

/** an ingredient as an old component; quantities positive, as in recipe data */
export function componentOfIngredient(ing: Ingredient): any {
  const old = ing.data?.component;
  // the old component, unless the ingredient was resolved to something else (an AnyOf to the chosen item or actor)
  if (old && kindOf(old) === ing.kind && (ing.kind === "money" ? old.id === ing.ref : (old.uuid ?? old.id) === ing.ref)) {
    return { ...copy(old), quantity: ing.kind === "actor" ? old.quantity : ing.qty, name: ing.name || old.name };
  }
  const component: any = { id: ing.ref, uuid: ing.kind === "money" ? undefined : ing.ref, type: TYPE_OF_KIND[ing.kind] ?? "Item", name: ing.name, img: ing.img, quantity: ing.qty };
  if (ing.kind === "money") component.flags = { [NS]: { subtype: "money" } };
  return component;
}

function isRecipeCurrency(ing: Ingredient) {
  return ing.kind === "money" && !!ing.data?.recipeCurrency;
}

/** the same thing: 4.x compared uuid (or id), name and type */
function same(component: any, ing: Ingredient): boolean {
  const kind = kindOf(component);
  if (kind !== ing.kind) return false;
  if (kind === "money") return component.id === ing.ref;
  const ref = component.uuid ?? component.id;
  return ref ? ref === ing.ref : component.name === ing.name;
}

function legacyTests(checks: CheckPlan | undefined, consume: boolean): any {
  if (!checks) return undefined;
  const ands: any = {};
  checks.steps.forEach((step, i) => {
    const ors: any = {};
    step.options.forEach((o, j) => (ors[j + 1] = { type: o.type, data: copy(o.data) }));
    ands[i + 1] = { hits: step.hits, ors };
  });
  return { ands, fails: checks.fails, failsInARow: !!checks.failsInARow, consume };
}

export function openLegacyView(ctx: Ctx, options: LegacyViewOptions = {}): LegacyView {
  const lists: Record<OldSection, IngredientList> = { input: ctx.costs, required: ctx.requires, output: ctx.results };
  /** the component in recipeData → the ingredient (or entry) it shows */
  const shown = new Map<any, Ingredient>();
  const byIngredient = new Map<Ingredient, any>();

  const groups = (section: OldSection) => {
    const out: any = {};
    let n = 0;
    for (const ing of lists[section].list()) {
      if (section === "input" && isRecipeCurrency(ing)) continue;
      const group = String(ing.data?.slot ?? `g${++n}`);
      const key = String(ing.data?.key ?? (ing as any).id ?? `k${++n}`);
      const component = componentOfIngredient(ing);
      (out[group] ??= {})[key] = component;
      shown.set(component, ing);
      byIngredient.set(ing, component);
    }
    return out;
  };

  const currencyOf = () => {
    const ing = ctx.costs.list().find(isRecipeCurrency);
    return ing ? { name: ing.ref, value: ing.qty } : undefined;
  };

  const recipe = ctx.recipe;
  const recipeData: any = {
    name: recipe.name,
    img: recipe.img,
    kind: recipe.kind,
    folder: recipe.folder,
    instruction: recipe.instruction,
    activation: [...recipe.activation],
    timeToCraft: recipe.time,
    macro: recipe.code ?? "",
    input: groups("input"),
    required: groups("required"),
    output: groups("output"),
    currency: currencyOf(),
    beaversTests: legacyTests(ctx.checks, recipe.consumeOnFail),
    ...(recipe.legacy ? copy(recipe.legacy) : {}),
  };
  const before = {
    sections: Object.fromEntries((["input", "required", "output"] as OldSection[]).map((s) => [s, recipeData[s]])),
    snapshot: JSON.stringify({ input: recipeData.input, required: recipeData.required, output: recipeData.output }),
    currency: JSON.stringify(recipeData.currency ?? null),
    tests: JSON.stringify(recipeData.beaversTests ?? null),
    macro: recipeData.macro,
  };

  /* ---------- result: the old Result API on ctx ---------- */
  const SECTION_OF: Record<ComponentType, OldSection> = { required: "required", consumed: "input", produced: "output" };
  const sign = (type: ComponentType) => (type === "produced" ? 1 : -1);
  const userInteractionOf = (type: ComponentType, ing: Ingredient) =>
    type === "required" ? "never" : type === "produced" ? (ing.giveOnFail ? "always" : "onSuccess")
      : ing.keepOnFail ?? recipe.consumeOnFail ? "always" : "onSuccess";
  const setUserInteraction = (type: ComponentType, ing: Ingredient, value: string) => {
    if (value !== "always") return;
    if (type === "consumed") ctx.costs.keepOnFail((i) => i === ing);
    if (type === "produced") ctx.results.giveOnFail((i) => i === ing);
  };

  const result = {
    hasError: () => options.success === false || ctx.status === "failed",
    updateComponent(type: ComponentType, componentData: any, fn?: (cr: any, quantity: number) => void) {
      const list = lists[SECTION_OF[type]];
      const money = kindOf(componentData) === "money";
      const existing = money ? undefined : list.list().find((i) => same(componentData, i) && !isRecipeCurrency(i));
      const quantity = sign(type) * (Math.abs(Number(componentData?.quantity)) || 1);
      const apply = fn ?? ((cr: any, q: number) => (cr.component.quantity = cr.component.quantity + q));
      if (existing) {
        const cr = {
          component: { ...componentOfIngredient(existing), quantity: sign(type) * existing.qty },
          userInteraction: userInteractionOf(type, existing),
          isProcessed: (existing as any).state === "done",
          originalQuantity: 0,
        };
        apply(cr, quantity);
        const qty = Math.abs(Number(cr.component.quantity) || 0);
        if (qty === 0) list.remove((i) => i === existing);
        else if ((existing as any).state !== "done") existing.qty = qty;
        setUserInteraction(type, existing, cr.userInteraction);
        return;
      }
      const cr = { component: { ...copy(componentData), quantity: 0 }, userInteraction: type === "required" ? "never" : "onSuccess", isProcessed: false, originalQuantity: 0 };
      apply(cr, quantity);
      const qty = Math.abs(Number(cr.component.quantity) || 0);
      if (!qty) return;
      const ing = ingredientFromComponent({ ...cr.component, quantity: qty });
      const added = list.add(ing);
      setUserInteraction(type, added, cr.userInteraction);
    },
    deleteComponent(type: ComponentType, componentData: any) {
      const list = lists[SECTION_OF[type]];
      const target = shown.get(componentData);
      list.remove((i) => (target ? i === target : same(componentData, i)));
    },
    /** the recipe currency */
    payCurrency(currency: { name: string; value: number }) {
      setCurrency(currency);
    },
    updateActorProperty(key: string, value: unknown) {
      (ctx.data.legacyActorUpdate ??= {})[key] = value;
    },
    addChatComponent(chat: any) {
      const name = chat?.component?.name;
      if (name) ctx.note(name);
    },
  };

  function setCurrency(currency: any) {
    ctx.costs.remove((i) => isRecipeCurrency(i) && (i as any).state !== "done");
    if (currency?.name && Number(currency.value)) {
      ctx.costs.add({ kind: "money", ref: currency.name, qty: Math.abs(Number(currency.value)), name: currency.name, img: "", data: { recipeCurrency: true } });
    }
  }

  /* ---------- done: recipeData back into ctx ---------- */
  function done() {
    const out: { macro?: { before: string; after: string } } = {};
    const snapshot = JSON.stringify({ input: recipeData.input, required: recipeData.required, output: recipeData.output });
    const replaced = (["input", "required", "output"] as OldSection[]).some((s) => recipeData[s] !== before.sections[s]);
    if (replaced || snapshot !== before.snapshot) {
      for (const section of ["input", "required", "output"] as OldSection[]) {
        const list = lists[section];
        const seen = new Set<Ingredient>();
        for (const group of Object.values(recipeData[section] ?? {}) as any[]) {
          for (const [key, component] of Object.entries(group ?? {}) as [string, any][]) {
            const ing = shown.get(component);
            if (ing && list.list().includes(ing)) {
              seen.add(ing);
              if (ing.kind !== "actor") {
                const qty = Math.abs(Number(component.quantity) || 0);
                if (qty && qty !== ing.qty && (ing as any).state !== "done") ing.qty = qty;
              }
              continue;
            }
            const added = list.add({ ...ingredientFromComponent(component), data: { component: copy(component), key } });
            seen.add(added);
          }
        }
        for (const ing of [...list.list()]) {
          if (seen.has(ing) || (section === "input" && isRecipeCurrency(ing)) || !byIngredient.has(ing)) continue;
          list.remove((i) => i === ing);
        }
      }
    }
    if (JSON.stringify(recipeData.currency ?? null) !== before.currency) setCurrency(recipeData.currency);
    if (JSON.stringify(recipeData.beaversTests ?? null) !== before.tests) {
      ctx.checks = checkPlanFromLegacy(recipeData.beaversTests);
      recipe.consumeOnFail = !!recipeData.beaversTests?.consume;
    }
    const macro = recipeData.macro ?? "";
    if (macro !== before.macro) {
      recipe.code = macro || undefined;
      out.macro = { before: before.macro, after: macro };
    }
    return out;
  }

  return {
    recipeData,
    result,
    component: (ing) => byIngredient.get(ing) ?? componentOfIngredient(ing),
    done,
  };
}
