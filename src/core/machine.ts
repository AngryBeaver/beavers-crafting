/**
 * The state machine (design 5): start → checks → finish. The only place that changes the status of a crafting.
 *
 * | from     | event                               | to                 |
 * | -        | start, evaluate not ok / cancelled  | (refused, not stored) |
 * | -        | start, code start throws             | failed (code), nothing taken |
 * | -        | start, applying fails               | failed (apply), all reverted |
 * | -        | start                                | running            |
 * | running  | rollCheck closed                     | running ("not now")|
 * | running  | hits reach the plan / no checks      | finish(true)       |
 * | running  | fails reach the plan                 | finish(false)      |
 * | finish   | code finish throws                   | failed (code)      |
 * | finish(false) | a refund fails                  | failed (apply), the rest refunded |
 * | finish(true)  |                                 | succeeded          |
 * | finish(false) |                                 | failed (check)     |
 */
import { newId, type CheckStep, type Crafting, type FailureReason } from "./model.js";
import { contextFor, contextForPlan, CraftingFailure, settle } from "./ctx.js";
import { evaluate, type Evaluation } from "./evaluate.js";
import { ApplyError, applyMoment, buildLedger, revertEntries } from "./ledger.js";
import { resolveAdded, shareCosts, type Plan } from "./plan.js";
import type { Ports } from "./ports.js";

export interface StartResult {
  /** undefined: refused, nothing stored */
  crafting?: Crafting;
  refused?: { reasons: string[]; evaluation?: Evaluation };
}

export type CheckOutcome = "rolled" | "notNow" | "finished";

const message = (e: unknown) => (e as any)?.message ?? String(e);

function reasonOf(e: unknown): FailureReason {
  if (e instanceof ApplyError) return "apply";
  if ((e as any)?.name === "UntrustedCodeError") return "untrusted";
  return "code";
}

export class Machine {
  constructor(private ports: Ports) {}

  /** starts the crafting of a plan made with plan() (not a preview) */
  async start(plan: Plan): Promise<StartResult> {
    if (plan.preview) throw new Error("Beavers Crafting | a preview plan can not be started");
    if (plan.cancelled) return { refused: { reasons: [] } };
    if (plan.problems.length) return this.refuse(plan.problems);

    const now = this.ports.clock.now();
    const crafting: Crafting = {
      version: 5,
      id: newId(),
      recipe: plan.recipe,
      recipeUuid: plan.recipeUuid,
      crafter: plan.crafter,
      target: plan.target,
      choices: plan.choices,
      status: "running",
      checks: { hits: 0, fails: 0, log: [] },
      requires: plan.requires,
      ledger: [],
      data: plan.data,
      notes: plan.notes,
      startedAt: now,
      lastAt: now,
    };
    if (plan.error !== undefined) return this.failBeforeStart(crafting, plan.error);
    try {
      const ctx = contextForPlan(plan);
      // the hook "start" of 4.x: after the choices, before the code "start" (compatibility view)
      await this.ports.hooks?.start?.(ctx);
      await settle(ctx);
      await this.ports.code.run("start", ctx);
      await settle(ctx);
    } catch (e) {
      return this.failBeforeStart(crafting, e);
    }
    // what code added (a roll table, an AnyOf) is resolved like the recipe's own ingredients
    await resolveAdded(plan, this.ports);
    if (plan.cancelled) return { refused: { reasons: [] } };
    if (plan.problems.length) return this.refuse(plan.problems);
    crafting.target = plan.target;
    const evaluation = await evaluate(plan, this.ports);
    if (!evaluation.ok) return this.refuse([...evaluation.problems, ...evaluation.missing], evaluation);

    // costs of the crafter split with the shared inventory (5.7.0); results to the target of the recipe or code
    await shareCosts(plan, this.ports);
    crafting.shared = plan.shared;
    crafting.resultsTo = plan.resultsTo;
    crafting.ledger = buildLedger(plan.costs, plan.results, plan.crafter, plan.recipe, plan.resultsTo);
    try {
      await applyMoment(crafting, "start", this.ports);
    } catch (e) {
      await revertEntries(crafting, (entry) => entry.when === "start", this.ports);
      return { crafting: await this.end(crafting, "failed", reasonOf(e), message(e)) };
    }
    await this.ports.store.save(crafting);
    return { crafting };
  }

  /** start, then every check at once (time "instantly"); stops at a closed check choice ("not now") */
  async craft(plan: Plan): Promise<StartResult & { notNow?: boolean }> {
    const started = await this.start(plan);
    if (!started.crafting) return started;
    let outcome: CheckOutcome = "rolled";
    while (started.crafting.status === "running" && outcome === "rolled") {
      outcome = await this.rollCheck(started.crafting);
    }
    return { ...started, notNow: outcome === "notNow" };
  }

  /** the next check; without checks (or all hits there) the crafting finishes */
  async rollCheck(crafting: Crafting): Promise<CheckOutcome> {
    if (crafting.status !== "running") return "finished";
    const step = this.currentStep(crafting);
    if (!step) {
      await this.finish(crafting, true);
      return "finished";
    }
    let index: number | undefined = 0;
    if (step.step.options.length > 1) {
      index = await this.ports.choose.pick(step.step.options.map((o) => ({ name: this.ports.checks.label(o) })));
      if (index === undefined) return "notNow";
    }
    const check = step.step.options[index];
    const rolled = await this.ports.checks.roll(crafting, check);
    if (!rolled) return "notNow";
    // code "check": may change what counts ({ success, fail }); ctx.fail ends the crafting
    const result = { ...rolled };
    try {
      const ctx = contextFor(crafting, this.ports);
      await this.ports.code.run("check", ctx, { check, result, progress: { hits: crafting.checks.hits, fails: crafting.checks.fails } });
      await settle(ctx);
    } catch (e) {
      if (!(e instanceof CraftingFailure)) console.error("Beavers Crafting | recipe code (check):", e);
      await this.finish(crafting, false, reasonOf(e), message(e));
      return "finished";
    }
    const hits = Math.min(Math.max(0, Math.floor(Number(result.success) || 0)), step.missing);
    const fails = Math.max(0, Math.floor(Number(result.fail) || 0));
    if (crafting.recipe.checks?.failsInARow && hits > 0) crafting.checks.fails = 0;
    crafting.checks.hits += hits;
    crafting.checks.fails += fails;
    crafting.checks.log.push({ type: check.type, success: hits, fail: fails, margin: result.margin });
    crafting.lastAt = this.ports.clock.now();
    const plan = crafting.recipe.checks!;
    if (crafting.checks.fails >= Math.max(1, plan.fails)) {
      await this.finish(crafting, false, "check");
      return "finished";
    }
    if (!this.currentStep(crafting)) {
      await this.finish(crafting, true);
      return "finished";
    }
    await this.ports.store.save(crafting);
    return "rolled";
  }

  /** the step the next check is for and how many hits it still needs; undefined: all done */
  currentStep(crafting: Crafting): { step: CheckStep; missing: number } | undefined {
    let needed = 0;
    for (const step of crafting.recipe.checks?.steps ?? []) {
      needed += step.hits;
      if (crafting.checks.hits < needed && step.options.length) return { step, missing: needed - crafting.checks.hits };
    }
    return undefined;
  }

  /** code finish(success) may still change the results; then results given or costs refunded */
  async finish(crafting: Crafting, success: boolean, reason: FailureReason = "check", why = ""): Promise<Crafting> {
    let failure: { reason: FailureReason; message: string } | undefined = success ? undefined : { reason, message: why };
    try {
      const ctx = contextFor(crafting, this.ports);
      await this.ports.code.run("finish", ctx, success);
      await settle(ctx);
    } catch (e) {
      success = false;
      failure = { reason: reasonOf(e), message: message(e) };
    }
    if (success) {
      try {
        await applyMoment(crafting, "success", this.ports);
        await applyMoment(crafting, "finish", this.ports);
        return this.end(crafting, "succeeded");
      } catch (e) {
        await revertEntries(crafting, (entry) => entry.when === "success" || entry.when === "finish", this.ports);
        failure = { reason: reasonOf(e), message: message(e) };
      }
    }
    // a cost that can not be given back (e.g. it was deleted meanwhile): the crafting still ends, failed because of it
    const refundError = await revertEntries(crafting, (entry) => entry.when === "start" && entry.refundOnFail, this.ports);
    if (refundError !== undefined) failure = { reason: "apply", message: message(refundError) };
    try {
      await applyMoment(crafting, "fail", this.ports);
      await applyMoment(crafting, "finish", this.ports);
    } catch (e) {
      failure = { reason: reasonOf(e), message: message(e) };
    }
    return this.end(crafting, "failed", failure?.reason ?? "check", failure?.message ?? "");
  }

  private async end(crafting: Crafting, status: "succeeded" | "failed", reason?: FailureReason, why = ""): Promise<Crafting> {
    crafting.status = status;
    crafting.failure = status === "failed" ? { reason: reason ?? "check", message: why } : undefined;
    crafting.endedAt = this.ports.clock.now();
    await this.ports.store.save(crafting);
    try {
      await this.ports.hooks?.processed?.(crafting);
    } catch (e) {
      console.error("Beavers Crafting | hook processed:", e);
    }
    return crafting;
  }

  /** the code failed before anything was taken: stored as failed, so the player sees it */
  private async failBeforeStart(crafting: Crafting, e: unknown): Promise<StartResult> {
    if (!(e instanceof CraftingFailure) && (e as any)?.name !== "UntrustedCodeError") console.error("Beavers Crafting | recipe code:", e);
    return { crafting: await this.end(crafting, "failed", reasonOf(e), message(e)) };
  }

  private refuse(reasons: string[], evaluation?: Evaluation): StartResult {
    return { refused: { reasons, evaluation } };
  }
}
