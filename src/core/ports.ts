/**
 * What the core needs from outside (design 6). In Foundry: src/foundry/*; in the unit tests: test/core/fakes.ts.
 * The core never touches Foundry globals, only these.
 */
import type { CheckDef, Crafting, Entry, Ingredient, Moment, Section } from "./model.js";
import type { Ctx } from "./ctx.js";

/**
 * the inventory of actors. crafting: the crafting it is done for (5.7.0), so a shared inventory can log who took what;
 * undefined outside a crafting.
 */
export interface Inventory {
  /** how many the actor has of it (the content pool: containers included) */
  count(actor: string, ing: Ingredient): number;
  /** takes each entry; returns one undo per entry, in the same order */
  take(actor: string, entries: Entry[], crafting?: Crafting): Promise<any[]>;
  /** gives each entry; returns one undo per entry */
  give(actor: string, entries: Entry[], crafting?: Crafting): Promise<any[]>;
  /** reverts taken / given entries with their undo */
  untake(actor: string, entries: Entry[], crafting?: Crafting): Promise<void>;
  ungive(actor: string, entries: Entry[], crafting?: Crafting): Promise<void>;
  /** money: positive receives, negative pays */
  canAdd(actor: string, money: Record<string, number>): boolean;
  /** op (5.7.0): what it is in the crafting: a cost taken or given back (untake), a result given or taken back (ungive) */
  addMoney(actor: string, money: Record<string, number>, crafting?: Crafting, op?: "take" | "untake" | "give" | "ungive"): Promise<void>;
}

/** stash first, stash last, never from the stash */
export type SharedOrder = "first" | "last" | "never";

/**
 * a shared inventory (5.7.0): a party stash or a party actor. Costs (items, money) may be paid from it; requirements
 * only look at the crafter. Its coins are never exchanged.
 */
export interface Shared {
  /** uuid of the shared inventory of the crafter; undefined: none (or the user may not change it) */
  of(crafter: string): string | undefined;
  /** in which order the crafter and the shared inventory pay a cost */
  order(kind: "item" | "money"): SharedOrder;
  /** the coins an actor has, per currency */
  coins(actor: string): Record<string, number>;
  /** what one coin of each currency is worth in the lowest one */
  rates(): Record<string, number>;
}

/** Script items: check / pay / refund with a quantity */
export interface Scripts {
  check(ref: string, actor: string, qty: number, crafting?: Crafting): Promise<{ ok: boolean; reason?: string }>;
  pay(ref: string, actor: string, qty: number, crafting?: Crafting): Promise<void>;
  refund(ref: string, actor: string, qty: number, crafting?: Crafting): Promise<void>;
}

/** what an AnyOf matches: items of the actor or actors next to it, as concrete ingredients (qty = what is there) */
export interface Matcher {
  /** section "results": world items instead of the actor's inventory */
  candidates(anyOf: Ingredient, actor: string, section?: Section): Promise<Ingredient[]>;
}

/** an actor as requirement: a token of it next to the crafter */
export interface Nearby {
  check(ing: Ingredient, actor: string): { ok: boolean; reason?: string };
  /** a dropped actor as body in Cost (5.6.0): one candidate per token of it in reach, with data.token */
  candidates?(ing: Ingredient, actor: string): Promise<Ingredient[]>;
}

/**
 * bodies in Cost (5.6.0): a token is used up per key (the shared name or the line), for everyone or per crafter.
 * token: the uuid of the token document; crafter: the uuid of the crafting actor.
 */
export interface Bodies {
  /** whether the token can still pay: not used up, and it can be marked (the crafter owns it or a GM is online) */
  check(token: string, key: string, crafter: string, perCrafter: boolean): { ok: boolean; reason?: string };
  /** marks it used; throws when it was used up meanwhile. name: what the Gamemaster reads for a key that is no shared
   * name (the recipe's name, 5.8.0) */
  use(token: string, key: string, crafter: string, perCrafter: boolean, name?: string): Promise<void>;
  /** takes the mark of the crafter back (a refunded cost) */
  unuse(token: string, key: string, crafter: string): Promise<void>;
}

/** a roll table: what one roll gives */
export interface Tables {
  roll(ing: Ingredient): Promise<Ingredient[]>;
}

export interface Checks {
  /** the name to show in a choice */
  label(check: CheckDef): string;
  /** rolls it; undefined: nothing counted */
  roll(crafting: Crafting, check: CheckDef): Promise<{ success: number; fail: number; margin?: number } | undefined>;
}

export type CodeMoment = "chosen" | "start" | "check" | "finish";

export interface Code {
  /** runs the moment of the recipe's code (and listeners of the moment); throws when it fails */
  run(moment: CodeMoment, ctx: Ctx, ...args: any[]): Promise<void>;
  /** a Macro document as a result */
  runMacro?(ref: string, ctx: Ctx, qty: number): Promise<void>;
}

export interface Store {
  save(crafting: Crafting): Promise<void>;
}

export interface ChoiceOption {
  name: string;
  img?: string;
}

export interface Choose {
  /** index of the chosen option; undefined: closed without a choice */
  pick(options: ChoiceOption[], title?: string): Promise<number | undefined>;
}

export interface Clock {
  now(): number;
}

export interface Ports {
  inventory: Inventory;
  scripts: Scripts;
  matcher: Matcher;
  nearby: Nearby;
  /** bodies in Cost (5.6.0); without it a body is never used up */
  bodies?: Bodies;
  /** the shared inventory (5.7.0); without it costs are paid by the crafter alone */
  shared?: Shared;
  tables: Tables;
  checks: Checks;
  code: Code;
  store: Store;
  choose: Choose;
  clock: Clock;
  /**
   * the hooks of other code at the moments 4.x had them (compatibility view): start after the choices (it may
   * still change the recipe), processed when the crafting has ended
   */
  hooks?: {
    start?(ctx: import("./ctx.js").Ctx): Promise<void>;
    processed?(crafting: import("./model.js").Crafting): Promise<void>;
  };
  /** warnings to the user (refusals, problems) */
  warn?(message: string): void;
  /** i18n of the core's messages; key and values, as Foundry's format */
  text?(key: string, values?: Record<string, any>): string;
}

export type { Moment };
