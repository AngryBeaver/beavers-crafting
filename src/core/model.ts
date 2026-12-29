/**
 * The 5.0 data model (design/v5-core.md). Plain data: no Foundry, no classes, so it can be stored as it is
 * (actor flags, item flags) and tested without Foundry.
 */

export type RecipeKind = "recipe" | "blueprint";
export type Time = "instantly" | "interaction";
export type Section = "requires" | "costs" | "results";

/** one thing a recipe needs, uses or gives; kind is a key of the kind registry (kinds.ts) */
export interface Ingredient {
  kind: string;
  /** uuid, currency id, … what the kind needs to find it */
  ref: string;
  qty: number;
  name: string;
  img: string;
  /** a cost that is used up even when the crafting fails (overrides Recipe.consumeOnFail) */
  keepOnFail?: boolean;
  /** a result that is given even when the crafting fails */
  giveOnFail?: boolean;
  /** what the kind needs besides ref: the distance of an actor, the item data, flags of a result, … */
  data?: Record<string, any>;
}

/**
 * a body in Cost (5.6.0, ingredient data.once): an actor next to the crafter, dropped or an AnyOf of actors. Paying it
 * uses its token up, once. id: given when it is put in Cost, the key of "only this recipe" (it stays the same in every
 * copy of the recipe); shared: recipes with the same name use a body up together; perCrafter: once per crafter.
 */
export interface Once {
  id?: string;
  shared?: string;
  perCrafter?: boolean;
  /** the key it is counted under, set when the body is chosen (onceKey) */
  key?: string;
}

/** the key a body is counted under: the shared name, else the id of the line, else the fallback (e.g. the ref) */
export function onceKey(once: Once | undefined, fallback: string): string {
  return once?.shared?.trim() || once?.id || fallback;
}

/** one line of a section; several options are a choice ("one of") */
export interface Slot {
  id: string;
  options: Ingredient[];
  optional?: boolean;
}

/** a check: its type in Beaver's System Interface and its data (e.g. skill and dc) */
export interface CheckDef {
  type: string;
  data: Record<string, any>;
}

/** a step needs `hits` successes; it is rolled with one of its options */
export interface CheckStep {
  hits: number;
  options: CheckDef[];
}

export interface CheckPlan {
  steps: CheckStep[];
  /** the crafting fails at this many fails */
  fails: number;
  /** a success resets the fails counted so far */
  failsInARow?: boolean;
}

/** how an activation starts the crafting (5.5.0) */
export interface ActivationOptions {
  /** without the crafting window, when nothing is left to choose */
  atOnce?: boolean;
}

export interface Recipe {
  version: 5;
  name: string;
  img: string;
  kind: RecipeKind;
  folder?: string;
  instruction?: string;
  activation: string[];
  /** per activation, how it starts (5.5.0): tokenContext.atOnce starts without the crafting window */
  activationOptions?: Record<string, ActivationOptions>;
  /** ids of modules that must be active: otherwise the recipe is not listed and can not be crafted */
  modules?: string[];
  /** undefined: the world setting */
  time?: Time;
  requires: Slot[];
  costs: Slot[];
  results: Slot[];
  checks?: CheckPlan;
  /** default of the costs: used up when the crafting fails */
  consumeOnFail: boolean;
  /** where the results go (5.7.0): "shared" the shared inventory (when there is one), else the crafter */
  resultsTo?: "shared";
  /** one object with a function per moment: { chosen, start, check, finish } */
  code?: string;
  /** what the stored recipe had that 5.0 does not use, kept for the compatibility view */
  legacy?: Record<string, any>;
}

export type Moment = "start" | "success" | "fail" | "finish";
export type Op = "take" | "give";

/** one thing taken from or given to an actor (design 4) */
export interface Entry {
  id: string;
  kind: string;
  ref: string;
  qty: number;
  name: string;
  img: string;
  data?: Record<string, any>;
  /** uuid of the actor it is taken from / given to */
  actor: string;
  op: Op;
  /** when it is carried out; finish = on success and on fail */
  when: Moment;
  /** only for when = "start": given back when the crafting fails */
  refundOnFail: boolean;
  state: "open" | "done" | "reverted";
  /** what the kind needs to undo it exactly, stored when done */
  undo?: any;
  /** where it comes from: a slot of the recipe or code */
  from: { slot: string } | { code: true };
}

export type Status = "running" | "succeeded" | "failed";
export type FailureReason = "check" | "code" | "apply" | "untrusted";

export interface CheckLog {
  type: string;
  success: number;
  fail: number;
  margin?: number;
}

export interface Crafting {
  version: 5;
  id: string;
  /** the copy it runs with */
  recipe: Recipe;
  /** the recipe item it came from (trust check, name lookups) */
  recipeUuid?: string;
  crafter: string;
  target?: string;
  /** slot id → index of the chosen option */
  choices: Record<string, number>;
  status: Status;
  failure?: { reason: FailureReason; message: string };
  checks: { hits: number; fails: number; log: CheckLog[] };
  /** the requirements as they were resolved (display) */
  requires: Ingredient[];
  ledger: Entry[];
  /** lines for the chat card (ctx.note) */
  notes?: string[];
  /** what code stores with the crafting (ctx.data) */
  data: Record<string, any>;
  /** uuid of the shared inventory (5.7.0): costs may be paid from it (a party stash, a party actor) */
  shared?: string;
  /** uuid of the actor the results go to (5.7.0); undefined: the crafter */
  resultsTo?: string;
  startedAt: number;
  lastAt: number;
  endedAt?: number;
}

let counter = 0;
/** an id that is unique enough for slots and entries; Foundry's randomID where it exists */
export function newId(): string {
  const random = (globalThis as any).foundry?.utils?.randomID;
  if (typeof random === "function") return random();
  counter++;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** a deep copy of plain data */
export function copy<T>(data: T): T {
  return data === undefined ? data : JSON.parse(JSON.stringify(data));
}

export function emptyRecipe(name = "", img = ""): Recipe {
  return { version: 5, name, img, kind: "recipe", activation: [], requires: [], costs: [], results: [], consumeOnFail: false };
}
