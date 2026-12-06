/**
 * evaluate(plan) → Evaluation (design 2): whether the actor has what the plan needs. The one check for the crafting
 * window, the recipe list, the token menu and crafting.
 */
import type { Ingredient, Section } from "./model.js";
import { getKind, hasKind, type EvalLine } from "./kinds.js";
import type { Plan } from "./plan.js";
import type { Ports } from "./ports.js";

export interface EvaluationLine extends EvalLine {
  section: Section;
  /** the line is one option of an open choice */
  slot?: string;
}

export interface Evaluation {
  /** everything is there (open choices: one option of each is there) */
  ok: boolean;
  lines: EvaluationLine[];
  /** names of what is missing, for the message */
  missing: string[];
  problems: string[];
}

/** same kind, ref and actor are one line with the summed quantity (two lines of 1 ore need 2 ore) */
function sum(ings: Ingredient[]): Ingredient[] {
  const out: Ingredient[] = [];
  for (const ing of ings) {
    const same = out.find((o) => o.kind === ing.kind && o.ref === ing.ref && (o.data?.actor ?? "") === (ing.data?.actor ?? ""));
    if (same) same.qty += ing.qty;
    else out.push({ ...ing });
  }
  return out;
}

async function lines(section: Section, ings: Ingredient[], crafter: string, ports: Ports, plan: Plan): Promise<EvaluationLine[]> {
  const out: EvaluationLine[] = [];
  const byKindAndActor = new Map<string, Ingredient[]>();
  for (const ing of sum(ings)) {
    const key = `${ing.kind}\n${ing.data?.actor ?? crafter}`;
    byKindAndActor.set(key, [...(byKindAndActor.get(key) ?? []), ing]);
  }
  for (const [key, group] of byKindAndActor) {
    const [kindId, actor] = key.split("\n");
    const kind = hasKind(kindId) ? getKind(kindId) : undefined;
    if (!kind?.evaluate) continue;
    // before the start there is no crafting yet: the kinds get the plan's recipe (a Script checks against it)
    out.push(...(await kind.evaluate(group, actor, ports, { recipe: plan.recipe, recipeUuid: plan.recipeUuid } as any)).map((l) => ({ ...l, section })));
  }
  return out;
}

export async function evaluate(plan: Plan, ports: Ports): Promise<Evaluation> {
  const result: EvaluationLine[] = [
    ...(await lines("requires", plan.requires, plan.crafter, ports, plan)),
    ...(await lines("costs", plan.costs, plan.crafter, ports, plan)),
  ];
  const missing = result.filter((l) => l.ok === false).map((l) => describe(l));
  // changes on actors the user does not own need a GM online (FEATURES 10)
  const others = [...plan.costs, ...plan.results].flatMap((i) => [i.data?.actor, i.data?.from]).filter((a) => a && a !== plan.crafter);
  if (ports.relay && others.some((a) => !ports.relay!.owns(a)) && !ports.relay.available()) {
    missing.push(ports.text ? ports.text("beaversCrafting.v5.needsGM") : "a Gamemaster must be online");
  }
  // open choices (preview): one option that is there is enough
  for (const open of plan.open) {
    if (open.section === "results") continue;
    const options = open.option ? [open.option] : open.slot.options;
    const optionLines: EvaluationLine[] = [];
    for (const option of options) {
      const [line] = await lines(open.section, [option], plan.crafter, ports, plan);
      if (line) optionLines.push({ ...line, slot: open.slot.id });
    }
    result.push(...optionLines);
    if (optionLines.length && optionLines.every((l) => l.ok === false)) {
      missing.push(optionLines.map((l) => l.ing.name).join(" / "));
    }
  }
  return { ok: missing.length === 0 && plan.problems.length === 0, lines: result, missing, problems: [...plan.problems] };
}

function describe(line: EvaluationLine): string {
  if (line.reason) return line.reason;
  if (line.have !== undefined) return `${line.ing.qty - line.have}× ${line.ing.name}`;
  return line.ing.qty > 1 ? `${line.ing.qty}× ${line.ing.name}` : line.ing.name;
}
