/**
 * What the core needs from outside (design 6). In Foundry: src/foundry/*; in the unit tests: test/core/fakes.ts.
 * The core never touches Foundry globals, only these.
 */
import type { CheckDef, Crafting, Entry, Ingredient, Moment, Section } from "./model.js";
import type { Ctx } from "./ctx.js";

export interface Inventory {
  /** how many the actor has of it (the content pool: containers included) */
  count(actor: string, ing: Ingredient): number;
  /** takes each entry; returns one undo per entry, in the same order */
  take(actor: string, entries: Entry[]): Promise<any[]>;
  /** gives each entry; returns one undo per entry */
  give(actor: string, entries: Entry[]): Promise<any[]>;
  /** reverts taken / given entries with their undo */
  untake(actor: string, entries: Entry[]): Promise<void>;
  ungive(actor: string, entries: Entry[]): Promise<void>;
  /** money: positive receives, negative pays */
  canAdd(actor: string, money: Record<string, number>): boolean;
  addMoney(actor: string, money: Record<string, number>): Promise<void>;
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

/**
 * Changes on an actor the user does not own are carried out by the active GM's client (#10).
 * Without a relay, every actor counts as owned (the change is tried here and Foundry refuses what is not allowed).
 */
export interface Relay {
  owns(actor: string): boolean;
  /** a GM is online to carry it out */
  available(): boolean;
  /** applies or reverts the entries (same kind, actor, op) on the GM's client; apply returns the undos */
  run(mode: "apply" | "revert", entries: Entry[], crafting: Crafting): Promise<any[] | void>;
}

export interface Ports {
  relay?: Relay;
  inventory: Inventory;
  scripts: Scripts;
  matcher: Matcher;
  nearby: Nearby;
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
