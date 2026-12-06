/**
 * The API for code (design 5): recipe code, crafting hooks and Foundry hooks get the same ctx.
 * Before the start it works on the plan (what will be taken and given), after the start on the ledger.
 */
import { newId, type CheckPlan, type Crafting, type Entry, type Ingredient, type Recipe } from "./model.js";
import type { Ports } from "./ports.js";

/** what to find an ingredient by: the object, its name or a test */
export type Match = Ingredient | Entry | string | ((ing: Ingredient) => boolean);

export interface IngredientList {
  /** the ingredients (before the start) / the open and done entries (after); change qty in place before the start */
  list(): Ingredient[];
  find(match: Match): Ingredient | undefined;
  add(ing: Partial<Ingredient> & { name: string }): Ingredient;
  /** removes what is not done yet; false when nothing was removed */
  remove(match: Match): boolean;
  /** money in this list: adds an ingredient of kind money */
  money(currency: string, qty: number): Ingredient;
}

export interface CostList extends IngredientList {
  /** used up even when the crafting fails */
  keepOnFail(match: Match): void;
}

export interface ResultList extends IngredientList {
  /** given even when the crafting fails */
  giveOnFail(match: Match): void;
}

/** a failure code asks for: the crafting fails with this reason, no error is logged */
export class CraftingFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CraftingFailure";
  }
}

export interface Ctx {
  /** uuid of the crafting actor (the Foundry layer adds the documents: actor, target) */
  readonly crafter: string;
  /** the recipe item the code comes from (trust check) */
  readonly recipeUuid?: string;
  readonly recipe: Recipe;
  /** the crafting window shows what would happen: nothing is rolled, asked or changed */
  readonly preview: boolean;
  /** undefined before the start */
  readonly crafting?: Crafting;
  readonly status?: Crafting["status"];
  target?: string;
  /** the checks; change them before the start */
  checks?: CheckPlan;
  readonly requires: IngredientList;
  readonly costs: CostList;
  readonly results: ResultList;
  /** stored with the crafting */
  readonly data: Record<string, any>;
  /** the crafting fails with this reason */
  fail(reason: string): never;
  /** a line for the chat card */
  note(text: string): void;
  /**
   * the crafting waits for this before it goes on: for listeners of Foundry hooks, which Foundry does not wait for
   * (call it in the listener, not after an await)
   */
  waitFor(promise: unknown): void;
}

const waiting = new WeakMap<object, Promise<unknown>[]>();
function waitFor(ctx: object, promise: unknown) {
  const list = waiting.get(ctx) ?? [];
  list.push(Promise.resolve(promise));
  waiting.set(ctx, list);
}

/**
 * waits for what was passed to ctx.waitFor (also what is added while waiting); the first failure is thrown after all
 * have settled (ctx.fail in a listener fails the crafting)
 */
export async function settle(ctx: Ctx): Promise<void> {
  let failure: unknown;
  for (let list = waiting.get(ctx); list?.length; list = waiting.get(ctx)) {
    waiting.set(ctx, []);
    for (const outcome of await Promise.allSettled(list)) {
      if (outcome.status === "rejected" && failure === undefined) failure = outcome.reason;
    }
  }
  if (failure !== undefined) throw failure;
}

/** what a plan holds that ctx works on before the start */
export interface PlanState {
  recipeUuid?: string;
  crafter: string;
  recipe: Recipe;
  preview: boolean;
  target?: string;
  requires: Ingredient[];
  costs: Ingredient[];
  results: Ingredient[];
  data: Record<string, any>;
  notes: string[];
}

const matcher = (match: Match) => (ing: Ingredient) =>
  typeof match === "function" ? match(ing) : typeof match === "string" ? ing.name === match : ing === match || (ing as any).id !== undefined && (ing as any).id === (match as any).id;

const ingredient = (ing: Partial<Ingredient> & { name: string }, crafter: string): Ingredient => ({
  kind: "item",
  ref: "",
  qty: 1,
  img: "",
  ...ing,
});

function arrayList(items: Ingredient[], crafter: string, mark?: (ing: Ingredient) => void) {
  return {
    list: () => items,
    find: (match: Match) => items.find(matcher(match)),
    add(ing: Partial<Ingredient> & { name: string }) {
      const added = ingredient(ing, crafter);
      added.data = { ...added.data, fromCode: true };
      mark?.(added);
      items.push(added);
      return added;
    },
    remove(match: Match) {
      const index = items.findIndex(matcher(match));
      if (index < 0) return false;
      items.splice(index, 1);
      return true;
    },
    money(currency: string, qty: number) {
      return this.add({ kind: "money", ref: currency, qty, name: currency });
    },
  };
}

/** ctx before the start: on the plan */
export function contextForPlan(plan: PlanState): Ctx {
  const fail = (reason: string): never => {
    throw new CraftingFailure(reason);
  };
  const costs = arrayList(plan.costs, plan.crafter);
  const results = arrayList(plan.results, plan.crafter);
  return {
    crafter: plan.crafter,
    recipeUuid: plan.recipeUuid,
    recipe: plan.recipe,
    preview: plan.preview,
    get target() {
      return plan.target;
    },
    set target(uuid) {
      plan.target = uuid;
    },
    get checks() {
      return plan.recipe.checks;
    },
    set checks(checks) {
      plan.recipe.checks = checks;
    },
    requires: arrayList(plan.requires, plan.crafter),
    costs: {
      ...costs,
      keepOnFail(match: Match) {
        const ing = costs.find(match);
        if (ing) ing.keepOnFail = true;
      },
    },
    results: {
      ...results,
      giveOnFail(match: Match) {
        const ing = results.find(match);
        if (ing) ing.giveOnFail = true;
      },
    },
    data: plan.data,
    fail,
    note: (text: string) => void plan.notes.push(text),
    waitFor(promise: unknown) {
      waitFor(this, promise);
    },
  };
}

/** ctx after the start: on the ledger; added costs are taken when the crafting finishes */
export function contextFor(crafting: Crafting, ports?: Ports): Ctx {
  const entries = (op: "take" | "give") => crafting.ledger.filter((e) => e.op === op && e.state !== "reverted");
  const entryList = (op: "take" | "give") => ({
    list: () => entries(op) as unknown as Ingredient[],
    find: (match: Match) => entries(op).find(matcher(match) as any) as unknown as Ingredient | undefined,
    add(ing: Partial<Ingredient> & { name: string }) {
      const added = ingredient(ing, crafting.crafter);
      const entry: Entry = {
        id: newId(),
        kind: added.kind,
        ref: added.ref,
        qty: added.qty,
        name: added.name,
        img: added.img,
        data: added.data,
        actor: added.data?.actor ?? crafting.crafter,
        op,
        when: op === "take" ? "finish" : added.giveOnFail ? "finish" : "success",
        refundOnFail: false,
        state: "open",
        from: { code: true },
      };
      crafting.ledger.push(entry);
      return entry as unknown as Ingredient;
    },
    remove(match: Match) {
      const entry = entries(op).find((e) => e.state === "open" && (matcher(match) as any)(e));
      if (!entry) return false;
      crafting.ledger.splice(crafting.ledger.indexOf(entry), 1);
      return true;
    },
    money(currency: string, qty: number) {
      return this.add({ kind: "money", ref: currency, qty, name: currency });
    },
  });
  const costs = entryList("take");
  const results = entryList("give");
  return {
    crafter: crafting.crafter,
    recipeUuid: crafting.recipeUuid,
    recipe: crafting.recipe,
    preview: false,
    crafting,
    get status() {
      return crafting.status;
    },
    get target() {
      return crafting.target;
    },
    set target(uuid) {
      crafting.target = uuid;
    },
    get checks() {
      return crafting.recipe.checks;
    },
    set checks(checks) {
      crafting.recipe.checks = checks;
    },
    requires: arrayList(crafting.requires, crafting.crafter),
    costs: {
      ...costs,
      keepOnFail(match: Match) {
        const entry = costs.find(match) as unknown as Entry | undefined;
        if (entry) entry.refundOnFail = false;
      },
    },
    results: {
      ...results,
      giveOnFail(match: Match) {
        const entry = results.find(match) as unknown as Entry | undefined;
        if (entry && entry.state === "open") entry.when = "finish";
      },
    },
    data: crafting.data,
    fail(reason: string): never {
      throw new CraftingFailure(reason);
    },
    note(text: string) {
      (crafting.notes ??= []).push(text);
    },
    waitFor(promise: unknown) {
      waitFor(this, promise);
    },
  };
}
