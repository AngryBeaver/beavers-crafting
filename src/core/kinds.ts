/**
 * The registry of ingredient kinds (design 3). The engine never asks "is this money?": each kind evaluates,
 * resolves, applies and reverts itself. Other kinds register the same way (value #28, place #19, hours #23).
 */
import type { Crafting, Entry, Ingredient, Section } from "./model.js";
import type { Ports } from "./ports.js";
import { contextFor } from "./ctx.js";

export interface EvalLine {
  ing: Ingredient;
  /** met / payable; "soft": not met but the crafting may start (#22) */
  ok: boolean | "soft";
  /** how many there are (items) */
  have?: number;
  reason?: string;
}

export type Resolved =
  /** concrete ingredients (a table rolled, an AnyOf with one candidate) */
  | { ingredients: Ingredient[] }
  /** a choice among these, each concrete */
  | { candidates: Ingredient[] }
  /** can not be resolved */
  | { problem: string };

/**
 * what was resolved before an ingredient (5.3.0, FEATURES #45): the requirements, costs and results the plan has
 * already resolved when it comes to this one (sections in order requires, costs, results; slots in recipe order).
 * A kind can offer candidates that depend on an earlier pick (the essences that fit the socket picked above).
 */
export interface ResolveContext {
  requires: Ingredient[];
  costs: Ingredient[];
  results: Ingredient[];
}

/** what the crafting window tells a kind that draws the candidates of a choice (FEATURES #45) */
export interface ViewContext {
  section: Section;
  /** uuid of the actor whose things are chosen (the crafter, or the target) */
  actor: string;
  /**
   * the index of the candidate chosen: set when the window draws a line already chosen (the view may draw it with the
   * other candidates to switch to), undefined while the choice is open
   */
  chosen?: number;
}

export interface Kind {
  id: string;
  /** the ingredient is concrete only after resolving (AnyOf, table); preview: no dice, no dialogs */
  resolve?(ing: Ingredient, actor: string, ports: Ports, preview: boolean, section?: Section, context?: ResolveContext): Promise<Resolved>;
  /** all ingredients of this kind for one actor and section, summed per ref; one line per ingredient */
  evaluate?(ings: Ingredient[], actor: string, ports: Ports, crafting?: Crafting): Promise<EvalLine[]>;
  /** carries out the entries (same actor, same op); returns one undo per entry */
  apply?(entries: Entry[], ports: Ports, crafting: Crafting): Promise<any[]>;
  /** reverts done entries (same actor, same op) */
  revert?(entries: Entry[], ports: Ports, crafting: Crafting): Promise<void>;
  /**
   * the crafting window (5.3.0, FEATURES #45): HTML for the candidates of an open choice of this kind, instead of the
   * plain list; a click on an element with data-candidate="n" chooses candidate n
   */
  view?(candidates: Ingredient[], context: ViewContext): string | Promise<string>;
}

const registry = new Map<string, Kind>();
/** the kinds of crafting itself: other modules can not replace them */
const builtin = new Set<string>();
let registeringBuiltins = true;

export function registerKind(kind: Kind) {
  if (registeringBuiltins) builtin.add(kind.id);
  else if (builtin.has(kind.id)) throw new Error(`Beavers Crafting | the ingredient kind "${kind.id}" is built in and can not be replaced`);
  registry.set(kind.id, kind);
}

/**
 * The public form of a kind (game["beavers-crafting"].registerKind, FEATURES #41): the same functions without the
 * ports of the core. They run on the client of the crafter (a player for their own crafting).
 */
export interface PublicKind {
  id: string;
  resolve?(ing: Ingredient, actor: string, preview: boolean, section?: Section, context?: ResolveContext): Promise<Resolved>;
  evaluate?(ings: Ingredient[], actor: string, crafting?: Crafting): Promise<{ ok: boolean | "soft"; have?: number; reason?: string }[]>;
  apply?(entries: Entry[], crafting: Crafting): Promise<any[]>;
  revert?(entries: Entry[], crafting: Crafting): Promise<void>;
  view?(candidates: Ingredient[], context: ViewContext): string | Promise<string>;
}

/** a kind of another module: checked and adapted to the core's Kind */
export function registerPublicKind(kind: PublicKind) {
  if (!kind || typeof kind.id !== "string" || !/^[\w.-]+$/.test(kind.id)) {
    throw new Error("Beavers Crafting | registerKind: the kind needs an id (letters, digits, - _ .)");
  }
  const { id, resolve, evaluate, apply, revert, view } = kind;
  registerKind({
    id,
    resolve: resolve && ((ing, actor, ports, preview, section, context) => resolve.call(kind, ing, actor, preview, section, context)),
    evaluate: evaluate && (async (ings, actor, ports, crafting) => {
      const lines = await evaluate.call(kind, ings, actor, crafting);
      return ings.map((ing, i) => ({ ing, ok: lines?.[i]?.ok ?? false, have: lines?.[i]?.have, reason: lines?.[i]?.reason }));
    }),
    apply: apply && (async (entries, ports, crafting) => {
      const undos = await apply.call(kind, entries, crafting);
      return entries.map((e, i) => undos?.[i]);
    }),
    revert: revert && ((entries, ports, crafting) => revert.call(kind, entries, crafting)),
    view: view && ((candidates, context) => view.call(kind, candidates, context)),
  });
}

export function getKind(id: string): Kind {
  const kind = registry.get(id);
  if (!kind) throw new Error(`Beavers Crafting | unknown ingredient kind "${id}"`);
  return kind;
}

export function hasKind(id: string): boolean {
  return registry.has(id);
}

const text = (ports: Ports, key: string, values?: Record<string, any>) =>
  ports.text ? ports.text(key, values) : `${key}${values ? " " + JSON.stringify(values) : ""}`;

/* ---------- built-in kinds ---------- */

registerKind({
  id: "item",
  async evaluate(ings, actor, ports) {
    return ings.map((ing) => {
      const have = ports.inventory.count(actor, ing);
      return { ing, have, ok: have >= ing.qty };
    });
  },
  async apply(entries, ports) {
    const actor = entries[0].actor;
    return entries[0].op === "take" ? ports.inventory.take(actor, entries) : ports.inventory.give(actor, entries);
  },
  async revert(entries, ports) {
    const actor = entries[0].actor;
    if (entries[0].op === "take") await ports.inventory.untake(actor, entries);
    else await ports.inventory.ungive(actor, entries);
  },
});

/** money of all currencies together: what the actor can pay is decided for the sum (exchange between coins) */
function moneyOf(entries: { ref: string; qty: number }[], sign: number): Record<string, number> {
  const money: Record<string, number> = {};
  for (const e of entries) money[e.ref] = (money[e.ref] ?? 0) + sign * e.qty;
  return money;
}

registerKind({
  id: "money",
  async evaluate(ings, actor, ports) {
    const ok = ports.inventory.canAdd(actor, moneyOf(ings, -1));
    return ings.map((ing) => ({ ing, ok }));
  },
  async apply(entries, ports) {
    await ports.inventory.addMoney(entries[0].actor, moneyOf(entries, entries[0].op === "take" ? -1 : 1));
    return entries.map(() => undefined);
  },
  async revert(entries, ports) {
    await ports.inventory.addMoney(entries[0].actor, moneyOf(entries, entries[0].op === "take" ? 1 : -1));
  },
});

registerKind({
  id: "script",
  async evaluate(ings, actor, ports, crafting) {
    const lines: EvalLine[] = [];
    for (const ing of ings) {
      const { ok, reason } = await ports.scripts.check(ing.ref, actor, ing.qty, crafting);
      lines.push({ ing, ok, reason: ok ? undefined : reason || ing.name });
    }
    return lines;
  },
  async apply(entries, ports, crafting) {
    for (const e of entries) {
      if (e.op === "take") await ports.scripts.pay(e.ref, e.actor, e.qty, crafting);
    }
    return entries.map(() => undefined);
  },
  async revert(entries, ports, crafting) {
    for (const e of [...entries].reverse()) {
      if (e.op === "take") await ports.scripts.refund(e.ref, e.actor, e.qty, crafting);
    }
  },
});

/** an actor next to the crafter: a requirement, nothing is taken */
registerKind({
  id: "actor",
  async evaluate(ings, actor, ports) {
    return ings.map((ing) => {
      const { ok, reason } = ports.nearby.check(ing, actor);
      return { ing, ok, reason: ok ? undefined : reason || ing.name };
    });
  },
});

/** "any gem", "any dead creature": resolved to one of the actor's items / the actors next to it */
registerKind({
  id: "anyOf",
  async resolve(ing, actor, ports, preview, section) {
    const found = await ports.matcher.candidates(ing, actor, section);
    const candidates = found.map((c) => ({ ...c, qty: ing.qty, keepOnFail: ing.keepOnFail, giveOnFail: ing.giveOnFail, data: { ...c.data, anyOf: ing } }));
    if (candidates.length === 0) return { problem: text(ports, "beaversCrafting.anyOf.noMatch", { anyOf: ing.name }) };
    return candidates.length === 1 ? { ingredients: candidates } : { candidates };
  },
  /** not resolved yet (preview): met when one candidate is there in the quantity */
  async evaluate(ings, actor, ports) {
    const lines: EvalLine[] = [];
    for (const ing of ings) {
      const found = await ports.matcher.candidates(ing, actor);
      const isActor = found.some((c) => c.kind === "actor");
      const have = found.reduce((max, c) => Math.max(max, c.qty), 0);
      lines.push({ ing, have: isActor ? undefined : have, ok: isActor ? found.length > 0 : have >= ing.qty });
    }
    return lines;
  },
});

/** a roll table as result: rolled when the crafting starts, never in a preview */
registerKind({
  id: "table",
  async resolve(ing, actor, ports, preview) {
    if (preview) return { ingredients: [ing] };
    const rolled = await ports.tables.roll(ing);
    return { ingredients: rolled.map((r) => ({ ...r, giveOnFail: ing.giveOnFail })) };
  },
});

/** a Macro document as result: run when results are given */
registerKind({
  id: "macro",
  async apply(entries, ports, crafting) {
    for (const e of entries) {
      if (e.op === "give" && ports.code.runMacro) {
        await ports.code.runMacro(e.ref, contextFor(crafting, ports), e.qty);
      }
    }
    return entries.map(() => undefined);
  },
  async revert() {
    // what a macro did can not be undone
  },
});

/** from here on only other modules register (public): the kinds above are built in */
registeringBuiltins = false;
