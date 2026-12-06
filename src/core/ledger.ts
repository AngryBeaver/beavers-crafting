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

/** the entries of a plan's costs and results; requirements take nothing */
export function buildLedger(costs: Ingredient[], results: Ingredient[], crafter: string, recipe: Recipe): Entry[] {
  const ledger = costs.filter((c) => getKindSafe(c.kind)?.apply).map((c) => entry(c, "take", crafter, recipe));
  for (const r of results.filter((r) => getKindSafe(r.kind)?.apply)) {
    const give = entry({ ...r, data: { ...r.data, actor: undefined } }, "give", crafter, recipe);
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
      const undos = viaRelay(batch, ports)
        ? await ports.relay!.run("apply", batch, crafting)
        : await getKind(batch[0].kind).apply!(batch, ports, crafting);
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

/** reverts the done entries that match, last first */
export async function revertEntries(crafting: Crafting, test: (e: Entry) => boolean, ports: Ports): Promise<void> {
  const done = crafting.ledger.filter((e) => e.state === "done" && test(e)).reverse();
  for (const batch of batches(done)) {
    if (viaRelay(batch, ports)) await ports.relay!.run("revert", batch, crafting);
    else await getKind(batch[0].kind).revert?.(batch, ports, crafting);
    batch.forEach((e) => (e.state = "reverted"));
    await ports.store.save(crafting);
  }
}

/** the entries are on an actor the user does not own: the GM's client carries them out (#10) */
function viaRelay(batch: Entry[], ports: Ports): boolean {
  return !!ports.relay && !ports.relay.owns(batch[0].actor);
}
