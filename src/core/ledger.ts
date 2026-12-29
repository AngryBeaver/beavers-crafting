/**
 * The ledger (design 4): every thing taken from or given to an actor is one entry. Costs are taken at start, results
 * given on success, costs given back on a failure unless they are kept. Each entry is saved as done right after it is
 * carried out, with what is needed to undo it exactly.
 */
import { newId, type Crafting, type Entry, type Ingredient, type Moment, type Recipe } from "./model.js";
import { getKind } from "./kinds.js";
import type { Ports } from "./ports.js";

function entry(ing: Ingredient, op: "take" | "give", crafter: string, recipe: Recipe): Entry {
  const when: Moment = op === "take" ? "start" : ing.giveOnFail ? "finish" : "success";
  return {
    id: newId(),
    kind: ing.kind,
    ref: ing.ref,
    qty: ing.qty,
    name: ing.name,
    img: ing.img,
    data: ing.data,
    actor: ing.data?.actor ?? crafter,
    op,
    when,
    refundOnFail: op === "take" ? !(ing.keepOnFail ?? recipe.consumeOnFail) : false,
    state: "open",
    from: ing.data?.fromCode ? { code: true } : { slot: ing.data?.slot ?? "" },
  };
}

/** the entries of a plan's costs and results; requirements take nothing; resultsTo: where results go (5.7.0) */
export function buildLedger(costs: Ingredient[], results: Ingredient[], crafter: string, recipe: Recipe, resultsTo?: string): Entry[] {
  const ledger = costs.filter((c) => getKindSafe(c.kind)?.apply).map((c) => entry(c, "take", crafter, recipe));
  for (const r of results.filter((r) => getKindSafe(r.kind)?.apply)) {
    // results go to the crafter, or where the recipe or code sends them (5.7.0)
    const give = entry({ ...r, data: { ...r.data, actor: resultsTo } }, "give", crafter, recipe);
    // a result that comes from another actor (stealing, a party stash: #12, #11): taken from it when it is given
    if (r.data?.from) {
      ledger.push({ ...give, id: newId(), actor: r.data.from, op: "take", refundOnFail: false });
    }
    ledger.push(give);
  }
  return ledger;
}

function getKindSafe(id: string) {
  try {
    return getKind(id);
  } catch (e) {
    return undefined;
  }
}

/** entries in runs of the same kind, actor and op, in ledger order: one call (one actor update) per run */
function batches(entries: Entry[]): Entry[][] {
  const out: Entry[][] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last[0].kind === e.kind && last[0].actor === e.actor && last[0].op === e.op) last.push(e);
    else out.push([e]);
  }
  return out;
}

export class ApplyError extends Error {
  constructor(public cause: unknown, public moment: Moment) {
    super((cause as any)?.message ?? String(cause));
    this.name = "ApplyError";
  }
}

/** carries out the open entries of the moment; on an error throws ApplyError, what was done stays done */
export async function applyMoment(crafting: Crafting, moment: Moment, ports: Ports): Promise<void> {
  const open = crafting.ledger.filter((e) => e.when === moment && e.state === "open");
  for (const batch of batches(open)) {
    try {
      const undos = await getKind(batch[0].kind).apply!(batch, ports, crafting);
      batch.forEach((e, i) => {
        e.state = "done";
        e.undo = undos?.[i];
      });
    } catch (e) {
      throw new ApplyError(e, moment);
    }
    await ports.store.save(crafting);
  }
}

/**
 * reverts the done entries that match, last first. Never throws: a run that can not be reverted (e.g. the item is gone)
 * stays done and the others are still reverted; the first error is returned, so the crafting can end as failed
 */
export async function revertEntries(crafting: Crafting, test: (e: Entry) => boolean, ports: Ports): Promise<unknown> {
  const done = crafting.ledger.filter((e) => e.state === "done" && test(e)).reverse();
  let error: unknown = undefined;
  for (const batch of batches(done)) {
    try {
      await getKind(batch[0].kind).revert?.(batch, ports, crafting);
      batch.forEach((e) => (e.state = "reverted"));
      await ports.store.save(crafting);
    } catch (e) {
      console.error("Beavers Crafting | could not revert:", e);
      error ??= e;
    }
  }
  return error;
}
