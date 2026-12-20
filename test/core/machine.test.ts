/**
 * The 18 scenarios of beavers-testing/behaviour (baseline recorded with 4.21.4), against the new core,
 * plus what 4.x could not do: errors while applying, closed check choices.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { emptyRecipe, type Ingredient, type Recipe } from "../../src/core/model.js";
import { plan, type PlanOptions } from "../../src/core/plan.js";
import { Machine } from "../../src/core/machine.js";
import { World, ing } from "./fakes.js";

const slot = (id: string, ...options: Ingredient[]) => ({ id, options });

/** the full recipe of the behaviour test */
function full(build?: (r: Recipe) => void): Recipe {
  const r = emptyRecipe("Sword");
  r.requires.push(slot("q1", ing("Hammer")));
  r.costs.push(slot("c1", ing("Ore", 2)), slot("c2", ing("Coal")), slot("c3", ing("gp", 3, "money")), slot("c4", ing("Effort", 1, "script")));
  r.costs.push(slot("currency", ing("gp", 5, "money", { recipeCurrency: true })));
  r.results.push(slot("o1", ing("Sword")));
  r.checks = { steps: [{ hits: 1, options: [{ type: "IncrementStep", data: { name: "step" } }] }], fails: 1 };
  r.consumeOnFail = false;
  build?.(r);
  return r;
}
const simple = (build: (r: Recipe) => void) => {
  const r = emptyRecipe("Simple");
  build(r);
  return r;
};
const stock = { Hammer: 1, Ore: 5, Coal: 2 };

let world: World;
let machine: Machine;
beforeEach(() => {
  world = new World();
  machine = new Machine(world.ports());
});

/** crafts instantly; returns what the actor has after and the status */
async function craft(r: Recipe, actor: { items: Record<string, number>; gp?: number }, options: PlanOptions = {}) {
  world.actor("A", { items: { ...actor.items }, gp: actor.gp ?? 0 });
  const p = await plan(r, "A", world.ports(), options);
  const result = await machine.craft(p);
  const a = world.actors.A;
  return { items: a.items, gp: a.gp, script: a.script, status: result.crafting?.status, result };
}

describe("baseline scenarios (beavers-testing/behaviour)", () => {
  it("success", async () => {
    expect(await craft(full(), { items: stock, gp: 20 })).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3, Sword: 1 }, gp: 12, script: 1, status: "succeeded" });
  });
  it("fail refunds", async () => {
    world.outcomes = ["fail"];
    expect(await craft(full(), { items: stock, gp: 20 })).toMatchObject({ items: stock, gp: 20, script: 0, status: "failed" });
  });
  it("fail consumes", async () => {
    world.outcomes = ["fail"];
    expect(await craft(full((r) => (r.consumeOnFail = true)), { items: stock, gp: 20 })).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3 }, gp: 12, script: 1, status: "failed" });
  });
  it("missing coal / hammer / money: refused, nothing stored", async () => {
    for (const [items, gp] of [[{ Hammer: 1, Ore: 5 }, 20], [{ Ore: 5, Coal: 2 }, 20], [stock, 6]] as const) {
      world = new World();
      machine = new Machine(world.ports());
      const out = await craft(full(), { items, gp });
      expect(out).toMatchObject({ items, gp, script: 0, status: undefined });
      expect(out.result.refused?.reasons.length).toBeGreaterThan(0);
      expect(world.saves).toEqual([]);
    }
  });
  it("no checks", async () => {
    expect(await craft(full((r) => (r.checks = undefined)), { items: stock, gp: 20 })).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3, Sword: 1 }, gp: 12, script: 1, status: "succeeded" });
  });
  it("anyOf cost", async () => {
    world.anyOf["Any Gem"] = (n) => n === "Gem";
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Any Gem", 2, "anyOf")));
      r.results.push(slot("o1", ing("Sword")));
    });
    expect(await craft(r, { items: { Gem: 3 } })).toMatchObject({ items: { Gem: 1, Sword: 1 }, status: "succeeded" });
  });
  it("one of: picks what it has / what it lacks", async () => {
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Iron"), ing("Copper")));
      r.results.push(slot("o1", ing("Sword")));
    });
    world.picks = [1];
    expect(await craft(r, { items: { Copper: 2 } })).toMatchObject({ items: { Copper: 1, Sword: 1 }, status: "succeeded" });
    world = new World();
    machine = new Machine(world.ports());
    world.picks = [0];
    expect(await craft(r, { items: { Copper: 2 } })).toMatchObject({ items: { Copper: 2 }, status: undefined });
  });
  it("roll table result", async () => {
    world.tables.Table = ["Gem"];
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Ore")));
      r.results.push(slot("o1", ing("Table", 2, "table")));
    });
    expect(await craft(r, { items: { Ore: 1 } })).toMatchObject({ items: { Gem: 2 }, status: "succeeded" });
  });
  it("macro: extra result", async () => {
    world.code.start = (ctx) => void ctx.results.add({ name: "Bonus", ref: "Item.Bonus" });
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Ore")));
      r.results.push(slot("o1", ing("Sword")));
    });
    expect(await craft(r, { items: { Ore: 1 } })).toMatchObject({ items: { Bonus: 1, Sword: 1 }, status: "succeeded" });
  });
  it("macro: cost kept on fail", async () => {
    world.outcomes = ["fail"];
    world.code.start = (ctx) => ctx.costs.keepOnFail("Ore");
    expect(await craft(full(), { items: stock, gp: 20 })).toMatchObject({ items: { Coal: 2, Hammer: 1, Ore: 3 }, gp: 20, script: 0, status: "failed" });
  });
  it("macro: price from resultChosen", async () => {
    world.code.chosen = (ctx, i, section) => {
      if (section === "results") ctx.costs.find((c) => c.data?.recipeCurrency)!.qty = 7;
    };
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Ore")), slot("currency", ing("gp", 1, "money", { recipeCurrency: true })));
      r.results.push(slot("o1", ing("Sword")));
    });
    expect(await craft(r, { items: { Ore: 1 }, gp: 20 })).toMatchObject({ items: { Sword: 1 }, gp: 13, status: "succeeded" });
  });
  it("macro throws: failed, stored, nothing taken", async () => {
    world.code.start = () => {
      throw new Error("BV boom");
    };
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: stock, gp: 20, script: 0, status: "failed" });
    expect(out.result.crafting?.failure).toEqual({ reason: "code", message: "BV boom" });
    expect(world.saves.length).toBeGreaterThan(0);
  });
  it("macro: finish removes the result", async () => {
    world.code.finish = (ctx) => void ctx.results.remove("Sword");
    const r = simple((r) => {
      r.costs.push(slot("c1", ing("Ore")));
      r.results.push(slot("o1", ing("Sword")));
    });
    expect(await craft(r, { items: { Ore: 1 } })).toMatchObject({ items: {}, status: "succeeded" });
  });
  it("interaction: success after two checks", async () => {
    world.actor("A", { items: { ...stock }, gp: 20 });
    const r = full((r) => (r.checks!.steps[0].hits = 2));
    const { crafting } = await machine.start(await plan(r, "A", world.ports()));
    expect(world.actors.A).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3 }, gp: 12, script: 1 });
    expect(crafting!.status).toBe("running");
    expect(await machine.rollCheck(crafting!)).toBe("rolled");
    expect(crafting!.status).toBe("running");
    expect(await machine.rollCheck(crafting!)).toBe("finished");
    expect(crafting!.status).toBe("succeeded");
    expect(world.actors.A).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3, Sword: 1 }, gp: 12, script: 1 });
  });
  it("interaction: fail on the first click refunds", async () => {
    world.actor("A", { items: { ...stock }, gp: 20 });
    const r = full((r) => (r.checks!.steps[0].hits = 2));
    const { crafting } = await machine.start(await plan(r, "A", world.ports()));
    world.outcomes = ["fail"];
    await machine.rollCheck(crafting!);
    expect(crafting!).toMatchObject({ status: "failed", failure: { reason: "check" } });
    expect(world.actors.A).toMatchObject({ items: stock, gp: 20, script: 0 });
  });
});

describe("what 4.x could not do", () => {
  it("an error while taking at start: everything taken is given back, failed (apply)", async () => {
    world.failOn = { op: "money", call: 1 };
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: stock, gp: 20, script: 0, status: "failed" });
    expect(out.result.crafting?.failure?.reason).toBe("apply");
  });
  it("an error while giving: given results are taken back, costs refunded", async () => {
    world.failOn = { op: "give", call: 2 };
    const r = full((r) => r.results.push(slot("o2", ing("Shield"))));
    // Sword and Shield are one run (one give call): make them two runs with money between
    r.results.splice(1, 0, slot("o3", ing("gp", 1, "money")));
    const out = await craft(r, { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: stock, gp: 20, script: 0, status: "failed" });
    expect(out.result.crafting?.failure?.reason).toBe("apply");
  });
  it("kept costs stay used up when giving fails", async () => {
    world.failOn = { op: "give", call: 1 };
    const out = await craft(full((r) => (r.costs[0].options[0].keepOnFail = true)), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: { Coal: 2, Hammer: 1, Ore: 3 }, gp: 20, status: "failed" });
  });
  it("a refund that fails: the crafting still ends failed (apply), the other costs are refunded", async () => {
    world.outcomes = ["fail"];
    world.failOn = { op: "untake", call: 1 };
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: { Coal: 1, Hammer: 1, Ore: 3 }, gp: 20, status: "failed" });
    expect(out.result.crafting?.failure?.reason).toBe("apply");
  });
  it("a closed check choice is 'not now': nothing counted, still running", async () => {
    const r = full((r) => r.checks!.steps[0].options.push({ type: "SkillTest", data: { name: "skill" } }));
    world.picks = [undefined];
    const out = await craft(r, { items: stock, gp: 20 });
    expect(out.status).toBe("running");
    expect(out.result.notNow).toBe(true);
    expect(out.result.crafting!.checks).toMatchObject({ hits: 0, fails: 0 });
    world.picks = [1];
    expect(await machine.rollCheck(out.result.crafting!)).toBe("finished");
    expect(out.result.crafting!.checks.log).toMatchObject([{ type: "SkillTest" }]);
  });
  it("fails in a row: a success resets the fails", async () => {
    const r = full((r) => {
      r.checks = { steps: [{ hits: 3, options: [{ type: "IncrementStep", data: {} }] }], fails: 2, failsInARow: true };
    });
    world.outcomes = ["fail", "success", "fail", "success", "success"];
    expect((await craft(r, { items: stock, gp: 20 })).status).toBe("succeeded");
  });
  it("ctx.fail in finish: failed with the reason, costs refunded", async () => {
    world.code.finish = (ctx, success) => {
      if (success) ctx.fail("the forge is cold");
    };
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: stock, gp: 20, status: "failed" });
    expect(out.result.crafting!.failure).toEqual({ reason: "code", message: "the forge is cold" });
  });
  it("hits beyond a step do not count for the next", async () => {
    world.actor("A", { items: { ...stock }, gp: 20 });
    const r = full((r) => (r.checks!.steps = [{ hits: 1, options: [{ type: "A", data: {} }] }, { hits: 1, options: [{ type: "B", data: {} }] }]));
    const ports = world.ports();
    ports.checks.roll = async () => ({ success: 5, fail: 0 });
    const m = new Machine(ports);
    const { crafting } = await m.start(await plan(r, "A", ports));
    await m.rollCheck(crafting!);
    expect(crafting!.checks.hits).toBe(1);
    await m.rollCheck(crafting!);
    expect(crafting!.status).toBe("succeeded");
  });
});

describe("ctx API (step 4)", () => {
  it("code check: turns a fail into a success (e.g. a feat), sees the check and the progress", async () => {
    const seen: any[] = [];
    world.code.check = (ctx, info) => {
      seen.push({ type: info.check.type, hits: info.progress.hits });
      if (info.result.fail) Object.assign(info.result, { success: 1, fail: 0 });
    };
    world.outcomes = ["fail"];
    expect((await craft(full(), { items: stock, gp: 20 })).status).toBe("succeeded");
    expect(seen).toEqual([{ type: "IncrementStep", hits: 0 }]);
  });
  it("code check: ctx.fail ends the crafting, costs refunded", async () => {
    world.code.check = (ctx) => ctx.fail("the tool broke");
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(out).toMatchObject({ items: stock, gp: 20, status: "failed" });
    expect(out.result.crafting!.failure).toEqual({ reason: "code", message: "the tool broke" });
  });
  it("ctx.waitFor: the crafting waits for it, a failure in it fails the crafting", async () => {
    let done = false;
    world.code.start = (ctx) => {
      ctx.waitFor(new Promise((r) => setTimeout(() => ((done = true), r(undefined)), 5)));
    };
    world.code.finish = (ctx) => {
      ctx.waitFor(Promise.resolve().then(() => ctx.fail("late no")));
    };
    const out = await craft(full(), { items: stock, gp: 20 });
    expect(done).toBe(true);
    expect(out.result.crafting!.failure).toEqual({ reason: "code", message: "late no" });
  });
});
