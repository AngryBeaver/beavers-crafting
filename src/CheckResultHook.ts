import type { Crafting } from "./core/model.js";
import type { Ctx } from "./core/ctx.js";
import { Settings } from "./Settings.js";

export const CHECK_RESULT_HOOK = `${Settings.NAMESPACE}.checkResult`;

/** what a listener of the hook "beavers-crafting.checkResult" gets */
export interface CheckResultContext {
  /** the crafting actor */
  actor: Actor;
  /** the crafting (5.0 data: recipe, checks, ledger); its progress does not contain this check yet */
  crafting: Crafting & { name: string; img: string };
  /** the check that was rolled: its type (e.g. "SkillTest") and data (e.g. skill and dc) */
  check: SerializedTest<any>;
  /** the 5.0 API of the crafting (ctx.data, ctx.note, ctx.fail, …) */
  ctx?: Ctx;
  /** the progress before this check: successes and fails so far, and how many are needed / allowed */
  progress: { hits: number; fails: number; maxHits: number; maxFails: number };
  /** the outcome of this check, change it to change what counts; { success: 0, fail: 0 } does not count at all */
  result: TestResult;
  /** rolls the same check again, the new outcome replaces result; the hook is not called again for it */
  reroll(): Promise<TestResult>;
  /** how often reroll() was called for this check */
  rerolls: number;
  /** the crafting waits for this (e.g. a dialog) before the result counts; call it in the listener, not after an await */
  waitFor(promise: Promise<unknown>): void;
}

type CheckResultData = Pick<CheckResultContext, "actor" | "crafting" | "check" | "progress" | "ctx">;

/**
 * Calls the hook "beavers-crafting.checkResult" after a check was rolled and before it counts.
 * Foundry hooks do not wait for async listeners: what they pass to waitFor is waited for.
 * @returns the result as the listeners left it
 */
export async function callCheckResultHook(data: CheckResultData, roll: () => Promise<TestResult>): Promise<TestResult> {
  const waits: Promise<unknown>[] = [];
  const context: CheckResultContext = {
    ...data,
    result: await roll(),
    rerolls: 0,
    async reroll() {
      context.rerolls++;
      context.result = await roll();
      return context.result;
    },
    waitFor(promise) {
      waits.push(promise);
    },
  };
  Hooks.callAll(CHECK_RESULT_HOOK, context);
  for (const outcome of await Promise.allSettled(waits)) {
    if (outcome.status === "rejected") {
      console.error(`Beavers Crafting | ${CHECK_RESULT_HOOK} listener:`, outcome.reason);
    }
  }
  const margin = Number((context.result as TestResult & { margin?: number } | undefined)?.margin);
  // the margin of the roll (Beaver's System Interface 2.7+): kept, also when a listener changed it or rolled again
  return { success: count(context.result?.success), fail: count(context.result?.fail), ...(Number.isFinite(margin) ? { margin } : {}) };
}

/** a listener may set anything: only whole numbers ≥ 0 count */
function count(value: unknown): number {
  return Math.max(0, Math.floor(Number(value) || 0));
}
