/**
 * A crafting stored by 4.x (actor flag `crafting.<id>`) as a 5.0 crafting (FEATURES #38, step 2): read through the
 * Crafting DataModel's migrateData, so craftings in progress go on with the new engine, finished ones are displayed.
 *
 * 4.x kept what happens in `result._components` (required / consumed / produced, quantities signed, isProcessed,
 * userInteraction "always" = kept on fail, "onSuccess" = given back on fail / given on success), the recipe currency
 * in `result._currencyResult` and the exact deleted items in `restore`. These become ledger entries in their state.
 */
import { copy, type Crafting, type Entry, type Ingredient, type Status } from "./model.js";
import { ingredientFromComponent, recipeFromLegacy } from "./legacy.js";

/** whether a deleted item (4.x restore) is the item of this component; BSA's isSame in Foundry */
export type SameItem = (component: any, deleted: any) => boolean;

export interface LegacyCraftingOptions {
  /** uuid of the actor the crafting is stored on */
  crafter: string;
  /** the key of the flag, used when the crafting has no uuid */
  id?: string;
  isSame?: SameItem;
}

export function isLegacyCrafting(data: any): boolean {
  return !!data && data.version !== 5 && (data.result !== undefined || data.recipe?.input !== undefined);
}

export function craftingFromLegacy(data: any, options: LegacyCraftingOptions): Crafting {
  const recipe = recipeFromLegacy(data?.recipe ?? {}, data?.name, data?.img);
  const result = data?.result ?? {};
  const components = result._components ?? {};
  const consume = !!data?.recipe?.beaversTests?.consume;
  const restore: any[] = copy(data?.restore ?? []);
  const ledger: Entry[] = [];

  const entry = (ing: Ingredient, op: Entry["op"], when: Entry["when"], refundOnFail: boolean, done: boolean): Entry => ({
    id: `${ledger.length + 1}`,
    kind: ing.kind,
    ref: ing.ref,
    qty: ing.qty,
    name: ing.name,
    img: ing.img,
    data: ing.data,
    actor: options.crafter,
    op,
    when,
    refundOnFail,
    state: done ? "done" : "open",
    from: { slot: "legacy" },
  });

  for (const cr of components.consumed?._data ?? []) {
    const ing = ingredientFromComponent(cr.component);
    // 4.x: a cost is the component with its quantity negative
    ing.qty = Math.abs(Number(cr.component?.quantity) || 0);
    if (!ing.qty) continue;
    const e = entry(ing, "take", "start", cr.userInteraction !== "always" && !consume, !!cr.isProcessed);
    if (e.state === "done" && ing.kind === "item") {
      // the exact item 4.x deleted, so a failure gives it back as it was
      const index = restore.findIndex((r) => options.isSame?.(cr.component, r));
      if (index >= 0) e.undo = { restore: restore.splice(index, 1)[0] };
    }
    ledger.push(e);
  }

  const currency = result._currencyResult;
  if (currency?.name && Number(currency.value)) {
    const ing: Ingredient = { kind: "money", ref: currency.name, qty: Math.abs(Number(currency.value)), name: currency.name, img: "", data: { recipeCurrency: true } };
    ledger.push(entry(ing, "take", "start", !consume, !!currency.isConsumed));
  }

  for (const cr of components.produced?._data ?? []) {
    const ing = ingredientFromComponent(cr.component);
    ing.qty = Math.abs(Number(cr.component?.quantity) || 0);
    if (!ing.qty) continue;
    ledger.push(entry(ing, "give", cr.userInteraction === "always" ? "finish" : "success", false, !!cr.isProcessed));
  }

  const requires = (components.required?._data ?? []).map((cr: any) => ingredientFromComponent(cr.component));
  const tests = result._tests;
  const status = statusOf(data, result);
  // the key of the flag (4.x: its uuid with dashes), so saving it replaces the 4.x crafting
  const id = options.id ?? (String(data?.uuid ?? "").replace(/\./g, "-") || "legacy");
  const crafting: Crafting = {
    version: 5,
    id,
    recipe,
    recipeUuid: data?.recipeUuid,
    crafter: options.crafter,
    choices: {},
    status,
    checks: { hits: Number(tests?.hits) || 0, fails: Number(tests?.fails) || 0, log: [] },
    requires,
    ledger,
    data: {},
    startedAt: Number(data?.startAt) || 0,
    lastAt: Number(data?.lastAt ?? data?.startAt) || 0,
  };
  if (status !== "running") crafting.endedAt = Number(data?.endAt) || crafting.lastAt;
  if (status === "failed") {
    crafting.failure = result._hasException
      ? { reason: "code", message: "the recipe macro failed (4.x)" }
      : { reason: "check", message: "" };
  }
  const chat = result._chatAddition;
  if (chat && Object.keys(chat).length) crafting.data.legacyChat = copy(chat);
  return crafting;
}

function statusOf(data: any, result: any): Status {
  const finished = !!data?.isFinished || Number(data?.endAt) > 0;
  if (!finished) return result._hasException ? "failed" : "running";
  if (result._hasException) return "failed";
  const tests = result._tests;
  if (tests && Number(tests.maxFails) > 0 && Number(tests.fails) >= Number(tests.maxFails)) return "failed";
  const missing = [...(result._components?.consumed?._data ?? []), ...(result._components?.required?._data ?? [])]
    .some((cr: any) => (Number(cr.originalQuantity) || 0) + (Number(cr.component?.quantity) || 0) < 0);
  return missing ? "failed" : "succeeded";
}
