/**
 * plan(recipe, crafter, choices) → Plan (design 4): makes the choices ("one of", AnyOf), resolves tables, runs the
 * code moment "chosen" per ingredient on a copy. Nothing on an actor changes.
 * Preview (crafting window): open choices stay open, nothing is rolled or asked.
 */
import { copy, type Ingredient, type Recipe, type Section, type Slot } from "./model.js";
import { getKind, hasKind, type ResolveContext } from "./kinds.js";
import { contextForPlan, settle, type PlanState } from "./ctx.js";
import type { Ports } from "./ports.js";

export interface OpenSlot {
  section: Section;
  slot: Slot;
  /** the option chosen already, an AnyOf whose candidate is not chosen yet */
  option?: Ingredient;
}

export interface Plan extends PlanState {
  /** choiceKey(section, slot) (+ "/" for an AnyOf's candidate) → index of the chosen option */
  choices: Record<string, number>;
  /** preview: choices still to make */
  open: OpenSlot[];
  /** what makes it impossible (an AnyOf without a match) */
  problems: string[];
  /** a choice was closed without choosing */
  cancelled: boolean;
  /** the code "chosen" failed */
  error?: unknown;
  /** the recipe item it comes from */
  recipeUuid?: string;
}

export interface PlanOptions {
  choices?: Record<string, number>;
  preview?: boolean;
  target?: string;
  recipeUuid?: string;
  /** false: the code "chosen" is not run (the recipe list checks many recipes, as 4.x did without code) */
  runCode?: boolean;
  /**
   * the check picked per step in the crafting window (step index → option index): only that option stays, after the
   * code "chosen" set the checks (an Imbue's "Jeweler's Tools or Arcana"), so no dialog asks again while it rolls
   */
  checkPicks?: Record<number, number>;
}

/** keeps only the picked option of each check step that has several (an index out of range keeps all) */
function applyCheckPicks(p: Plan, picks: Record<number, number> | undefined) {
  if (!picks || !p.recipe.checks) return;
  p.recipe.checks.steps.forEach((step, s) => {
    const picked = picks[s];
    if (step.options.length > 1 && picked !== undefined && step.options[picked]) step.options = [step.options[picked]];
  });
}

const SECTIONS: Section[] = ["requires", "costs", "results"];

export async function plan(recipe: Recipe, crafter: string, ports: Ports, options: PlanOptions = {}): Promise<Plan> {
  const preview = !!options.preview;
  const p: Plan = {
    crafter,
    recipe: copy(recipe),
    preview,
    target: options.target,
    requires: [],
    costs: [],
    results: [],
    data: {},
    notes: [],
    choices: { ...(options.choices ?? {}) },
    open: [],
    problems: [],
    cancelled: false,
    recipeUuid: options.recipeUuid,
  };
  // the shared inventory (5.7.0); a recipe may send its results there
  p.shared = ports.shared?.of(crafter);
  if (p.shared === crafter) p.shared = undefined;
  if (p.recipe.resultsTo === "shared" && p.shared) p.resultsTo = p.shared;

  for (const section of SECTIONS) {
    for (const slot of p.recipe[section]) {
      if (slot.options.length === 0) continue;
      // old recipes use the same group ids in each section: a choice is per section and slot
      const key = choiceKey(section, slot.id);
      let index: number | undefined = p.choices[key];
      if (index !== undefined && !slot.options[index]) index = undefined;
      if (index === undefined && slot.options.length === 1) index = 0;
      if (index === undefined && !preview) {
        index = await ports.choose.pick(slot.options.map((o) => ({ name: o.name, img: o.img })));
        if (index === undefined) {
          p.cancelled = true;
          return p;
        }
      }
      if (index === undefined || !slot.options[index]) {
        p.open.push({ section, slot });
        continue;
      }
      p.choices[key] = index;
      const chosen = copy(slot.options[index]);
      chosen.data = { ...chosen.data, slot: slot.id };
      const resolved = await resolve(p, section, slot, chosen, ports);
      if (resolved === "cancelled") {
        p.cancelled = true;
        return p;
      }
      p[section].push(...resolved);
    }
  }

  if (options.runCode === false) return unknownKinds(p, ports);
  // code "chosen": once per requirement, cost and result (requirements first: they can decide the cost)
  const ctx = contextForPlan(p);
  try {
    for (const section of SECTIONS) {
      for (const ing of [...p[section]]) {
        await ports.code.run("chosen", ctx, ing, section, preview);
        await settle(ctx);
      }
    }
  } catch (e) {
    p.error = e;
  }
  applyCheckPicks(p, options.checkPicks);
  return unknownKinds(p, ports);
}

/**
 * the costs the crafter pays, split with the shared inventory (5.7.0): each kind that can share splits its own lines
 * (items by count, money by worth). Costs of another actor (the target's) are never shared.
 */
export async function shareCosts(p: Plan, ports: Ports): Promise<void> {
  if (!ports.shared) return;
  const groups = new Map<string, Ingredient[]>();
  const out: Ingredient[] = [];
  for (const ing of p.costs) {
    const kind = hasKind(ing.kind) ? getKind(ing.kind) : undefined;
    const crafters = (ing.data?.actor ?? p.crafter) === p.crafter && ing.data?.of !== "target" && !ing.data?.shared;
    if (!kind?.share || !crafters) {
      out.push(ing);
      continue;
    }
    groups.set(ing.kind, [...(groups.get(ing.kind) ?? []), ing]);
  }
  for (const [id, ings] of groups) out.push(...(await getKind(id).share!(ings, p.crafter, ports)));
  p.costs.splice(0, p.costs.length, ...out);
}

/**
 * an ingredient of a kind nobody registered (the module that brings it is not active) makes the crafting impossible:
 * otherwise its costs would be taken and its result never given
 */
function unknownKinds(p: Plan, ports: Ports): Plan {
  const unknown = new Set<string>();
  for (const section of SECTIONS) {
    for (const ing of p[section]) if (!hasKind(ing.kind)) unknown.add(ing.kind);
  }
  for (const kind of unknown) {
    p.problems.push(ports.text ? ports.text("beaversCrafting.v5.unknownKind", { kind }) : `unknown ingredient kind ${kind}`);
  }
  return p;
}

/**
 * what code added to the plan that is still to resolve (a roll table, an AnyOf): resolved before the start, as the
 * ingredients of the recipe were. A kind that resolves is never left after resolving (a table becomes items).
 */
export async function resolveAdded(p: Plan, ports: Ports): Promise<void> {
  for (const section of SECTIONS) {
    const out: Ingredient[] = [];
    let n = 0;
    for (const ing of p[section]) {
      const kind = hasKind(ing.kind) ? getKind(ing.kind) : undefined;
      if (!kind?.resolve) {
        out.push(ing);
        continue;
      }
      const slot: Slot = { id: String(ing.data?.slot ?? `code${++n}`), options: [ing] };
      const resolved = await resolve(p, section, slot, ing, ports);
      if (resolved === "cancelled") {
        p.cancelled = true;
        return;
      }
      out.push(...resolved);
    }
    p[section].splice(0, p[section].length, ...out);
  }
}

/**
 * whose things an ingredient looks at: data.of = "target" (e.g. an item of the target, FEATURES 12), data.actor, or the
 * crafter. An AnyOf of actors matches next to the crafter; of items in the crafter's inventory (results: in the world).
 */
function actorOf(p: Plan, ing: Ingredient): string | undefined {
  return ing.data?.of === "target" ? p.target : ing.data?.actor ?? p.crafter;
}

/**
 * the candidates of an open choice (Plan.open[].option), in the order the plan sees them: the index is the choice
 * (Plan.choices[choiceKey(section, slot) + "/"]). Any kind that resolves to candidates, not only AnyOf (5.3.0).
 */
export async function candidatesOf(p: Plan, section: Section, ing: Ingredient, ports: Ports, slotId?: string): Promise<{ candidates: Ingredient[]; actor?: string }> {
  const kind = hasKind(ing.kind) ? getKind(ing.kind) : undefined;
  const actor = actorOf(p, ing);
  if (!kind?.resolve || !actor) return { candidates: [], actor };
  const result = await kind.resolve(ing, actor, ports, true, section, contextBefore(p, section, slotId ?? String(ing.data?.slot ?? "")));
  if ("candidates" in result) return { candidates: result.candidates, actor };
  if ("ingredients" in result) return { candidates: result.ingredients, actor };
  return { candidates: [], actor };
}

/** what the plan resolved before a slot: the sections before it, and of its own section the slots before it */
function contextBefore(p: Plan, section: Section, slotId: string): ResolveContext {
  const at = SECTIONS.indexOf(section);
  const slots = p.recipe[section].map((s) => s.id);
  const before = slots.indexOf(slotId);
  const of = (s: Section) => {
    const i = SECTIONS.indexOf(s);
    if (i < at) return copy(p[s]);
    if (i > at) return [];
    // its own section: what earlier slots gave (code adds have no slot of the recipe: not before)
    return copy(p[s].filter((ing) => {
      const n = slots.indexOf(String(ing.data?.slot ?? ""));
      return n >= 0 && (before < 0 || n < before);
    }));
  };
  return { requires: of("requires"), costs: of("costs"), results: of("results") };
}

async function resolve(p: Plan, section: Section, slot: Slot, ing: Ingredient, ports: Ports): Promise<Ingredient[] | "cancelled"> {
  const kind = hasKind(ing.kind) ? getKind(ing.kind) : undefined;
  if (!kind?.resolve) return [ing];
  const actor = actorOf(p, ing);
  if (!actor) {
    p.problems.push(ports.text ? ports.text("beaversCrafting.v5.noTarget", { name: ing.name }) : `no target for ${ing.name}`);
    return [];
  }
  const result = await kind.resolve(ing, actor, ports, p.preview, section, contextBefore(p, section, slot.id));
  if ("problem" in result) {
    if (p.preview) {
      p.open.push({ section, slot, option: ing });
      return [];
    }
    p.problems.push(result.problem);
    return [];
  }
  if ("ingredients" in result) {
    result.ingredients.forEach((r) => setTarget(p, section, r));
    return result.ingredients.map((r) => ({ ...r, data: { ...r.data, slot: slot.id } }));
  }
  const key = `${choiceKey(section, slot.id)}/`;
  let index: number | undefined = p.choices[key];
  if (index !== undefined && !result.candidates[index]) index = undefined;
  if (index === undefined && !p.preview) {
    index = await ports.choose.pick(result.candidates.map((c) => ({ name: c.name, img: c.img })));
    if (index === undefined) return "cancelled";
  }
  if (index === undefined || !result.candidates[index]) {
    p.open.push({ section, slot, option: ing });
    return [];
  }
  p.choices[key] = index;
  const chosen = result.candidates[index];
  setTarget(p, section, chosen);
  return [{ ...chosen, data: { ...chosen.data, slot: slot.id } }];
}

/** the key of a choice in Plan.choices / Crafting.choices: section and slot (+ "/" for the candidate of an AnyOf) */
export function choiceKey(section: Section, slotId: string): string {
  return `${section}:${slotId}`;
}

/**
 * the first actor matched in the requirements is the target (FEATURES 9), unless one is set; else the first body in
 * Cost (5.6.0). A dropped actor of Required is no match: it resolves to itself.
 */
function setTarget(p: Plan, section: Section, ing: Ingredient) {
  if (ing.kind !== "actor" || p.target !== undefined) return;
  if ((section === "requires" && ing.data?.anyOf) || (section === "costs" && ing.data?.once)) p.target = ing.ref;
}
